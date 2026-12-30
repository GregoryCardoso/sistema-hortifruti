// @vitest-environment jsdom
// A fila do aparelho nas telas: lançar sem internet, a faixa, Coleta, Envios e Conta, com uma API falsa que guarda o que recebe.
import 'fake-indexeddb/auto';
import { locks } from 'node:worker_threads';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { hojeEmSaoPaulo, somarDias } from '@/lib/datas';
import type { Envio } from '@/lib/fila';
import { useAviso } from '@/lib/memoria';
import type { LancamentoDaColeta, LinhaDaColeta, NovoLancamento, OpcoesDaColeta } from '@/types/api';
import Conta from '../../conta/Conta';
import Coleta from '../coleta/Coleta';
import LancarColeta from '../coleta/lancar/LancarColeta';
import Envios from './Envios';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));
configure({ asyncUtilTimeout: 3000 });

const HORA = 3_600_000;
const DIA = 24 * HORA;
const RUI = { id: 'rui', nome: 'Rui', papel: 'funcionario' };
const ANA = { id: 'ana', nome: 'Ana', papel: 'funcionario' };
const TIO = { id: 'tio', nome: 'Tio', papel: 'admin' };
const OPCOES: OpcoesDaColeta = {
  produtos: [{ id: 'p', nome: 'Tomate', unidades: [{ produtoUnidadeId: 'tomate', nome: 'Caixa', conteudo: null, aceitaFracao: false }, { produtoUnidadeId: 'tomate-kg', nome: 'Kg', conteudo: null, aceitaFracao: true }] }],
  unidades: [{ id: 'caixa', nome: 'Caixa', aceitaFracao: false }],
  fornecedores: [{ id: 'joao', nome: 'João' }, { id: 'maria', nome: 'Maria' }],
};
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);
const pagina = (status: number) => new Response('<html>Entre no Wi-Fi</html>', { status });

type Gravado = { autor: string; em: number; novo: NovoLancamento; motivo: string | null };
let sessao: typeof RUI | null;
let gravados: Map<string, Gravado>;
let semRede: boolean;
// Olha cada chamada antes do servidor. `'perder'` deixa gravar e some com a resposta.
let antes: (chamada: string, corpo: NovoLancamento) => Response | 'perder' | void | Promise<Response | 'perder' | void>;
const chamadas: string[] = [];
const enviados: NovoLancamento[] = [];

const diaDe = (em: number) => hojeEmSaoPaulo(em);
function lista(data: string) {
  const linhas = new Map<string, LinhaDaColeta>();
  for (const [id, { autor, em, novo, motivo }] of gravados) {
    if (diaDe(em) !== data) continue;
    const unidade = 'produtoUnidadeId' in novo ? OPCOES.produtos[0].unidades.find((u) => u.produtoUnidadeId === novo.produtoUnidadeId)! : undefined;
    const chave = unidade?.produtoUnidadeId ?? ('nome' in novo ? novo.nome : '');
    const linha: LinhaDaColeta = linhas.get(chave) ?? {
      tipo: unidade ? 'produto' : 'escrito', id: chave, nome: unidade ? 'Tomate' : chave, unidade: unidade?.nome ?? 'Caixa', conteudo: null, unidadeId: 'caixa', aceitaFracao: false, coletado: 0, lancamentos: [],
    };
    const lancamento: LancamentoDaColeta = {
      id, fornecedor: OPCOES.fornecedores.find((f) => f.id === novo.fornecedorId)!.nome, quantidade: novo.quantidade, lancadoEm: new Date(em).toISOString(), meu: autor === sessao?.id, motivoAnulacao: motivo,
    };
    linha.lancamentos.push(lancamento);
    if (motivo === null) linha.coletado += novo.quantidade;
    linhas.set(chave, linha);
  }
  return [...linhas.values()];
}
function servidor(metodo: string, url: string, corpo: NovoLancamento & { motivo?: string }): Response {
  const { pathname, searchParams } = new URL(url, 'http://localhost');
  if (pathname === '/api/sessao') {
    if (metodo === 'DELETE') sessao = null;
    return ok({ usuario: sessao });
  }
  if (!sessao) return recusa(401, 'SEM_SESSAO', 'Entre de novo para continuar.');
  const hoje = hojeEmSaoPaulo();
  if (pathname === '/api/coleta/opcoes') return ok(OPCOES);
  if (pathname === '/api/coleta') {
    const data = searchParams.get('data') ?? hoje;
    return ok({ hoje, ontem: somarDias(hoje, -1), data, linhas: lista(data), aBuscar: [] });
  }
  if (metodo === 'POST' && corpo.pessoaId !== sessao.id) return recusa(409, 'OUTRA_PESSOA', 'A conta mudou neste aparelho. Entre de novo com a sua.');
  const anular = /lancamentos\/(.+)\/anular$/.exec(pathname);
  if (anular) {
    const atual = gravados.get(anular[1]);
    if (!atual || (sessao.papel !== 'admin' && diaDe(atual.em) < somarDias(hoje, -1))) return recusa(404, 'LANCAMENTO_NAO_ENCONTRADO', 'Lançamento não encontrado.');
    atual.motivo ??= corpo.motivo!;
    return ok({ lancamento: {} });
  }
  const repetido = gravados.has(corpo.id);
  if (!repetido) {
    if (corpo.haSegundos < 0 || corpo.haSegundos > (30 * DIA) / 1000) return recusa(400, 'CAMPO_INVALIDO', 'Os dados enviados estão com erro.', 'haSegundos');
    gravados.set(corpo.id, { autor: sessao.id, em: Date.now() - corpo.haSegundos * 1000, novo: corpo, motivo: null });
  }
  return resposta({ success: true, data: { lancamento: { quantidade: corpo.quantidade, unidade: 'Caixa', nome: 'Tomate', fornecedor: 'João' }, repetido } }, repetido ? 200 : 201);
}

