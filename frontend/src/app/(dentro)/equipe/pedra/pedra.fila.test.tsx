// @vitest-environment jsdom
// Vender na pedra pela fila do aparelho: guardar, esperar e chegar uma vez só, com uma API falsa que guarda o que recebe.
import 'fake-indexeddb/auto';
import { locks } from 'node:worker_threads';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { Envio } from '@/lib/fila';
import { textoDaVenda, VENDA_VAZIA } from '@/lib/pedra';
import type { NovaVendaNaPedra, VendaNaPedra } from '@/types/api';
import Envios from '../envios/Envios';
import ListaDeVendas from './vendas/ListaDeVendas';
import Venda from './VendaNaPedra';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));
configure({ asyncUtilTimeout: 3000 });
// O jsdom não tem.
Object.defineProperty(navigator, 'locks', { value: locks });

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string) => resposta({ success: false, error: { code, message } }, status);
const HOJE = '2026-12-30';
let papel: string;
let gravadas: Map<string, VendaNaPedra>;
let semRede: boolean;
let antes: (chamada: string, corpo: NovaVendaNaPedra) => Response | 'perder' | void | Promise<Response | void>;
const enviados: NovaVendaNaPedra[] = [];

function servidor(chamada: string, corpo: NovaVendaNaPedra): Response {
  if (chamada === 'GET /sessao') return ok({ usuario: { id: 'rui', nome: 'Rui', papel } });
  if (chamada === 'GET /coleta/opcoes') return ok({ produtos: [], unidades: [], fornecedores: [] });
  if (chamada.startsWith('GET /vendas-pedra')) {
    const vendas = [...gravadas.values()].reverse();
    const totalCentavos = vendas.reduce((soma, v) => soma + v.totalCentavos, 0);
    return ok({ hoje: HOJE, data: HOJE, totais: { totalCentavos, pixCentavos: totalCentavos, dinheiroCentavos: 0, cartaoCentavos: 0 }, vendas });
  }
  const { id, pixCentavos = 0, dinheiroCentavos = 0, cartaoCentavos = 0 } = corpo;
  const repetido = gravadas.has(id);
  if (!repetido) {
    gravadas.set(id, { id, data: HOJE, vendidaEm: `${HOJE}T11:40:00.000Z`, totalCentavos: pixCentavos + dinheiroCentavos + cartaoCentavos, pixCentavos, dinheiroCentavos, cartaoCentavos, itens: [], minha: true, anulacao: null });
  }
  return ok({ venda: gravadas.get(id), repetido });
}
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  [papel, gravadas, semRede, antes] = ['funcionario', new Map(), false, () => {}];
  enviados.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method = 'GET', body }: RequestInit) => {
    if (semRede) throw new TypeError('Failed to fetch');
    const corpo = body ? JSON.parse(body as string) : {};
    const chamada = `${method} ${url.replace('/api', '')}`;
    if (method === 'POST') enviados.push(corpo);
    const pronta = await antes(chamada, corpo);
    if (pronta instanceof Response) return pronta;
    const res = servidor(chamada, corpo);
    if (pronta === 'perder') throw new TypeError('Failed to fetch');
    return res;
  }));
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  await Dexie.delete('fila');
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const TELAS = { venda: ['/equipe/pedra/', Venda], vendas: ['/equipe/pedra/vendas/', ListaDeVendas], envios: ['/equipe/envios/', Envios] } as const;
// Abre o app do zero. Devolve como trocar de tela sem perder a memória.
function abrir(tela: keyof typeof TELAS) {
  cleanup();
  const ir = (qual: keyof typeof TELAS) => {
    const [caminho, Tela] = TELAS[qual];
    window.history.replaceState(null, '', caminho);
    return <Area><Tela key={qual} /></Area>;
  };
  const { rerender } = render(ir(tela), { wrapper: QueryProvider });
  return (qual: keyof typeof TELAS) => rerender(ir(qual));
}
async function naFila(): Promise<Envio[]> {
  const db = await new Dexie('fila').open();
  try {
    return await db.table('envios').toArray();
  } finally {
    db.close();
  }
}
const vazia = () => waitFor(async () => expect(await naFila()).toEqual([]));
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const tocar = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const pix = () => screen.getByLabelText<HTMLInputElement>('Pix, em R$');
async function vender(valor: string, botao = 'Salvar e nova venda') {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Salvar e nova venda' })).not.toHaveAttribute('aria-busy'));
  fireEvent.change(pix(), { target: { value: valor } });
  // Toque duplo.
  tocar(botao);
  tocar(botao);
}
const guardou = (valor: string) => screen.findByText((t) => t.replaceAll('\u00a0', ' ') === `Venda guardada: R$ ${valor}.`);
const voltarARede = async () => {
  semRede = false;
  await act(async () => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });
};
const comoRui = () => localStorage.setItem('quem-entrou', JSON.stringify({ usuario: { id: 'rui', nome: 'Rui', papel }, em: Date.now() }));

