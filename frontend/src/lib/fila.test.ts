// A fila sozinha, com um tipo inventado. Cada `abrirAba` carrega o módulo de novo, como outra aba ou o app reaberto, com o mesmo banco.
import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { QueryClient } from '@tanstack/react-query';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TipoDeEnvio } from './fila';

type Recebido = Parameters<TipoDeEnvio['enviar']>[0];
const DIA = 24 * 60 * 60;

async function abrirAba() {
  vi.resetModules();
  // O Dexie fica com o `indexedDB` de quando foi carregado.
  Dexie.dependencies.indexedDB = indexedDB;
  const fila = await import('./fila');
  const { ApiRequestError } = await import('@/services/api');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { ...fila, client, erro: (code: string, status?: number, message = code) => new ApiRequestError({ code, status, message }) };
}
type Aba = Awaited<ReturnType<typeof abrirAba>>;

let aba: Aba;
let recebidos: Recebido[];
let responder: (envio: Recebido) => void | Promise<void>;
const depois = vi.fn<TipoDeEnvio['depois']>();
const tipos = { carta: { enviar: async (envio: Recebido) => (recebidos.push(envio), responder(envio)), depois, desfaz: true, aoTirar: '' } };
const novo = (id: string, dados = {}) => ({ id, pessoaId: 'rui', tipo: 'carta', texto: `Carta ${id}`, corpo: { id }, em: Date.now(), ...dados });
const colocar = async (...ids: string[]) => {
  for (const id of ids) expect(await aba.colocar(novo(id))).toBe(true);
};
const enviar = (de = aba, pessoaId = 'rui') => de.enviarFila(de.client, pessoaId, tipos);
const ids = () => recebidos.map(({ id }) => id);

// Lê direto do banco, sem passar pela fila.
function guardados(): Promise<Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    const pedido = indexedDB.open('fila');
    pedido.onerror = () => reject(pedido.error);
    pedido.onsuccess = () => {
      const banco = pedido.result;
      if (!banco.objectStoreNames.contains('envios')) return resolve([]);
      const todos = banco.transaction('envios').objectStore('envios').getAll();
      todos.onsuccess = () => {
        banco.close();
        resolve(todos.result);
      };
    };
  });
}
const situacoes = async () => (await guardados()).map(({ id, situacao }) => `${id} ${situacao}`);

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  recebidos = [];
  responder = () => {};
  depois.mockReset().mockResolvedValue();
  aba = await abrirAba();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('21: não importa nem cita a coleta, e leva um tipo qualquer, com Blob, também depois de reabrir', async () => {
  expect(readFileSync(path.join(import.meta.dirname, 'fila.ts'), 'utf8')).not.toMatch(/colet|lan[çc]amento|venda|entrega/i);
  const foto = new Blob(['conteúdo da foto'], { type: 'image/jpeg' });
  expect(await aba.colocar(novo('a', { corpo: { nota: 5, foto } }))).toBe(true);
  aba = await abrirAba();
  await enviar();
  const { nota, foto: chegou } = recebidos[0].corpo as { nota: number; foto: Blob };
  expect([nota, chegou.type, await chegou.text()]).toEqual([5, 'image/jpeg', 'conteúdo da foto']);
  expect(await guardados()).toEqual([]);
});

test('3: vão na ordem em que entraram, uma vez cada, e o que entra no meio vai junto', async () => {
  await colocar('c', 'a', 'b');
  responder = async ({ id }) => {
    if (id === 'c') await colocar('d');
  };
  await enviar();
  expect(ids()).toEqual(['c', 'a', 'b', 'd']);
  expect(depois).toHaveBeenCalledExactlyOnceWith(aba.client, 'rui');
  expect(await guardados()).toEqual([]);
  await enviar();
  expect([recebidos.length, depois.mock.calls.length]).toEqual([4, 1]);
});

test('6 e 7: sem resposta para tudo; 5xx, 408, 429 e página de Wi-Fi não recusam nem seguram os outros', async () => {
  await colocar('a', 'b');
  for (const code of ['SEM_CONEXAO', 'TEMPO_ESGOTADO']) {
    recebidos = [];
    responder = () => Promise.reject(aba.erro(code));
    await enviar();
    expect([ids(), await situacoes()]).toEqual([['a'], ['a aguardando', 'b aguardando']]);
  }
  const defeitos: [string, number][] = [['ERRO_INTERNO', 500], ['SISTEMA_OCUPADO', 503], ['X', 408], ['X', 429], ['RESPOSTA_INVALIDA', 200], ['RESPOSTA_INVALIDA', 404]];
  for (const [code, status] of defeitos) {
    recebidos = [];
    await colocar(`${code}${status}`);
    responder = ({ id }) => (id === 'a' ? Promise.reject(aba.erro(code, status)) : undefined);
    await enviar();
    expect(ids()).toContain(`${code}${status}`);
    expect(await situacoes()).toEqual(['a aguardando']);
  }
  // Um defeito do próprio app também não descarta.
  responder = () => {
    throw new TypeError('x');
  };
  await enviar();
  expect(await situacoes()).toEqual(['a aguardando']);
});