// O jsdom não tem. Sem ele, o envio que sobrou de um teste andaria junto com o do seguinte.
Object.defineProperty(navigator, 'locks', { value: locks });
beforeEach(() => {
  // O jsdom não tem o `<dialog>` completo.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  [sessao, gravados, semRede, antes] = [RUI, new Map(), false, () => {}];
  chamadas.length = enviados.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method = 'GET', body }: RequestInit) => {
    if (semRede) throw new TypeError('Failed to fetch');
    const corpo = body ? JSON.parse(body as string) : {};
    const chamada = `${method} ${url.replace('/api', '').replace(/lancamentos\/.+\/anular/, 'lancamentos/anular')}`;
    chamadas.push(chamada);
    if (chamada === 'POST /coleta/lancamentos') enviados.push(corpo);
    const pronta = await antes(chamada, corpo);
    if (pronta instanceof Response) return pronta;
    const res = servidor(method, url, corpo);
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

const TELAS = { coleta: ['/equipe/coleta/', Coleta], lancar: ['/equipe/coleta/lancar/', LancarColeta], envios: ['/equipe/envios/', Envios], conta: ['/conta/', Conta] } as const;
type Qual = keyof typeof TELAS;
// Abre o app do zero. Devolve como trocar de tela sem perder a memória.
function abrir(tela: Qual, busca = '') {
  cleanup();
  const ir = (qual: Qual, com = '') => {
    const [caminho, Tela] = TELAS[qual];
    window.history.replaceState(null, '', caminho + com);
    return <Area><Tela key={qual + com} /></Area>;
  };
  const { rerender } = render(ir(tela, busca), { wrapper: QueryProvider });
  return (qual: Qual, com = '') => rerender(ir(qual, com));
}
const guardarOpcoes = (pessoa = RUI, em = Date.now()) => {
  localStorage.setItem('quem-entrou', JSON.stringify({ usuario: pessoa, em: Date.now() }));
  localStorage.setItem('opcoes-da-coleta', JSON.stringify({ usuarioId: pessoa.id, em, valor: OPCOES }));
};
const texto = () => screen.getByRole('main').textContent;
const botao = (nome: string | RegExp) => screen.getByRole('button', { name: nome });
const regiao = (nome: RegExp) => within(screen.getByRole('region', { name: nome }));
const cartoes = (nome: RegExp) => regiao(nome).getAllByRole('listitem').map((li) => li.textContent);
const aoVoltar = () => act(async () => void window.dispatchEvent(new Event('visibilitychange')));
async function lancar(quantidade = '6', produto = 'Tomate, Caixa', fornecedor = 'João') {
  fireEvent.click(await screen.findByRole('button', { name: produto }));
  fireEvent.change(screen.getByLabelText(/^Quantidade de/), { target: { value: quantidade } });
  const outro = screen.queryByRole('button', { name: 'Buscar outro fornecedor' });
  if (!screen.queryByRole('radio', { name: fornecedor })) {
    if (outro) fireEvent.click(outro);
    fireEvent.click(botao(fornecedor));
  } else fireEvent.click(screen.getByRole('radio', { name: fornecedor }));
  router.replace.mockClear();
  fireEvent.click(botao('Lançar'));
}
const lancou = () => waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/coleta/'));

async function tabela<T>(fn: (envios: ReturnType<Dexie['table']>) => PromiseLike<T>): Promise<T> {
  const db = new Dexie('fila');
  db.version(1).stores({ envios: '++ordem, &id, pessoaId' });
  try {
    return await fn(db.table('envios'));
  } finally {
    db.close();
  }
}
const naFila = () => tabela((envios) => envios.toArray()) as Promise<Envio[]>;
const vazia = () => waitFor(async () => expect(await naFila()).toEqual([]));
// Direto na fila, como se tivesse sido lançado antes.
async function esperar(id: string, dados: Partial<Envio> & { quantidade?: number } = {}) {
  const { quantidade = 6, ...resto } = dados;
  const envio = { id, pessoaId: 'rui', tipo: 'coleta', texto: `${quantidade} Caixa de Tomate, de João`, corpo: { fornecedorId: 'joao', quantidade, produtoUnidadeId: 'tomate' }, em: Date.now(), desfeito: false, situacao: 'aguardando', erro: null, ...resto };
  await tabela((envios) => envios.add(envio));
}

test('1 e 11: com internet, volta na hora, grava uma linha e nunca aparece duas vezes nem some dos dois lugares', async () => {
  let soltar = () => {};
  antes = (chamada) => (chamada.startsWith('POST') ? new Promise<void>((resolve) => (soltar = resolve)) : undefined);
  const ir = abrir('lancar');
  await lancar();
  // A resposta ainda não veio.
  await lancou();
  await waitFor(() => expect(enviados).toHaveLength(1));
  ir('coleta');
  expect(await screen.findByText('Lançado: 6 Caixa de Tomate, de João.')).toBeInTheDocument();
  await screen.findByText('Nada lançado neste dia.');
  expect(cartoes(/^Aguardando envio \(1\)$/)).toEqual([expect.stringMatching(/^6 Caixa de Tomate, de João\d\d\/\d\d, \d\d:\d\d$/)]);
  expect(texto()).toContain('Entram na soma e saem de A buscar quando chegarem.');

  const errados: string[] = [];
  const observador = new MutationObserver(() => {
    const vezes = Number(texto()!.includes('6 Caixa de Tomate, de João')) + Number(texto()!.includes('Tomate, Caixa6, de João'));
    if (vezes !== 1) errados.push(texto()!);
  });
  observador.observe(document.body, { subtree: true, childList: true, characterData: true });
  await act(async () => soltar());
  await waitFor(() => expect(texto()).toContain('Tomate, Caixa6, de João'));
  await vazia();
  await waitFor(() => expect(screen.queryByRole('region', { name: /^Aguardando/ })).toBeNull());
  observador.disconnect();
  expect(errados).toEqual([]);
  expect([gravados.size, enviados.length]).toEqual([1, 1]);
});

test('1: a faixa não aparece se a resposta vier em menos de um segundo', async () => {
  const vistos: string[] = [];
  const observador = new MutationObserver(() => vistos.push(document.body.textContent!));
  observador.observe(document.body, { subtree: true, childList: true, characterData: true });
  const ir = abrir('lancar');
  await lancar();
  await lancou();
  ir('coleta');
  await vazia();
  await act(() => new Promise((resolve) => setTimeout(resolve, 1200)));
  observador.disconnect();
  expect(vistos.filter((t) => /\d aguardando envio/.test(t))).toEqual([]);
});

test('2 e 3: aberto do zero sem internet, lança três, fecha e abre; com ela de volta, vão sozinhos, na ordem e com a hora do toque', async () => {
  guardarOpcoes();
  semRede = true;
  const ir = abrir('lancar');
  expect(await screen.findByText('Sem internet. Pode lançar: fica guardado no aparelho e vai depois.')).toBeInTheDocument();
  vi.useFakeTimers({ toFake: ['Date'] });
  await lancar('6');
  await lancou();
  ir('lancar', '?x=2');
  await lancar('2,5', 'Tomate, Kg', 'Maria');
  await lancou();
  ir('lancar', '?x=3');
  fireEvent.change(await screen.findByLabelText('Buscar produto'), { target: { value: 'Jiló' } });
  fireEvent.click(botao('Escrever o nome'));
  fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'caixa' } });
  fireEvent.change(screen.getByLabelText(/^Quantidade de/), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Maria' }));
  router.replace.mockClear();
  // Toque duplo.
  fireEvent.click(botao('Lançar'));
  fireEvent.click(botao('Lançar'));
  await lancou();
  const guardados = await naFila();
  expect(guardados.map((e) => e.texto)).toEqual(['6 Caixa de Tomate, de João', '2,5 Kg de Tomate, de Maria', '3 Caixa de Jiló, de Maria']);

  abrir('coleta');
  expect(await screen.findByText(/3 aguardando envio/)).toBeInTheDocument();
  expect(cartoes(/^Aguardando envio \(3\)$/)).toHaveLength(3);
  expect(enviados).toEqual([]);
  expect(screen.getByRole('link', { name: 'Ver envios' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/envios\/?$/));
  vi.setSystemTime(Date.now() + 2 * HORA);
  semRede = false;
  await act(async () => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });
  await vazia();
  expect(enviados.map((e) => e.id)).toEqual(guardados.map((e) => e.id));
  for (const { haSegundos } of enviados) expect(Math.abs(haSegundos - 7200)).toBeLessThan(30);
  expect(gravados.size).toBe(3);
  await waitFor(() => expect(screen.queryByText(/aguardando envio/)).toBeNull());
});