test('sem internet, dez seguidas: dez itens com id e hora próprios, fora do total; com ela de volta, vão sozinhas, uma vez cada', async () => {
  comoRui();
  semRede = true;
  abrir('venda');
  await screen.findByLabelText('Pix, em R$');
  vi.useFakeTimers({ toFake: ['Date'] });
  for (let i = 1; i <= 10; i += 1) {
    await vender(String(i));
    await guardou(`${i},00`);
    await waitFor(() => expect(pix()).toHaveValue(''));
  }
  const guardados = await naFila();
  expect(guardados.map((e) => e.texto.replaceAll('\u00a0', ' '))).toEqual(Array.from({ length: 10 }, (_, i) => `Venda na pedra de R$ ${i + 1},00: Pix R$ ${i + 1},00`));
  expect(new Set(guardados.map(({ id }) => id)).size).toBe(10);
  await waitFor(() => expect(texto()).toContain('Falta enviar: R$ 55,00'));
  expect(texto()).not.toMatch(/salva/);

  // Fecha e abre.
  const ir = abrir('vendas');
  await screen.findByRole('region', { name: 'Aguardando envio (10)' });
  expect(texto()).toContain('Entram no total quando chegarem.');
  vi.setSystemTime(Date.now() + 3_600_000);
  await voltarARede();
  await vazia();
  expect(enviados.map(({ id }) => id)).toEqual(guardados.map(({ id }) => id));
  for (const { haSegundos } of enviados) expect(Math.abs(haSegundos - 3600)).toBeLessThan(30);
  await waitFor(() => expect(texto()).toContain('Total R$ 55,00'));
  await waitFor(() => expect(screen.queryByRole('region', { name: /^Aguardando/ })).toBeNull());
  ir('venda');
  await waitFor(() => expect(texto()).toContain('Você vendeu hoje: R$ 55,00'));
  expect(texto()).not.toContain('Falta enviar');
});

test('com internet, "Salvar" sai sem esperar a resposta, e a venda nunca aparece duas vezes nem some', async () => {
  let soltar = () => {};
  antes = (chamada) => (chamada.startsWith('POST') ? new Promise<void>((resolve) => (soltar = resolve)) : undefined);
  const ir = abrir('venda');
  await screen.findByLabelText('Pix, em R$');
  await vender('255', 'Salvar');
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/pedra/vendas/'));
  await waitFor(() => expect(enviados).toHaveLength(1));
  ir('vendas');
  await guardou('255,00');
  await screen.findByRole('region', { name: 'Aguardando envio (1)' });
  await waitFor(() => expect(texto()).toContain('Total R$ 0,00'));
  const errados: string[] = [];
  const observador = new MutationObserver(() => {
    const vezes = Number(texto().includes('Venda na pedra de R$ 255,00')) + Number(texto().includes('Total R$ 255,00'));
    if (vezes !== 1) errados.push(texto());
  });
  observador.observe(document.body, { subtree: true, childList: true, characterData: true });
  await act(async () => soltar());
  await vazia();
  await waitFor(() => expect(screen.queryByRole('region', { name: /^Aguardando/ })).toBeNull());
  observador.disconnect();
  expect(errados).toEqual([]);
  expect([gravadas.size, enviados.length]).toEqual([1, 1]);
});

test('resposta perdida, defeito e página de Wi-Fi: espera, e o reenvio não duplica', async () => {
  antes = (chamada) => (chamada.startsWith('POST') ? 'perder' : undefined);
  const ir = abrir('venda');
  await screen.findByLabelText('Pix, em R$');
  await vender('90');
  await waitFor(() => expect(gravadas.size).toBe(1));
  ir('envios');
  await screen.findByText('Sem conexão. Está tudo guardado neste aparelho.');
  for (const pronta of [() => recusa(500, 'ERRO', 'x'), () => new Response('<html>', { status: 404 })]) {
    antes = (chamada) => (chamada.startsWith('POST') ? pronta() : undefined);
    const vezes = enviados.length;
    tocar('Tentar de novo');
    await waitFor(() => expect(enviados.length).toBeGreaterThan(vezes));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tentar de novo' })).not.toHaveAttribute('aria-busy'));
    expect((await naFila()).map(({ situacao }) => situacao)).toEqual(['aguardando']);
  }
  antes = () => {};
  tocar('Tentar de novo');
  await screen.findByText('Tudo enviado.');
  expect([gravadas.size, new Set(enviados.map(({ id }) => id)).size]).toEqual([1, 1]);
});