test('8: 4xx da API é recusado, com o motivo; só sai com "tirar", e "tentar de novo" envia outra vez', async () => {
  await colocar('a', 'b');
  responder = ({ id }) => (id === 'a' ? Promise.reject(aba.erro('NAO_PODE', 409, 'Não pode.')) : undefined);
  await enviar();
  expect(await guardados()).toMatchObject([{ id: 'a', situacao: 'recusado', erro: 'Não pode.', gravado: false }]);
  await enviar();
  expect(ids()).toEqual(['a', 'b']);
  // De outra pessoa, nada muda.
  await aba.tentarDeNovo('ana');
  await aba.tirar('a', 'ana');
  expect(await situacoes()).toEqual(['a recusado']);
  await aba.tentarDeNovo('rui');
  expect(await guardados()).toMatchObject([{ situacao: 'aguardando', erro: null }]);
  // O que espera não sai com "tirar".
  await aba.tirar('a', 'rui');
  await enviar();
  expect([ids(), await situacoes()]).toEqual([['a', 'b', 'a'], ['a recusado']]);
  await aba.tirar('a', 'rui');
  expect(await guardados()).toEqual([]);
});

test('9 e 18: sem sessão, sem permissão ou com a conta trocada, tudo espera e os seguintes não vão', async () => {
  await colocar('a', 'b');
  for (const [code, status] of [['SEM_SESSAO', 401], ['SEM_PERMISSAO', 403], ['OUTRA_PESSOA', 409]] as const) {
    recebidos = [];
    responder = () => Promise.reject(aba.erro(code, status));
    await enviar();
    expect([ids(), await situacoes(), aba.parouPelaConta(aba.client)]).toEqual([['a'], ['a aguardando', 'b aguardando'], true]);
  }
  responder = () => {};
  await enviar();
  expect([await guardados(), aba.parouPelaConta(aba.client)]).toEqual([[], false]);
});

test('envio automático com uma rodada em andamento: não marca outra, mas nada gravado no meio fica para trás, e a de outra pessoa é marcada', async () => {
  const sozinho = (pessoaId = 'rui') => aba.enviarFila(aba.client, pessoaId, tipos, true);
  await colocar('a');
  let soltar = () => {};
  const segurar = () => (responder = () => new Promise<void>((_, falhar) => (soltar = () => falhar(aba.erro('SEM_CONEXAO')))));
  segurar();
  const primeira = sozinho();
  await vi.waitFor(() => expect(ids()).toEqual(['a']));
  const segunda = sozinho();
  soltar();
  await Promise.all([primeira, segunda]);
  expect(ids()).toEqual(['a']);

  // Terminada, a próxima automática envia. Lançar no meio marca outra, e a automática seguinte aproveita a marcada.
  recebidos = [];
  segurar();
  const terceira = sozinho();
  await vi.waitFor(() => expect(ids()).toEqual(['a']));
  await colocar('b');
  const pedida = enviar();
  expect(sozinho()).toBe(pedida);
  responder = () => {};
  soltar();
  await Promise.all([terceira, pedida]);
  expect([ids(), await guardados()]).toEqual([['a', 'a', 'b'], []]);

  // A conta troca no meio, e volta.
  recebidos = [];
  await colocar('c');
  expect(await aba.colocar(novo('d', { pessoaId: 'ana' }))).toBe(true);
  segurar();
  const deRui = sozinho();
  await vi.waitFor(() => expect(ids()).toEqual(['c']));
  const deAna = sozinho('ana');
  const deRuiDeNovo = sozinho();
  responder = () => {};
  soltar();
  await Promise.all([deRui, deAna, deRuiDeNovo]);
  expect([ids(), await guardados()]).toEqual([['c', 'd', 'c'], []]);
});

test('17: só envia os da própria pessoa, e ninguém muda os de outra', async () => {
  await colocar('a');
  expect(await aba.colocar(novo('x', { pessoaId: 'ana' }))).toBe(true);
  expect(await aba.desfazer('x', 'rui')).toBe(false);
  await enviar();
  expect(recebidos).toMatchObject([{ id: 'a', pessoaId: 'rui' }]);
  expect(await guardados()).toMatchObject([{ id: 'x', desfeito: false }]);
  await enviar(aba, 'ana');
  expect(recebidos[1]).toMatchObject({ id: 'x', pessoaId: 'ana' });
});