test('4: o servidor volta sem o navegador avisar: vai em até 20 segundos', async () => {
  await esperar('a');
  antes = (chamada) => (chamada.startsWith('POST') ? recusa(503, 'SISTEMA_OCUPADO', 'x') : undefined);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  abrir('envios');
  await vi.waitFor(() => expect(texto()).toContain('O sistema está fora do ar. Está tudo guardado neste aparelho.'));
  antes = () => {};
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  await vi.waitFor(async () => expect(await naFila()).toEqual([]));
  await vi.waitFor(() => expect(texto()).toBe('Tudo enviado.'));
  const total = chamadas.length;
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(chamadas).toHaveLength(total);
});

test('6: resposta perdida: continua esperando, e o reenvio não duplica nem muda a hora', async () => {
  await esperar('a');
  antes = (chamada) => (chamada.startsWith('POST') ? 'perder' : undefined);
  abrir('envios');
  await waitFor(() => expect(texto()).toContain('Sem conexão. Está tudo guardado neste aparelho.'));
  expect([gravados.size, (await naFila())[0].situacao]).toEqual([1, 'aguardando']);
  antes = () => {};
  fireEvent.click(botao('Tentar de novo'));
  await waitFor(() => expect(texto()).toBe('Tudo enviado.'));
  // O botão tocado sumiu.
  await waitFor(() => expect(screen.getByText('Tudo enviado.')).toHaveFocus());
  expect([gravados.size, new Set(enviados.map(({ id }) => id)).size]).toEqual([1, 1]);
  expect(enviados.length).toBeGreaterThan(1);
});