test('Envios: ninguém desfaz venda; a recusada mostra o motivo e os valores e só sai com "Tirar da lista"', async () => {
  antes = (chamada) => (chamada.startsWith('POST') ? recusa(503, 'x', 'x') : undefined);
  let ir = abrir('venda');
  await screen.findByLabelText('Pix, em R$');
  await vender('90');
  await guardou('90,00');
  for (const [qual, dica] of [['funcionario', 'Se estiver errada, peça ao dono para corrigir depois que chegar.'], ['admin', 'Se estiver errada, corrija em Vendas do dia depois que chegar.']]) {
    papel = qual;
    ir = abrir('envios');
    expect(await screen.findByText(dica)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Desfazer/ })).toBeNull();
  }
  antes = (chamada) => (chamada.startsWith('POST') ? recusa(409, 'SOMA_NAO_BATE', 'O recebido não bate com o total.') : undefined);
  tocar('Tentar de novo');
  const recusados = within(await screen.findByRole('region', { name: 'Não foram aceitos (1)' }));
  expect(recusados.getByText('O recebido não bate com o total.')).toBeInTheDocument();
  expect(texto()).toContain('Venda na pedra de R$ 90,00: Pix R$ 90,00');
  fireEvent.click(recusados.getByRole('button', { name: /^Tirar da lista/ }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Esta venda não foi gravada. Se ainda vale, salve de novo.');
  // Fora da conta e da seção de espera.
  ir('vendas');
  await waitFor(() => expect(texto()).toContain('Total R$ 0,00'));
  expect(screen.queryByRole('region', { name: /^Aguardando/ })).toBeNull();
});

test('o id já gravado com outros valores não some em silêncio', async () => {
  antes = (chamada, { id }) => {
    if (chamada.startsWith('POST') && !gravadas.has(id)) servidor(chamada, { id, pessoaId: 'rui', haSegundos: 0, pixCentavos: 100 });
  };
  const ir = abrir('venda');
  await screen.findByLabelText('Pix, em R$');
  await vender('90');
  ir('envios');
  await screen.findByRole('region', { name: 'Não foram aceitos (1)' });
  expect(texto()).toContain('No lugar desta, já estava salva uma venda de R$ 1,00.');
});

test('aparelho cheio: com internet, salva direto; sem ela, avisa, mantém o digitado e não diz que guardou', async () => {
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
    throw new DOMException('cheio', 'QuotaExceededError');
  });
  abrir('venda');
  await screen.findByLabelText('Pix, em R$');
  semRede = true;
  await vender('90');
  await screen.findByText('Este aparelho não conseguiu guardar a venda, e não há internet. Não feche esta tela e tente de novo.');
  expect([pix().value, screen.queryByText(/Venda (guardada|salva)/)]).toEqual(['90', null]);
  semRede = false;
  tocar('Salvar e nova venda');
  expect(await screen.findByText(/^Venda salva: R\$\s90,00\.$/)).toBeInTheDocument();
  expect(gravadas.size).toBe(1);
});

test('o texto do item permite refazer a venda à mão', () => {
  const item = (nome: string) => ({ chave: nome, nome, unidade: 'Caixa', conteudo: null, quantidade: 1, precoCentavos: 5100, unidadeId: 'u' });
  const formas = { ...VENDA_VAZIA.formas, itens: { pix: '155', dinheiro: '100', cartao: '' } };
  const dito = (itens: string[]) => textoDaVenda({ ...VENDA_VAZIA, modo: 'itens', formas, itens: itens.map(item) }).replaceAll('\u00a0', ' ');
  const comeco = 'Venda na pedra de R$ 255,00: Pix R$ 155,00, Dinheiro R$ 100,00. 1 Caixa de A a R$ 51,00, 1 Caixa de B a R$ 51,00';
  expect(dito(['A', 'B'])).toBe(comeco);
  expect(dito(['A', 'B', 'C', 'D', 'E'])).toBe(`${comeco}, 1 Caixa de C a R$ 51,00 e mais 2`);
});