test('10: duas abas com cinco itens: cinco envios. Sem `locks`, nada se perde', async () => {
  const outra = await abrirAba();
  await colocar('1', '2', '3', '4', '5');
  responder = () => new Promise((resolve) => setTimeout(resolve, 5));
  await Promise.all([enviar(), enviar(outra), enviar(), enviar(outra)]);
  expect(ids()).toEqual(['1', '2', '3', '4', '5']);
  expect(await guardados()).toEqual([]);

  vi.stubGlobal('navigator', {});
  await colocar('6', '7');
  await Promise.all([enviar(), enviar(outra)]);
  // Podem ir em dobro: quem não duplica é a API, pelo `id`.
  expect([...new Set(ids().slice(5))].sort()).toEqual(['6', '7']);
  expect(await guardados()).toEqual([]);
});

test('10: com a outra aba travada, envia assim mesmo em 20 segundos', async () => {
  await colocar('a');
  let soltar = () => {};
  const travada = navigator.locks.request('fila', () => new Promise<void>((resolve) => (soltar = resolve)));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const indo = enviar();
  // A espera marcada vale por todas.
  expect(enviar()).toBe(indo);
  await vi.advanceTimersByTimeAsync(19_000);
  expect(recebidos).toEqual([]);
  await vi.advanceTimersByTimeAsync(1100);
  vi.useRealTimers();
  await indo;
  expect(ids()).toEqual(['a']);
  soltar();
  await travada;
});

test('12: chegou, mas a lista nova falhou: continua como enviado e não é enviado outra vez', async () => {
  await colocar('a');
  depois.mockRejectedValueOnce(new Error('sem rede'));
  await enviar();
  expect(await situacoes()).toEqual(['a enviado']);
  expect(await aba.desfazer('a', 'rui')).toBe(false);
  await enviar();
  expect([ids(), depois.mock.calls.length, await guardados()]).toEqual([['a'], 2, []]);
});

test('13 e 14: a diferença de tempo é contada a cada tentativa, nunca fica negativa e não é cortada', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const toque = Date.now();
  await colocar('a');
  responder = () => Promise.reject(aba.erro('SEM_CONEXAO'));
  for (const segundos of [90, -3 * 60 * 60, 30 * DIA + 1]) {
    vi.setSystemTime(toque + segundos * 1000);
    await enviar();
  }
  expect(recebidos.map(({ haSegundos }) => haSegundos)).toEqual([90, 0, 30 * DIA + 1]);
});

test('15: desfeito antes de ir, ou durante o envio, vai de novo para anular; recusado no meio também', async () => {
  await colocar('a');
  expect(await aba.desfazer('a', 'rui')).toBe(true);
  await enviar();
  expect(recebidos).toMatchObject([{ id: 'a', desfeito: true }]);

  for (const recusa of [false, true]) {
    recebidos = [];
    await colocar('b');
    responder = async ({ desfeito }) => {
      if (desfeito) return;
      expect(await aba.desfazer('b', 'rui')).toBe(true);
      if (recusa) throw aba.erro('NAO_PODE', 409);
    };
    await enviar();
    expect(recebidos.map(({ desfeito }) => desfeito)).toEqual([false, true]);
    expect(await guardados()).toEqual([]);
  }
});

test('16: recusado, mas gravado: fica marcado', async () => {
  await colocar('a');
  responder = () => Promise.reject(new aba.JaGravado({ code: 'X', status: 404, message: 'Peça ao dono.' }));
  await enviar();
  expect(await guardados()).toMatchObject([{ situacao: 'recusado', erro: 'Peça ao dono.', gravado: true }]);
});

test('tipo de uma versão mais nova do app fica parado e não atrapalha', async () => {
  expect(await aba.colocar(novo('z', { tipo: 'futuro' }))).toBe(true);
  await colocar('a');
  await enviar();
  expect([ids(), await situacoes()]).toEqual([['a'], ['z aguardando']]);
});

test('20: bloqueado, cheio ou sem responder: diz que não guardou, e volta a guardar quando o aparelho deixa', async () => {
  const bom = indexedDB;
  const parado = { open: () => ({}) };
  const bloqueado = {
    open() {
      throw new DOMException('bloqueado', 'SecurityError');
    },
  };
  for (const ruim of [undefined, bloqueado, parado]) {
    vi.stubGlobal('indexedDB', ruim);
    aba = await abrirAba();
    const inicio = Date.now();
    expect(await aba.colocar(novo('a'))).toBe(false);
    expect(Date.now() - inicio).toBeLessThan(4000);
    await enviar();
  }
  expect(recebidos).toEqual([]);

  vi.stubGlobal('indexedDB', bom);
  aba = await abrirAba();
  await colocar('b');
  const cheio = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
    throw new DOMException('cheio', 'QuotaExceededError');
  });
  expect(await aba.colocar(novo('c'))).toBe(false);
  cheio.mockRestore();
  await colocar('c');
  expect(await situacoes()).toEqual(['b aguardando', 'c aguardando']);
  // O mesmo `id` duas vezes não vira dois.
  expect(await aba.colocar(novo('c'))).toBe(false);
}, 15_000);