test('7 e 8: defeito não segura os outros nem descarta; o recusado mostra o motivo e só sai com "Tirar da lista"', async () => {
  await esperar('a', { quantidade: 1 });
  await esperar('b', { quantidade: 2 });
  await esperar('c', { quantidade: 3 });
  antes = (chamada, { id }) => {
    if (!chamada.startsWith('POST')) return;
    if (id === 'a') return pagina(404);
    if (id === 'b') return recusa(404, 'ITEM_NAO_ENCONTRADO', 'Este produto não existe mais no cadastro.', 'produtoUnidadeId');
  };
  const ir = abrir('envios');
  await waitFor(() => expect(cartoes(/^Não foram aceitos \(1\)$/)).toEqual([expect.stringMatching(/^2 Caixa de Tomate, de João.+Este produto não existe mais no cadastro\.Tirar da lista/)]));
  await waitFor(() => expect(cartoes(/^Aguardando envio \(1\)$/)).toEqual([expect.stringMatching(/^1 Caixa/)]));
  expect([...gravados.keys()]).toEqual(['c']);
  // Fora de Envios, a faixa conta os dois.
  expect(screen.queryByText(/^1 aguardando/)).toBeNull();
  ir('coleta');
  expect(await screen.findByText('1 aguardando envio, 1 não foi aceito')).toBeInTheDocument();

  ir('envios');
  await waitFor(() => expect(cartoes(/^Não foram aceitos/)).toHaveLength(1));
  fireEvent.click(botao('Tentar de novo'));
  await waitFor(() => expect(enviados.filter(({ id }) => id === 'b')).toHaveLength(2));
  await waitFor(() => expect(cartoes(/^Não foram aceitos \(1\)$/)).toHaveLength(1));
  await waitFor(() => expect(botao('Tentar de novo')).not.toHaveAttribute('aria-busy'));
  fireEvent.click(botao('Tirar da lista: 2 Caixa de Tomate, de João'));
  const pergunta = within(screen.getByRole('dialog', { name: 'Tirar da lista?' }));
  expect(pergunta.getByText('O sistema não aceitou este lançamento. Se ainda vale, lance de novo.')).toBeInTheDocument();
  fireEvent.click(pergunta.getByRole('button', { name: 'Tirar da lista' }));
  await waitFor(() => expect(screen.queryByRole('region', { name: /^Não foram/ })).toBeNull());
  expect((await naFila()).map(({ id }) => id)).toEqual(['a']);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Aguardando envio (1)' })).toHaveFocus());
});

test('a faixa conta cada situação, no singular e no plural, só fora de Envios', async () => {
  antes = (chamada) => (chamada.startsWith('POST') ? recusa(503, 'x', 'x') : undefined);
  const recusado = { situacao: 'recusado', erro: 'x' } as const;
  const passos: [() => Promise<void>, string][] = [
    [() => esperar('a', recusado), '1 não foi aceito'], [() => esperar('b', recusado), '2 não foram aceitos'],
    [() => esperar('c'), '1 aguardando envio, 2 não foram aceitos'], [() => esperar('d'), '2 aguardando envio, 2 não foram aceitos'],
  ];
  const ir = abrir('conta');
  for (const [mudar, esperado] of passos) {
    await mudar();
    ir('conta');
    expect(await within(await screen.findByRole('status')).findByText(esperado)).toBeInTheDocument();
    ir('envios');
    await waitFor(() => expect(screen.queryByText(esperado)).toBeNull());
  }
});

test('9: sessão encerrada: a tela fecha, nada se perde, e vai com a hora do toque quando a pessoa volta', async () => {
  await esperar('a', { em: Date.now() - HORA });
  guardarOpcoes();
  // A sessão responde, mas acaba antes do envio.
  antes = (chamada) => {
    if (chamada.startsWith('POST')) sessao = null;
  };
  abrir('coleta');
  await waitFor(() => expect(enviados.length).toBeGreaterThan(0));
  await waitFor(() => expect(screen.queryByRole('navigation')).toBeNull());
  expect([gravados.size, (await naFila())[0].situacao]).toEqual([0, 'aguardando']);
  [sessao, antes] = [RUI, () => {}];
  abrir('coleta');
  await vazia();
  expect(Math.abs(enviados.at(-1)!.haSegundos - 3600)).toBeLessThan(10);
});

test('11: a busca de Coleta que saiu antes do lançamento não vale: a lista é buscada de novo', async () => {
  await esperar('a');
  let soltar = () => {};
  let listas = 0;
  antes = async (chamada) => {
    if (chamada !== 'GET /coleta') return;
    listas += 1;
    // A primeira já leu o banco, sem o lançamento, e chega por último.
    if (listas > 1) return;
    const velha = servidor('GET', '/api/coleta', {} as never);
    await new Promise<void>((resolve) => (soltar = resolve));
    return velha;
  };
  abrir('coleta');
  await vazia();
  await act(async () => soltar());
  expect(listas).toBeGreaterThan(1);
  await waitFor(() => expect(texto()).toContain('Tomate, Caixa6, de João'));
  expect(localStorage.getItem('coleta')).toContain('"coletado":6');
});

test('12: chegou e a lista não atualiza: "Já chegou", fora da soma, sem enviar outra vez', async () => {
  await esperar('a');
  antes = (chamada) => (chamada === 'GET /coleta' && gravados.size > 0 ? recusa(500, 'ERRO_INTERNO', 'x') : undefined);
  const ir = abrir('coleta');
  expect(await screen.findByText('Já chegou. Falta atualizar a lista.')).toBeInTheDocument();
  expect((await naFila())[0].situacao).toBe('enviado');
  ir('envios');
  expect(await screen.findByText('Tudo enviado.')).toBeInTheDocument();
  antes = () => {};
  await aoVoltar();
  await vazia();
  expect(enviados).toHaveLength(1);
});

test('11: enviado por outra aba, que o tira da fila: não some dos dois lugares, e a lista é buscada de novo', async () => {
  await esperar('a');
  antes = (chamada) => (chamada.startsWith('POST') ? recusa(503, 'x', 'x') : undefined);
  abrir('coleta');
  await screen.findByText('Nada lançado neste dia.');
  await screen.findByRole('region', { name: 'Aguardando envio (1)' });
  await waitFor(() => expect(enviados.length).toBeGreaterThan(0));
  let sumiu = false;
  const observador = new MutationObserver(() => (sumiu ||= !/6 Caixa de Tomate, de João|Tomate, Caixa6, de João/.test(texto()!)));
  observador.observe(document.body, { subtree: true, childList: true, characterData: true });
  gravados.set('a', { autor: 'rui', em: Date.now(), novo: enviados[0], motivo: null });
  await act(() => tabela((envios) => envios.clear()));
  await waitFor(() => expect(texto()).toContain('Tomate, Caixa6, de João'));
  await waitFor(() => expect(screen.queryByRole('region', { name: /^Aguardando/ })).toBeNull());
  observador.disconnect();
  expect(sumiu).toBe(false);
});

test('13 e 14: relógio atrasado no meio vai com 0; passou de 30 dias, não entra, a não ser que já estivesse gravado', async () => {
  const passou = 30 * DIA + 1000;
  await esperar('futuro', { em: Date.now() + 3 * HORA });
  await esperar('velho', { em: Date.now() - passou, quantidade: 1 });
  await esperar('gravado', { em: Date.now() - passou, quantidade: 2 });
  gravados.set('gravado', { autor: 'rui', em: Date.now() - passou, novo: { id: 'gravado', pessoaId: 'rui', haSegundos: 0, fornecedorId: 'joao', quantidade: 2, produtoUnidadeId: 'tomate' }, motivo: null });
  abrir('envios');
  await waitFor(() => expect(cartoes(/^Não foram aceitos \(1\)$/)[0]).toContain('Passou de 30 dias e não pode mais entrar com a data certa. Se ainda vale, lance de novo.'));
  await waitFor(async () => expect((await naFila()).map(({ id }) => id)).toEqual(['velho']));
  expect(enviados.map(({ id, haSegundos }) => [id, haSegundos >= (30 * DIA) / 1000])).toEqual([['futuro', false], ['velho', true], ['gravado', true]]);
  expect(enviados[0].haSegundos).toBe(0);
});

test('15: desfeito sem internet: entra anulado, com o motivo, fora da soma; também se a conexão cai entre lançar e anular', async () => {
  guardarOpcoes();
  semRede = true;
  await esperar('a');
  const ir = abrir('envios');
  fireEvent.click(await screen.findByRole('button', { name: 'Desfazer: 6 Caixa de Tomate, de João' }));
  const pergunta = within(screen.getByRole('dialog', { name: 'Desfazer este lançamento?' }));
  expect(pergunta.getByText('6 Caixa de Tomate, de João. Ele vai entrar como anulado e não conta.')).toBeInTheDocument();
  fireEvent.click(pergunta.getByRole('button', { name: 'Voltar' }));
  expect((await naFila())[0].desfeito).toBe(false);
  fireEvent.click(botao(/^Desfazer: /));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Desfazer' }));
  expect(await screen.findByText('Desfeito. Vai entrar como anulado.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Desfazer/ })).toBeNull();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Aguardando envio (1)' })).toHaveFocus());

  semRede = false;
  let caiu = false;
  antes = (chamada) => {
    if (chamada !== 'POST /coleta/lancamentos/anular' || caiu) return;
    caiu = true;
    throw new TypeError('Failed to fetch');
  };
  await aoVoltar();
  await waitFor(() => expect(caiu).toBe(true));
  expect(gravados.get('a')!.motivo).toBeNull();
  await waitFor(() => expect(botao('Tentar de novo')).toBeInTheDocument());
  fireEvent.click(botao('Tentar de novo'));
  await vazia();
  expect([...gravados.values()].map(({ motivo }) => motivo)).toEqual(['Desfeito antes de ser enviado.']);
  ir('coleta');
  expect(await screen.findByRole('region', { name: 'Anulados (1)' })).toHaveTextContent('Tomate, Caixa');
  expect(texto()).toContain('Nada lançado neste dia.');
});

test('15: chegou com a pergunta aberta: a pessoa é avisada, e o foco não se perde', async () => {
  await esperar('a');
  let soltar = () => {};
  antes = (chamada) => (chamada.startsWith('POST') ? new Promise<void>((resolve) => (soltar = resolve)) : undefined);
  abrir('envios');
  expect(await screen.findByText('Enviando')).toBeInTheDocument();
  fireEvent.click(botao(/^Desfazer: /));
  await act(async () => soltar());
  await vazia();
  const pergunta = within(screen.getByRole('dialog'));
  fireEvent.click(pergunta.getByRole('button', { name: 'Desfazer' }));
  expect(await pergunta.findByRole('alert')).toHaveTextContent('Este lançamento já chegou. Para tirar, anule em Coleta.');
  expect(gravados.get('a')!.motivo).toBeNull();
  fireEvent.click(pergunta.getByRole('button', { name: 'Voltar' }));
  await waitFor(() => expect(screen.getByText('Tudo enviado.')).toHaveFocus());
});