test('pede ao navegador para não apagar os dados, uma vez, depois do primeiro guardado', async () => {
  const persist = vi.fn().mockRejectedValue(new Error('não'));
  vi.stubGlobal('navigator', { storage: { persist } });
  expect(persist).not.toHaveBeenCalled();
  await colocar('a', 'b');
  expect(persist).toHaveBeenCalledTimes(1);
});

describe('os pesados', () => {
  const depoisDaFoto = vi.fn<TipoDeEnvio['depois']>();
  const comFoto = { ...tipos, foto: { ...tipos.carta, depois: depoisDaFoto, pesado: true } };
  const enviarTudo = () => aba.enviarFila(aba.client, 'rui', comFoto);
  beforeEach(() => void depoisDaFoto.mockReset().mockResolvedValue());

  test('vão por último, também depois do que entrou no meio, na ordem entre eles', async () => {
    for (const id of ['f1', 'f2']) await aba.colocar(novo(id, { tipo: 'foto' }));
    await colocar('a', 'b');
    responder = async ({ id }) => {
      if (id === 'f1') await colocar('c');
    };
    await enviarTudo();
    expect(ids()).toEqual(['a', 'b', 'f1', 'c', 'f2']);
    expect(await guardados()).toEqual([]);
  });

  test('um que nunca termina não segura os outros, nem a saída deles da fila', async () => {
    await aba.colocar(novo('f', { tipo: 'foto' }));
    await colocar('a');
    responder = ({ id }) => (id === 'f' ? Promise.reject(aba.erro('TEMPO_ESGOTADO')) : undefined);
    await enviarTudo();
    expect(await situacoes()).toEqual(['f aguardando']);
    await colocar('b');
    await enviarTudo();
    expect([ids(), await situacoes()]).toEqual([['a', 'f', 'b', 'f'], ['f aguardando']]);
    expect([depois.mock.calls.length, depoisDaFoto.mock.calls.length]).toEqual([2, 0]);
  });
});

test('a recusa do corpo velho, que chega depois de refeito em outra aba, não vale para o novo', async () => {
  await colocar('r');
  let recusar = () => {};
  responder = () => new Promise<void>((_, rejeitar) => (recusar = () => rejeitar(aba.erro('NAO_SERVE', 409, 'Não serve.'))));
  const primeira = enviar();
  await vi.waitFor(() => expect(ids()).toEqual(['r']));
  // A outra aba já tinha recebido a mesma recusa, e a pessoa conferiu.
  const outra = await new Dexie('fila').open();
  await outra.table('envios').toCollection().modify({ situacao: 'recusado' });
  outra.close();
  expect(await aba.refazer('r', 'rui', { novo: true })).toBe(true);
  responder = () => {};
  recusar();
  await primeira;
  // O novo foi na mesma rodada, uma vez só.
  expect(recebidos.map(({ corpo }) => corpo)).toEqual([{ id: 'r' }, { novo: true }]);
  expect(await situacoes()).toEqual([]);
});

test('refazer troca só o corpo do recusado, com o mesmo id e a mesma hora, e não toca nos outros', async () => {
  const em = Date.now() - 60_000;
  await aba.colocar(novo('r', { em }));
  responder = () => Promise.reject(aba.erro('NAO_SERVE', 409, 'Não serve.'));
  await enviar();
  expect(await guardados()).toEqual([expect.objectContaining({ situacao: 'recusado', erro: 'Não serve.', codigo: 'NAO_SERVE' })]);
  expect(await aba.refazer('r', 'ana', 1)).toBe(false);
  responder = () => Promise.reject(aba.erro('SEM_CONEXAO'));
  await colocar('a');
  expect(await aba.refazer('a', 'rui', 1)).toBe(false);
  expect(await aba.refazer('nenhum', 'rui', 1)).toBe(false);
  expect(await aba.refazer('r', 'rui', { novo: true })).toBe(true);
  expect(await aba.refazer('r', 'rui', 2)).toBe(false);
  expect(await guardados()).toEqual([expect.objectContaining({ id: 'r', em, corpo: { novo: true }, situacao: 'aguardando', erro: null, codigo: null }), expect.objectContaining({ id: 'a', corpo: { id: 'a' } })]);
  // Já enviado, com a lista por atualizar.
  responder = () => {};
  depois.mockRejectedValueOnce(new Error('sem rede'));
  await enviar();
  expect(await situacoes()).toEqual(['r enviado', 'a enviado']);
  expect(await aba.refazer('r', 'rui', 3)).toBe(false);
});