test('1.10d, 16: a conta troca entre lançar e anular o desfeito: não é anulado no nome da outra, espera, e vai quando a primeira volta', async () => {
  await esperar('a', { desfeito: true });
  antes = (chamada) => void (chamada === 'POST /coleta/lancamentos/anular' && sessao === RUI && (sessao = ANA));
  abrir('envios');
  await waitFor(() => expect(sessao).toBe(ANA));
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
  expect(gravados.get('a')).toMatchObject({ autor: 'rui', motivo: null });
  expect(await naFila()).toMatchObject([{ id: 'a', pessoaId: 'rui', desfeito: true, situacao: 'aguardando' }]);
  // Com a Ana dentro, nada do Rui sai.
  abrir('envios');
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
  expect(gravados.get('a')!.motivo).toBeNull();
  [sessao, antes] = [RUI, () => {}];
  localStorage.clear();
  abrir('envios');
  await vazia();
  expect(gravados.get('a')).toMatchObject({ autor: 'rui', motivo: 'Desfeito antes de ser enviado.' });
});

test('16: o de anteontem: o funcionário é avisado para pedir ao dono; o admin anula', async () => {
  await esperar('a', { em: Date.now() - 2 * DIA, desfeito: true });
  abrir('envios');
  await waitFor(() => expect(cartoes(/^Não foram aceitos \(1\)$/)[0]).toContain('Este lançamento foi gravado, e o prazo para você anular já passou. Peça ao dono para anular.'));
  expect(gravados.get('a')!.motivo).toBeNull();
  fireEvent.click(botao(/^Tirar da lista/));
  expect(within(screen.getByRole('dialog')).getByText('Ele está gravado e ainda conta. Só sai desta lista.')).toBeInTheDocument();
  sessao = TIO;
  localStorage.clear();
  await esperar('b', { pessoaId: 'tio', em: Date.now() - 2 * DIA, desfeito: true });
  abrir('envios');
  await waitFor(() => expect(gravados.get('b')?.motivo).toBe('Desfeito antes de ser enviado.'));
});

test('desfeito e recusado: sem ter sido gravado, só resta tirar da lista; se a recusa foi ao anular, diz que ainda conta', async () => {
  await esperar('a', { em: Date.now() - 31 * DIA, desfeito: true });
  abrir('envios');
  const aviso = 'Você desfez este lançamento, e ele não foi gravado. Pode tirar da lista.';
  await waitFor(() => expect(cartoes(/^Não foram aceitos \(1\)$/)[0]).toContain(aviso));
  expect(texto()).not.toContain('lance de novo');
  fireEvent.click(botao(/^Tirar da lista/));
  const pergunta = within(screen.getByRole('dialog', { name: 'Tirar da lista?' }));
  expect(pergunta.getByText(aviso)).toBeInTheDocument();
  fireEvent.click(pergunta.getByRole('button', { name: 'Tirar da lista' }));
  await vazia();
  expect(gravados.size).toBe(0);

  await esperar('b', { desfeito: true });
  antes = (chamada) => (chamada.endsWith('/anular') ? recusa(409, 'X', 'Não deu para anular.') : undefined);
  abrir('envios');
  await waitFor(() => expect(cartoes(/^Não foram aceitos \(1\)$/)[0]).toContain('Não deu para anular.'));
  fireEvent.click(botao(/^Tirar da lista/));
  expect(within(screen.getByRole('dialog')).getByText('Ele está gravado e ainda conta. Só sai desta lista.')).toBeInTheDocument();
  expect(gravados.size).toBe(1);
});

test.each([
  ['409', () => recusa(409, 'OUTRA_PESSOA', 'x')], ['503', () => recusa(503, 'x', 'x')], ['conexão cortada', () => Promise.reject(new TypeError('Failed to fetch'))],
] as const)('a sessão confirmada de novo durante o envio não repete o que falhou: %s', async (_, falhar) => {
  await esperar('a');
  let soltar = () => {};
  antes = (chamada) => (chamada.startsWith('POST') ? new Promise<void>((resolve) => (soltar = resolve)).then(falhar) : undefined);
  abrir('coleta');
  await waitFor(() => expect(enviados).toHaveLength(1));
  const sessoes = () => chamadas.filter((chamada) => chamada === 'GET /sessao').length;
  const jaForam = sessoes();
  await aoVoltar();
  await waitFor(() => expect(sessoes()).toBeGreaterThan(jaForam));
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  await act(async () => soltar());
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
  expect(enviados).toHaveLength(1);
  expect((await naFila()).map(({ situacao }) => situacao)).toEqual(['aguardando']);
});

test('com item recusado, a faixa da fila vem antes do aviso de sucesso que chega depois; sem ele, o aviso vem antes', async () => {
  function Avisar() {
    const { avisar } = useAviso();
    return <button onClick={() => avisar({ texto: 'Salvo.', tela: null })}>Avisar</button>;
  }
  const embaixo = () => document.querySelector('[data-faixas]')?.textContent;
  antes = (chamada) => (chamada.startsWith('POST') ? recusa(503, 'x', 'x') : undefined);
  await esperar('a');
  for (const [situacao, texto, comAviso] of [['aguardando', '1 aguardando envioVer', 'Salvo.'], ['recusado', '1 não foi aceitoVer', '1 não foi aceitoVer']]) {
    await tabela((envios) => envios.toCollection().modify({ situacao }));
    cleanup();
    window.history.replaceState(null, '', '/equipe/coleta/');
    render(<Area><Avisar /></Area>, { wrapper: QueryProvider });
    await waitFor(() => expect(embaixo()).toBe(texto), { timeout: 3000 });
    fireEvent.click(botao('Avisar'));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(embaixo()).toBe(comAviso);
  }
});

test('17 e 18: ao sair, avisa quantos faltam e guarda; Ana não vê nem envia nada de Rui; ele volta, e vão no nome dele', async () => {
  await esperar('a', { quantidade: 77 });
  await esperar('b', { quantidade: 88, situacao: 'recusado', erro: 'x' });
  antes = (chamada) => (chamada.startsWith('POST') ? recusa(503, 'x', 'x') : undefined);
  abrir('conta');
  expect(await screen.findByText('2 lançamentos ainda não foram enviados. Eles ficam neste aparelho e só vão quando você entrar de novo aqui.')).toBeInTheDocument();
  fireEvent.click(botao('Sair'));
  await waitFor(() => expect(sessao).toBeNull());
  expect(await naFila()).toHaveLength(2);

  // A sessão passa a ser de Ana, com a aba de Rui ainda aberta.
  cleanup();
  antes = () => {};
  localStorage.setItem('quem-entrou', JSON.stringify({ usuario: RUI, em: Date.now() }));
  sessao = RUI;
  antes = (chamada) => {
    if (chamada.startsWith('POST')) sessao = ANA;
  };
  enviados.length = 0;
  abrir('coleta');
  await waitFor(() => expect(enviados).toHaveLength(1));
  await waitFor(async () => expect((await naFila()).map(({ situacao }) => situacao)).toEqual(['aguardando', 'recusado']));
  expect(gravados.size).toBe(0);

  antes = () => {};
  enviados.length = 0;
  localStorage.clear();
  const vistos: string[] = [];
  for (const tela of ['coleta', 'envios', 'conta'] as const) {
    abrir(tela);
    const observador = new MutationObserver(() => vistos.push(document.body.textContent!));
    observador.observe(document.body, { subtree: true, childList: true, characterData: true });
    await screen.findByRole('heading', { level: 1 });
    await act(() => new Promise((resolve) => setTimeout(resolve, 1300)));
    observador.disconnect();
  }
  expect(vistos.filter((t) => /77|88|aguardando envio|não foi aceito|ainda não f/.test(t))).toEqual([]);
  expect([enviados, gravados.size]).toEqual([[], 0]);

  sessao = RUI;
  abrir('coleta');
  await waitFor(() => expect([...gravados.values()].map(({ autor, novo }) => [autor, novo.quantidade])).toEqual([['rui', 77]]));
}, 15_000);

test('19: as opções guardadas: só da mesma pessoa, por 30 dias, com o formato certo; sem elas, o aviso', async () => {
  abrir('coleta');
  await waitFor(() => expect(localStorage.getItem('opcoes-da-coleta')).not.toBeNull());
  expect(JSON.parse(localStorage.getItem('opcoes-da-coleta')!)).toEqual({ usuarioId: 'rui', em: expect.any(Number), valor: OPCOES });
  semRede = true;
  for (const estragar of [
    () => localStorage.removeItem('opcoes-da-coleta'), () => guardarOpcoes(RUI, Date.now() - 31 * DIA), () => localStorage.setItem('opcoes-da-coleta', '{estragado'),
    () => localStorage.setItem('opcoes-da-coleta', JSON.stringify({ usuarioId: 'rui', em: Date.now(), valor: { ...OPCOES, produtos: [{ id: 'p' }] } })),
    () => localStorage.setItem('opcoes-da-coleta', JSON.stringify({ usuarioId: 'ana', em: Date.now(), valor: OPCOES })),
  ]) {
    guardarOpcoes();
    estragar();
    abrir('lancar');
    expect(await screen.findByText('Sem internet. Abra a Coleta uma vez com internet para poder lançar sem ela.')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  }
});

test('Lançar sem internet: pela linha, com a lista do aparelho; se não achar, na escolha do produto; e o repetido conta o que espera', async () => {
  gravados.set('v', { autor: 'rui', em: Date.now(), novo: { id: 'v', pessoaId: 'rui', haSegundos: 0, fornecedorId: 'joao', quantidade: 4, produtoUnidadeId: 'tomate' }, motivo: null });
  abrir('coleta');
  await waitFor(() => expect(localStorage.getItem('coleta')).toContain('Tomate'));
  await waitFor(() => expect(localStorage.getItem('opcoes-da-coleta')).not.toBeNull());
  semRede = true;
  await esperar('a');
  await esperar('d', { quantidade: 9, desfeito: true });
  await esperar('o', { quantidade: 5, em: Date.now() - 2 * DIA });
  const ir = abrir('lancar', `?id=v&data=${hojeEmSaoPaulo()}`);
  expect(await screen.findByRole('heading', { level: 2, name: 'Tomate, Caixa' })).toBeInTheDocument();
  await screen.findByText(/^Sem internet\. Pode lançar/);
  expect(regiao(/^Já lançados$/).queryByRole('link', { name: /^Anular/ })).toBeNull();
  fireEvent.click(botao('João'));
  expect(await screen.findByText('Hoje já tem 4 e 6 de João neste produto. Se for mais uma viagem, pode lançar.')).toBeInTheDocument();
  ir('lancar', '?id=nada');
  expect(await screen.findByLabelText('Buscar produto')).toBeInTheDocument();
});

test('a internet volta com o formulário preenchido: nada do que foi digitado se perde', async () => {
  guardarOpcoes();
  semRede = true;
  abrir('lancar', '?id=nada');
  fireEvent.click(await screen.findByRole('button', { name: 'Tomate, Caixa' }));
  fireEvent.change(screen.getByLabelText(/^Quantidade de/), { target: { value: '7' } });
  await screen.findByText(/^Sem internet\. Pode lançar/);
  semRede = false;
  await aoVoltar();
  await waitFor(() => expect(screen.queryByText(/^Sem internet\. Pode lançar/)).toBeNull());
  expect(screen.getByLabelText(/^Quantidade de/)).toHaveValue('7');
});

test('20: aparelho cheio: com internet, lança direto; sem ela, avisa e grava uma linha só, com a hora do primeiro toque', async () => {
  const cheio = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
    throw new DOMException('cheio', 'QuotaExceededError');
  });
  const ir = abrir('lancar');
  await lancar();
  await lancou();
  expect([gravados.size, (await naFila()).length]).toEqual([1, 0]);

  vi.useFakeTimers({ toFake: ['Date'] });
  semRede = true;
  ir('lancar', '?x=2');
  await lancar('3');
  expect(await screen.findByText('Este aparelho não conseguiu guardar o lançamento, e não há internet. Não feche esta tela e tente de novo.')).toBeInTheDocument();
  expect([router.replace.mock.calls.length, screen.getByLabelText<HTMLInputElement>(/^Quantidade de/).value, screen.getByRole<HTMLInputElement>('radio', { name: 'João' }).checked]).toEqual([0, '3', true]);
  vi.setSystemTime(Date.now() + 120_000);
  // O aparelho volta a guardar, mas a tela segue pelo mesmo caminho: só ele confere o que o servidor já tem.
  cheio.mockRestore();
  semRede = false;
  fireEvent.click(botao('Lançar'));
  await lancou();
  expect(enviados.at(-1)).toMatchObject({ quantidade: 3, haSegundos: 120 });
  expect([gravados.size, (await naFila()).length]).toEqual([2, 0]);
});

test('22: o cliente não abre Envios, e o banco da fila nem é criado', async () => {
  sessao = { id: 'caio', nome: 'Caio', papel: 'cliente' };
  await Dexie.delete('fila');
  abrir('envios');
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/cliente/inicio/'));
  abrir('conta');
  await screen.findByRole('button', { name: 'Sair' });
  expect((await indexedDB.databases()).map(({ name }) => name)).not.toContain('fila');
});

test('preço de compra na fila: vai no corpo, e não aparece em Coleta, na faixa, em Envios, em localStorage nem para outra pessoa', async () => {
  sessao = TIO;
  guardarOpcoes(TIO);
  semRede = true;
  const ir = abrir('lancar');
  fireEvent.click(await screen.findByRole('button', { name: 'Tomate, Caixa' }));
  fireEvent.change(screen.getByLabelText('Preço de 1 Caixa, em R$ (opcional)'), { target: { value: '37,77' } });
  fireEvent.change(screen.getByLabelText(/^Quantidade de/), { target: { value: '6' } });
  fireEvent.click(botao('João'));
  fireEvent.click(botao('Lançar'));
  await lancou();
  expect((await naFila())[0]).toMatchObject({ pessoaId: 'tio', texto: '6 Caixa de Tomate, de João', corpo: { quantidade: 6, precoCentavos: 3777 } });
  const semPreco = () => {
    expect(document.body.textContent).not.toMatch(/37[.,]?77/);
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/3777|37,77|preco/i);
  };
  ir('coleta');
  expect(await screen.findByText(/1 aguardando envio/)).toBeInTheDocument();
  semPreco();
  ir('envios');
  await waitFor(() => expect(cartoes(/^Aguardando envio/)).toHaveLength(1));
  semPreco();

  // Outra pessoa no mesmo aparelho.
  sessao = ANA;
  semRede = false;
  localStorage.setItem('quem-entrou', JSON.stringify({ usuario: ANA, em: Date.now() }));
  abrir('envios');
  await waitFor(() => expect(texto()).toBe('Tudo enviado.'));
  expect(document.body.textContent).not.toMatch(/Tomate/);
  semPreco();
  expect(enviados).toEqual([]);

  sessao = TIO;
  localStorage.setItem('quem-entrou', JSON.stringify({ usuario: TIO, em: Date.now() }));
  abrir('coleta');
  await vazia();
  expect(enviados).toEqual([expect.objectContaining({ precoCentavos: 3777 })]);
});

test('admin que virou funcionário com preço na fila: esse não é aceito, com o motivo, e o seguinte vai', async () => {
  await esperar('a', { corpo: { fornecedorId: 'joao', quantidade: 6, produtoUnidadeId: 'tomate', precoCentavos: 3777 } });
  await esperar('b', { quantidade: 2 });
  antes = (chamada, corpo) => (chamada === 'POST /coleta/lancamentos' && corpo.precoCentavos !== undefined ? recusa(400, 'PRECO_SO_DO_DONO', 'Só o dono põe o preço. Lance de novo sem ele.', 'precoCentavos') : undefined);
  abrir('envios');
  await waitFor(() => expect(cartoes(/^Não foram aceitos \(1\)$/)).toEqual([expect.stringMatching(/^6 Caixa de Tomate, de João.+Só o dono põe o preço\. Lance de novo sem ele\./)]));
  await waitFor(() => expect([...gravados.keys()]).toEqual(['b']));
  expect(texto()).not.toMatch(/37[.,]?77/);
});
