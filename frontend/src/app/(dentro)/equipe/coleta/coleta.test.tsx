// @vitest-environment jsdom
// Coleta, Lançar e Anular dentro da moldura, com uma API falsa que grava, repete e recusa como o servidor. O que espera na fila está em envios.test.tsx.
import 'fake-indexeddb/auto';
import { locks } from 'node:worker_threads';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { hojeEmSaoPaulo, somarDias } from '@/lib/datas';
import { comODedo, simularLugares } from '@/lib/lugaresDeTeste';
import type { ABuscar, LancamentoDaColeta, LinhaDaColeta, NovoLancamento, OpcoesDaColeta } from '@/types/api';
import AnularLancamento from './anular/AnularLancamento';
import Coleta from './Coleta';
import LancarColeta from './lancar/LancarColeta';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

// Lido em cada teste: a lista guardada é comparada com o relógio do aparelho.
let hoje: string;
let ontem: string;
const diaEMes = (dia: string) => `${dia.slice(8)}/${dia.slice(5, 7)}`;
const lancamento = (id: string, quantidade: number, fornecedor: string | null = 'João', dados: Partial<LancamentoDaColeta> = {}): LancamentoDaColeta => ({
  id, fornecedor, quantidade, lancadoEm: '2026-12-29T11:40:00Z', meu: false, motivoAnulacao: null, ...dados,
});
const linha = (id: string, nome: string, lancamentos: LancamentoDaColeta[], dados: Partial<LinhaDaColeta> = {}): LinhaDaColeta => ({
  tipo: 'produto', id, nome, unidade: 'Caixa', conteudo: null, unidadeId: 'caixa', aceitaFracao: false,
  coletado: lancamentos.filter((l) => l.motivoAnulacao === null).reduce((soma, l) => soma + l.quantidade, 0), lancamentos, ...dados,
});
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);

const TODAS: OpcoesDaColeta = {
  produtos: [
    { id: 'p1', nome: 'Couve', unidades: [{ produtoUnidadeId: 'couve', nome: 'Molho', conteudo: null, aceitaFracao: false }] },
    { id: 'p2', nome: 'Tomate', unidades: [{ produtoUnidadeId: 'tomate', nome: 'Caixa', conteudo: '20 kg', aceitaFracao: false }, { produtoUnidadeId: 'tomate-kg', nome: 'Kg', conteudo: null, aceitaFracao: true }] },
  ],
  unidades: [{ id: 'caixa', nome: 'Caixa', aceitaFracao: false }, { id: 'kg', nome: 'Kg', aceitaFracao: true }],
  fornecedores: [{ id: 'joao', nome: 'João' }, { id: 'maria', nome: 'Maria' }, { id: 'ze', nome: 'Seu Zé' }],
};
let papel: 'admin' | 'funcionario';
let dias: Record<string, LinhaDaColeta[]>;
let aBuscar: ABuscar[];
let opcoes: OpcoesDaColeta;
let semRede: boolean;
let perderResposta: boolean;
let recusar: (() => Response) | null;
let gravados: Map<string, unknown>;
const enviados: [string, Record<string, unknown>][] = [];

function servidor(url: string, { method, body }: RequestInit) {
  const { pathname, searchParams } = new URL(url, 'http://localhost');
  if (pathname === '/api/sessao') return ok({ usuario: { id: 'eu', nome: 'Rui', papel } });
  if (pathname === '/api/coleta/opcoes') return ok(opcoes);
  if (pathname === '/api/coleta') {
    const data = searchParams.get('data') ?? hoje;
    if (papel === 'funcionario' && ![hoje, ontem].includes(data)) return recusa(400, 'DATA_INVALIDA', 'Escolha hoje ou ontem.', 'data');
    return ok({ hoje, ontem, data, linhas: dias[data] ?? [], aBuscar: data === hoje ? aBuscar : [] });
  }
  const dados = JSON.parse(body as string);
  enviados.push([`${method} ${pathname.replace('/api/coleta', '')}`, dados]);
  if (recusar) return recusar();
  if (pathname.endsWith('/anular')) return ok({ lancamento: { ...lancamento('a', 6), nome: 'Tomate', unidade: 'Caixa', conteudo: null, motivoAnulacao: dados.motivo } });
  const novo = dados as NovoLancamento;
  const repetido = gravados.has(novo.id);
  if (!repetido) {
    const vinculo = 'produtoUnidadeId' in novo ? TODAS.produtos.flatMap((p) => p.unidades.map((u) => ({ nome: p.nome, unidade: u.nome, conteudo: u.conteudo, id: u.produtoUnidadeId }))).find((u) => u.id === novo.produtoUnidadeId) : undefined;
    const produto = 'nome' in novo ? { nome: novo.nome, unidade: TODAS.unidades.find((u) => u.id === novo.unidadeId)!.nome, conteudo: null } : { nome: vinculo!.nome, unidade: vinculo!.unidade, conteudo: vinculo!.conteudo };
    gravados.set(novo.id, { ...lancamento(novo.id, novo.quantidade, TODAS.fornecedores.find((f) => f.id === novo.fornecedorId)!.nome, { meu: true }), ...produto });
  }
  return ok({ lancamento: gravados.get(novo.id), repetido });
}

// O jsdom não tem. Sem ele, o envio que sobrou de um teste andaria junto com o do seguinte.
Object.defineProperty(navigator, 'locks', { value: locks });
beforeEach(() => {
  hoje = hojeEmSaoPaulo();
  ontem = somarDias(hoje, -1);
  papel = 'funcionario';
  dias = {
    [hoje]: [linha('couve', 'Couve', [lancamento('c', 8, 'Maria')], { unidade: 'Molho' }), linha('tomate', 'Tomate', [lancamento('a', 6, 'João', { meu: true }), lancamento('b', 4, 'Maria', { lancadoEm: '2026-12-29T12:05:00Z' })], { conteudo: '20 kg' })],
  };
  [aBuscar, opcoes, semRede, perderResposta, recusar, gravados] = [[], TODAS, false, false, null, new Map()];
  enviados.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, dados: RequestInit) => {
    if (semRede) throw new TypeError('Failed to fetch');
    const res = servidor(url, dados);
    if (perderResposta && dados.method === 'POST') throw new TypeError('Failed to fetch');
    return res;
  }));
});
// O aparelho está cheio: vale o envio direto.
const semEspaco = () =>
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
    throw new DOMException('cheio', 'QuotaExceededError');
  });
afterEach(async () => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  await Dexie.delete('fila');
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const TELAS = { coleta: ['/equipe/coleta/', Coleta], lancar: ['/equipe/coleta/lancar/', LancarColeta], anular: ['/equipe/coleta/anular/', AnularLancamento] } as const;
// Devolve como trocar de tela sem perder a memória, como no app.
function montar(tela: keyof typeof TELAS, busca = '') {
  const ir = (qual: keyof typeof TELAS, com: string) => {
    const [caminho, Tela] = TELAS[qual];
    window.history.replaceState(null, '', `${caminho}${com}`);
    return <Area><Tela key={`${qual}${com}`} /></Area>;
  };
  const { rerender } = render(ir(tela, busca), { wrapper: QueryProvider });
  return (outra: keyof typeof TELAS, com = '') => rerender(ir(outra, com));
}
async function abrir() {
  const ir = montar('coleta');
  await screen.findByRole('heading', { name: /^Coleta de / });
  return ir;
}
async function abrirLancar(busca = '?id=a') {
  const ir = montar('lancar', busca);
  await screen.findByRole('group', { name: 'De quem' });
  return ir;
}
const main = () => within(screen.getByRole('main'));
const itens = () => main().queryAllByRole('listitem').map((li) => li.textContent);
const caminho = (el: HTMLElement) => el.getAttribute('href')!.replace(/\/?(\?|$)/, '/$1');
const botao = (nome: string) => screen.getByRole('button', { name: nome });
const digitar = (rotulo: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value } });
const escolherNaBusca = (nome: string) => {
  const abrirBusca = screen.queryByRole('button', { name: 'Buscar outro fornecedor' });
  if (abrirBusca) fireEvent.click(abrirBusca);
  fireEvent.click(botao(nome));
};
const lancar = () => fireEvent.click(botao('Lançar'));
const voltarParaFrente = () => act(async () => void window.dispatchEvent(new Event('visibilitychange')));

test('Coleta: o que foi coletado e de quem, os só anulados no fim, e nada de pedido, falta ou data de entrega', async () => {
  dias[hoje].push(
    linha('x', 'Alface', [lancamento('x1', 5, 'João', { motivoAnulacao: 'Produto errado' })]),
    linha('j', 'jiló', [lancamento('j1', 0.1, 'Maria'), lancamento('j2', 0.2, 'Maria')], { tipo: 'escrito', unidade: 'Kg', coletado: 0.3 }),
    linha('u', 'Uva', [lancamento('u1', 16, null)]),
    linha('m', 'Milho', [lancamento('m1', 1), lancamento('m2', 2, 'Maria'), lancamento('m3', 3, 'Seu Zé'), lancamento('m4', 9, 'Ana', { motivoAnulacao: 'x' })]),
  );
  await abrir();
  expect(itens()).toEqual([
    'Couve, Molho8, de Maria', 'Tomate, Caixa (20 kg)10, de João e Maria', 'jiló, Kg0,3, de Maria', 'Uva, Caixa16, sem fornecedor', 'Milho, Caixa6, de João, Maria e Seu Zé', 'Alface, Caixa',
  ]);
  expect(within(screen.getByRole('region', { name: 'Anulados (1)' })).getByText('Alface, Caixa')).toBeInTheDocument();
  expect(screen.getByRole('main')).not.toHaveTextContent(/pedido|falta|sobra|entrega/i);
  expect(caminho(screen.getByRole('link', { name: /^Tomate/ }))).toBe(`/equipe/coleta/lancar/?id=a&data=${hoje}`);
  expect(caminho(screen.getByRole('link', { name: 'Lançar coleta' }))).toBe('/equipe/coleta/lancar/');
});

const A_BUSCAR: ABuscar[] = [
  { fornecedor: 'João', nome: 'Couve', unidade: 'Molho', conteudo: null, falta: 5 }, { fornecedor: 'João', nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', falta: 10 },
  { fornecedor: 'Maria', nome: 'jiló', unidade: 'Kg', conteudo: null, falta: 2.5 },
];
test('A buscar: um cartão por fornecedor, depois da lista e dos anulados, só para ver e só hoje; sem nada, não aparece', async () => {
  aBuscar = A_BUSCAR;
  dias[hoje].push(linha('x', 'Alface', [lancamento('x1', 5, 'João', { motivoAnulacao: 'Produto errado' })]));
  await abrir();
  const regiao = screen.getByRole('region', { name: 'A buscar' });
  expect(within(regiao).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['João', 'Maria']);
  expect(regiao).toHaveTextContent('A buscarJoão5 Molho de Couve10 Caixa de TomateMaria2,5 Kg de jiló');
  expect(within(regiao).queryAllByRole('link').concat(within(regiao).queryAllByRole('button'))).toEqual([]);
  expect(main().getAllByRole('region').map((r) => r.querySelector('h2')!.textContent).slice(1)).toEqual(['Anulados (1)', 'A buscar']);
  fireEvent.change(screen.getByLabelText('Dia da coleta'), { target: { value: ontem } });
  await screen.findByText('Nada lançado neste dia.');
  expect(screen.queryByRole('region', { name: 'A buscar' })).toBeNull();
  cleanup();
  aBuscar = [];
  await abrir();
  expect(screen.queryByRole('region', { name: 'A buscar' })).toBeNull();
});

test('A buscar sem internet: a da última lista vista; a cópia de antes de existir encomenda abre sem ela', async () => {
  aBuscar = A_BUSCAR;
  await abrir();
  await waitFor(() => expect(localStorage.getItem('coleta')).toContain('aBuscar'));
  cleanup();
  semRede = true;
  await abrir();
  expect(screen.getByRole('region', { name: 'A buscar' })).toHaveTextContent('10 Caixa de Tomate');
  cleanup();
  const guardada = JSON.parse(localStorage.getItem('coleta')!);
  delete guardada.valor.aBuscar;
  localStorage.setItem('coleta', JSON.stringify(guardada));
  await abrir();
  expect(itens()[0]).toBe('Couve, Molho8, de Maria');
  expect(screen.queryByRole('region', { name: 'A buscar' })).toBeNull();
  cleanup();
  localStorage.setItem('coleta', JSON.stringify({ ...guardada, valor: { ...guardada.valor, aBuscar: [{ nome: 'Uva' }] } }));
  montar('coleta');
  await waitFor(() => expect(screen.getByRole('main')).toHaveTextContent('Sem conexão com o sistema. Confira sua internet.'));
});

test('Coleta: quando as linhas mudam de lugar, o toque é ignorado por um instante; quantidade, teclado, primeira lista e outro dia não contam', async () => {
  dias[ontem] = [linha('uva', 'Uva', [lancamento('u', 2)])];
  // `true` se o toque abriria a linha. O jsdom não troca de página: quem impede é sempre este ouvinte, o último.
  let abriu = false;
  const ouvir = (event: Event) => {
    abriu = !event.defaultPrevented;
    event.preventDefault();
  };
  window.addEventListener('click', ouvir);
  const nome = (produto: string) => main().getByRole('link', { name: new RegExp(`^${produto}`) });
  const soltar = (produto: string, detail = 1) => {
    router.push.mockClear();
    abriu = false;
    fireEvent.click(nome(produto), { detail });
    return abriu || router.push.mock.calls.length > 0;
  };
  const tocar = (produto: string) => (fireEvent.pointerDown(nome(produto)), soltar(produto));
  const passar = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
  const buscarDeNovo = async (linhas: LinhaDaColeta[], pronto: () => void) => {
    dias[hoje] = linhas;
    await act(async () => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(pronto);
  };
  try {
    await abrir();
    expect(tocar('Tomate')).toBe(true);
    const [couve, tomate] = dias[hoje];

    // Só a quantidade.
    const mais = linha('tomate', 'Tomate', [...tomate.lancamentos, lancamento('n', 5)], { conteudo: '20 kg' });
    await buscarDeNovo([couve, mais], () => expect(nome('Tomate')).toHaveTextContent('15'));
    expect(tocar('Tomate')).toBe(true);

    // Entra uma no meio. O teclado continua, com o foco onde estava.
    nome('Tomate').focus();
    const focada = nome('Tomate');
    const jilo = linha('jilo', 'Jiló', [lancamento('j', 1)]);
    await buscarDeNovo([couve, jilo, mais], () => expect(nome('Jiló')).toBeInTheDocument());
    expect(tocar('Jiló')).toBe(false);
    expect(soltar('Tomate', 0)).toBe(true);
    expect(nome('Tomate')).toBe(focada);
    expect(focada).toHaveFocus();
    await passar(600);
    expect(tocar('Tomate')).toBe(true);

    // O toque que começou antes da mudança não vale, mesmo solto bem depois dela.
    fireEvent.pointerDown(nome('Tomate'));
    await buscarDeNovo([couve, mais], () => expect(main().queryByRole('link', { name: /^Jiló/ })).toBeNull());
    await passar(600);
    expect(soltar('Tomate')).toBe(false);
    expect(tocar('Tomate')).toBe(true);

    // Troca de ordem, anulada e saída, em seguida: meio segundo depois da última, volta a abrir.
    await buscarDeNovo([jilo, couve, mais], () => expect(main().getAllByRole('link')[0]).toBe(nome('Jiló')));
    expect(tocar('Couve')).toBe(false);
    const anulada = linha('jilo', 'Jiló', [lancamento('j', 1, 'João', { motivoAnulacao: 'x' })]);
    await buscarDeNovo([anulada, couve, mais], () => expect(main().getByRole('heading', { name: 'Anulados (1)' })).toBeInTheDocument());
    expect(tocar('Jiló')).toBe(false);
    await buscarDeNovo([couve, mais], () => expect(main().queryByRole('link', { name: /^Jiló/ })).toBeNull());
    expect(tocar('Tomate')).toBe(false);
    await passar(600);
    expect(tocar('Tomate')).toBe(true);

    // Outro dia é uma lista nova.
    fireEvent.change(screen.getByLabelText('Dia da coleta'), { target: { value: ontem } });
    await waitFor(() => expect(nome('Uva')).toBeInTheDocument());
    expect(tocar('Uva')).toBe(true);
  } finally {
    window.removeEventListener('click', ouvir);
  }
});

test('Coleta: outro fornecedor que quebra o texto da linha de cima move a de baixo, e o toque logo depois é ignorado', async () => {
  const [pagina, dedo] = [simularLugares(), comODedo(fireEvent)];
  const alvo = () => main().getByRole('link', { name: /^Couve/ });
  try {
    const [couve] = dias[hoje];
    const comprido = 'Sítio Boa Esperança';
    const mudar = async (lancamentos: ReturnType<typeof lancamento>[], texto: string) => {
      dias[hoje] = [linha('jilo', 'Jiló', lancamentos), couve];
      await act(async () => void window.dispatchEvent(new Event('visibilitychange')));
      await waitFor(() => expect(main().getByRole('link', { name: /^Jiló/ })).toHaveTextContent(texto));
    };
    dias[hoje] = [linha('jilo', 'Jiló', [lancamento('a', 1, comprido)]), couve];
    await abrir();
    expect(dedo.tocar(alvo())).toBe(true);
    await mudar([lancamento('a', 1, comprido), lancamento('b', 2, comprido)], '3, de');
    expect(dedo.tocar(alvo())).toBe(true);
    await mudar([lancamento('a', 1, comprido), lancamento('b', 2, 'Maria da Conceição')], 'Maria');
    expect(dedo.tocar(alvo())).toBe(false);
  } finally {
    pagina.desfazer();
    dedo.desfazer();
  }
});

test('Coleta: a marcação antiga de item avulso não abre Lançar, e só quem pode anula', async () => {
  dias[hoje] = [linha('g', 'gilo', [lancamento('g1', 4, null)], { tipo: 'escrito', unidadeId: null })];
  await abrir();
  expect(itens()[0]).toContain('gilo, Caixa4 sem fornecedor, 08:40, Outra pessoa');
  expect(main().queryByRole('link', { name: /gilo|Anular/ })).toBeNull();
  cleanup();
  papel = 'admin';
  dias[hoje] = [linha('g', 'gilo', [lancamento('g1', 4, null, { lancadoPor: 'Ana' })], { tipo: 'escrito', unidadeId: null })];
  await abrir();
  expect(caminho(main().getByRole('link', { name: 'Anular 4 sem fornecedor, 08:40, Ana' }))).toBe(`/equipe/coleta/anular/?lancamento=g1&data=${hoje}`);
});

test('dia: o funcionário tem hoje e ontem, e o admin, qualquer um até hoje; o que ficou para trás volta para hoje', async () => {
  await abrir();
  const campo = () => screen.getByLabelText('Dia da coleta');
  expect(within(campo()).getAllByRole('option').map((o) => o.textContent)).toEqual([expect.stringMatching(/^Hoje, /), expect.stringMatching(/^Ontem, /)]);
  fireEvent.change(campo(), { target: { value: ontem } });
  await screen.findByRole('heading', { name: new RegExp(`${diaEMes(ontem)}$`) });
  expect(screen.getByText('Nada lançado neste dia.')).toBeInTheDocument();
  [hoje, ontem] = [somarDias(hoje, 2), somarDias(hoje, 1)];
  await voltarParaFrente();
  await screen.findByRole('heading', { name: new RegExp(`${diaEMes(hoje)}$`) });
  expect(campo()).toHaveValue('');
  cleanup();
  papel = 'admin';
  await abrir();
  expect(campo()).toHaveValue(hoje);
  expect(campo()).toHaveAttribute('max', hoje);
  fireEvent.change(campo(), { target: { value: somarDias(hoje, -9) } });
  await screen.findByRole('heading', { name: new RegExp(`${diaEMes(somarDias(hoje, -9))}$`) });
  fireEvent.click(botao('Voltar para hoje'));
  await waitFor(() => expect(campo()).toHaveFocus());
});

test('sem internet ao reabrir: a última lista vista, com a hora, e as linhas abrem Lançar; anular, só com a rede de volta', async () => {
  dias[hoje].push(linha('g', 'gilo', [lancamento('g1', 4, null, { meu: true })], { tipo: 'escrito', unidadeId: null }));
  await abrir();
  await waitFor(() => expect(localStorage.getItem('coleta')).toContain('Tomate'));
  cleanup();
  semRede = true;
  await abrir();
  expect(screen.getByText(/^Sem internet\. Lista vista em \d\d\/\d\d, \d\d:\d\d\. Pode ter mudado\.$/)).toBeInTheDocument();
  expect(screen.getByRole('main')).not.toHaveTextContent('é preciso internet');
  expect(itens().slice(0, 2)).toEqual(['Couve, Molho8, de Maria', 'Tomate, Caixa (20 kg)10, de João e Maria']);
  expect(caminho(main().getByRole('link', { name: /^Tomate/ }))).toBe(`/equipe/coleta/lancar/?id=a&data=${hoje}`);
  expect(main().queryByRole('link', { name: /^Anular/ })).toBeNull();
  semRede = false;
  fireEvent.click(main().getByRole('button', { name: 'Tentar de novo' }));
  expect(await main().findByRole('link', { name: /^Anular 4/ })).toBeInTheDocument();
  expect(screen.getByRole('main')).not.toHaveTextContent('Sem internet');
});

test('sem internet: a guardada de ontem só aparece com ontem escolhido; a de antes, a de outra pessoa e a estragada, nunca', async () => {
  const guardar = (dados: object, usuarioId = 'eu') =>
    localStorage.setItem('coleta', JSON.stringify({ usuarioId, em: Date.now(), valor: { hoje, ontem, data: ontem, linhas: [linha('uva', 'Uva', [lancamento('u', 3)])], ...dados } }));
  semRede = true;
  const abrirCom = async (estragar: () => void) => {
    cleanup();
    localStorage.setItem('quem-entrou', JSON.stringify({ usuario: { id: 'eu', nome: 'Rui', papel }, em: Date.now() }));
    estragar();
    montar('coleta');
    await waitFor(() => expect(screen.getByRole('main')).toHaveTextContent('Sem conexão com o sistema. Confira sua internet.'));
    expect(screen.getByRole('main')).not.toHaveTextContent('Uva');
  };
  for (const estragar of [() => guardar({}), () => guardar({ data: hoje }, 'p2'), () => guardar({ data: hoje, linhas: [{ nome: 'Uva' }] }), () => localStorage.setItem('coleta', '{estragado')]) await abrirCom(estragar);
});

test('Lançar pela linha: tudo começa vazio, os lançados do dia aparecem, e só o próprio pode ser anulado', async () => {
  await abrirLancar();
  expect(screen.getByRole('heading', { level: 2, name: 'Tomate, Caixa (20 kg)' })).toBeInTheDocument();
  expect(screen.getByLabelText('Quantidade de Tomate, Caixa (20 kg)')).toHaveValue('');
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.getByText('Não achou? Peça ao dono para cadastrar.')).toBeInTheDocument();
  const lancados = within(screen.getByRole('region', { name: 'Já lançados' }));
  expect(lancados.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['6 de João, 08:40, vocêCorrigirAnular', '4 de Maria, 09:05, Outra pessoa']);
  expect(lancados.getAllByRole('link').map(caminho)).toEqual(['corrigir', 'anular'].map((acao) => `/equipe/coleta/${acao}/?lancamento=a&data=${hoje}`));

  lancar();
  expect(screen.getByText('Diga quanto.')).toBeInTheDocument();
  expect(screen.getByText('Escolha o fornecedor.')).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Quanto' })).toHaveAccessibleDescription('Diga quanto.');
  expect(screen.getByLabelText(/^Quantidade de/)).toHaveFocus();
  digitar(/^Quantidade de/, '2,5');
  lancar();
  expect(enviados).toEqual([]);
  digitar(/^Quantidade de/, '6');
  lancar();
  expect(screen.getByRole('group', { name: 'De quem' })).toHaveFocus();
  escolherNaBusca('João');
  await waitFor(() => expect(screen.getByRole('radio', { name: 'João' })).toHaveFocus());
  expect(screen.getByText('Hoje já tem 6 de João neste produto. Se for mais uma viagem, pode lançar.')).toBeInTheDocument();
  lancar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/coleta/'));
  await waitFor(() => expect(enviados).toHaveLength(1));
  expect(enviados).toEqual([['POST /lancamentos', { id: expect.stringMatching(/^[\da-f-]{36}$/), pessoaId: 'eu', fornecedorId: 'joao', quantidade: 6, haSegundos: 0, produtoUnidadeId: 'tomate' }]]);
});

test('os fornecedores usados no dia viram botões, do mais novo para o mais antigo, e nenhum vem escolhido', async () => {
  const guardar = (dia: string, usuarioId = 'eu') => localStorage.setItem('fornecedores-do-dia', JSON.stringify({ usuarioId, em: Date.now(), valor: { dia, ids: ['maria', 'saiu', 'joao'] } }));
  guardar(hoje);
  await abrirLancar();
  expect(screen.getAllByRole('radio').map((r) => [r.closest('label')!.textContent, (r as HTMLInputElement).checked])).toEqual([['Maria', false], ['João', false]]);
  fireEvent.click(botao('Buscar outro fornecedor'));
  await waitFor(() => expect(screen.getByLabelText('Buscar fornecedor')).toHaveFocus());
  digitar('Buscar fornecedor', 'xis');
  expect(screen.getByText('Nenhum fornecedor encontrado para “xis”.')).toBeInTheDocument();
  digitar('Buscar fornecedor', 'ze');
  fireEvent.click(botao('Seu Zé'));
  expect(screen.getByRole('radio', { name: 'Seu Zé' })).toBeChecked();
  digitar(/^Quantidade de/, '1');
  lancar();
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  expect(JSON.parse(localStorage.getItem('fornecedores-do-dia')!).valor).toEqual({ dia: hoje, ids: ['ze', 'maria', 'saiu', 'joao'] });
  for (const deOutro of [() => guardar(ontem), () => guardar(hoje, 'outra')]) {
    cleanup();
    deOutro();
    await abrirLancar();
    expect(screen.queryByRole('radio')).toBeNull();
  }
});

test('sem fornecedor cadastrado: o funcionário é avisado, e o admin tem o caminho do cadastro', async () => {
  opcoes = { ...TODAS, fornecedores: [] };
  await abrirLancar();
  expect(screen.getByText('Nenhum fornecedor cadastrado. Peça ao dono para cadastrar.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Cadastrar fornecedor' })).toBeNull();
  cleanup();
  papel = 'admin';
  dias[hoje][1].lancamentos = [lancamento('a', 6, 'João', { lancadoPor: 'Ana' })];
  await abrirLancar();
  expect(caminho(screen.getByRole('link', { name: 'Cadastrar fornecedor' }))).toBe('/equipe/mais/fornecedores/novo/');
  expect(screen.getByRole('main')).not.toHaveTextContent('Peça ao dono');
  // Abre com a lista do aparelho, e a resposta troca o que mudou.
  await waitFor(() => expect(within(screen.getByRole('region', { name: 'Já lançados' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['6 de João, 08:40, AnaCorrigirAnular']));
});

test('sem produto escolhido: a busca no catálogo e, sem resultado, o nome escrito à mão, com a unidade', async () => {
  montar('lancar');
  await screen.findByLabelText('Buscar produto');
  expect(itens()).toEqual(['Couve, Molho', 'Tomate, Caixa (20 kg)', 'Tomate, Kg']);
  digitar('Buscar produto', 'tomate kg');
  fireEvent.click(botao('Tomate, Kg'));
  await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Tomate, Kg' })).toHaveFocus());
  expect(screen.queryByRole('region', { name: 'Já lançados' })).toBeNull();
  fireEvent.click(botao('Trocar produto'));
  digitar('Buscar produto', ' Jiló ');
  expect(screen.getByText('Nenhum produto encontrado para “Jiló”.')).toBeInTheDocument();
  fireEvent.click(botao('Escrever o nome'));
  await waitFor(() => expect(screen.getByLabelText('Nome do produto')).toHaveFocus());
  expect(screen.getByLabelText('Nome do produto')).toHaveValue('Jiló');
  lancar();
  expect(screen.getByLabelText('Unidade')).toHaveFocus();
  digitar('Nome do produto', '--');
  lancar();
  expect(screen.getByText('Escreva o nome do produto.')).toBeInTheDocument();
  digitar('Nome do produto', ' Jiló   roxo');
  fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'kg' } });
  digitar(/^Quantidade de/, '0,5');
  escolherNaBusca('Maria');
  lancar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/coleta/'));
  await waitFor(() => expect(enviados).toHaveLength(1));
  expect(enviados[0][1]).toMatchObject({ nome: 'Jiló roxo', unidadeId: 'kg', quantidade: 0.5, fornecedorId: 'maria' });
  expect(enviados[0][1]).not.toHaveProperty('produtoUnidadeId');
});

test('o escrito à mão já lançado é achado pelo nome e pela unidade, sem ligar para acento', async () => {
  dias[hoje] = [linha('j', 'Jiló', [lancamento('j1', 3, 'João')], { tipo: 'escrito' })];
  montar('lancar');
  digitar(await screen.findByLabelText('Buscar produto').then(() => 'Buscar produto'), 'jilo');
  fireEvent.click(botao('Escrever o nome'));
  expect(screen.queryByRole('region', { name: 'Já lançados' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'caixa' } });
  expect(screen.getByRole('region', { name: 'Já lançados' })).toHaveTextContent('3 de João');
});

test('aparelho cheio, resposta perdida: reenvia com o mesmo id e a hora do primeiro toque; se mudou algo no meio, diz o que ficou gravado', async () => {
  semEspaco();
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    await abrirLancar();
    digitar(/^Quantidade de/, '6');
    escolherNaBusca('João');
    perderResposta = true;
    lancar();
    expect(await main().findByRole('alert')).toHaveTextContent('Este aparelho não conseguiu guardar o lançamento, e não há internet. Não feche esta tela e tente de novo.');
    expect(screen.getByLabelText(/^Quantidade de/)).toHaveValue('6');
    expect(document.body).not.toHaveTextContent('Lançado:');
    vi.setSystemTime(Date.now() + 90_000);
    perderResposta = false;
    digitar(/^Quantidade de/, '7');
    lancar();
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    const [[, primeiro], [, segundo]] = enviados;
    expect(segundo).toEqual({ ...primeiro, quantidade: 7, haSegundos: 90 });
    expect(await screen.findByText('O primeiro envio já tinha chegado, e o que você mudou depois não foi gravado. Ficou: 6 Caixa de Tomate, de João. Se estiver errado, toque em Corrigir.')).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

test('aparelho cheio, recusas: o fornecedor que sumiu, o id de outra pessoa e a conta trocada', async () => {
  semEspaco();
  await abrirLancar();
  digitar(/^Quantidade de/, '6');
  escolherNaBusca('João');
  recusar = () => recusa(404, 'FORNECEDOR_NAO_ENCONTRADO', 'Fornecedor não encontrado. Escolha outro na lista.', 'fornecedorId');
  lancar();
  await waitFor(() => expect(screen.getByRole('group', { name: 'De quem' })).toHaveAccessibleDescription('Fornecedor não encontrado. Escolha outro na lista.'));
  recusar = () => recusa(409, 'ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  lancar();
  await waitFor(() => expect(main().getByRole('alert')).toHaveTextContent('Não foi possível enviar. Tente de novo.'));
  recusar = () => recusa(409, 'OUTRA_PESSOA', 'A conta mudou neste aparelho. Entre de novo com a sua.');
  const sessoes = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/sessao')).length;
  const antes = sessoes();
  lancar();
  await waitFor(() => expect(main().getByRole('alert')).toHaveTextContent('A conta mudou neste aparelho. Entre de novo com a sua.'));
  await waitFor(() => expect(sessoes()).toBeGreaterThan(antes));
  const ids = enviados.map(([, { id }]) => id);
  expect([ids[0] === ids[1], ids[1] === ids[2]]).toEqual([true, false]);
  expect(router.replace).not.toHaveBeenCalled();
});

test('vendo ontem: os lançados são os de ontem, avisa que o novo entra em hoje, e Coleta volta para hoje', async () => {
  dias[ontem] = [linha('tomate', 'Tomate', [lancamento('o', 2, 'João', { meu: true })])];
  const ir = await abrir();
  fireEvent.change(screen.getByLabelText('Dia da coleta'), { target: { value: ontem } });
  await waitFor(() => expect(itens()).toEqual(['Tomate, Caixa2, de João']));
  ir('lancar', '?id=o');
  await screen.findByRole('group', { name: 'De quem' });
  expect(screen.getByText(new RegExp(`^O que você lançar agora entra em hoje, .+${diaEMes(hoje)}\\.$`))).toBeInTheDocument();
  expect(screen.getByRole('region', { name: new RegExp(`^Já lançados em .+${diaEMes(ontem)}$`) })).toHaveTextContent('2 de João');
  digitar(/^Quantidade de/, '1');
  escolherNaBusca('João');
  // O aviso de repetido é o de hoje.
  expect(screen.getByText('Hoje já tem 6 de João neste produto. Se for mais uma viagem, pode lançar.')).toBeInTheDocument();
  lancar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/coleta/'));
  ir('coleta');
  await screen.findByRole('heading', { name: new RegExp(`^Coleta de .+${diaEMes(hoje)}$`) });
  expect(screen.getByText('Lançado: 1 Caixa de Tomate, de João.')).toBeInTheDocument();
});

test('Anular: motivo em um toque ou escrito, e volta para o produto', async () => {
  montar('anular', `?lancamento=a&data=${hoje}`);
  await screen.findByRole('group', { name: 'Motivo' });
  expect(screen.getByRole('main')).toHaveTextContent('Tomate, Caixa (20 kg)6 de João, 08:40, você');
  fireEvent.click(botao('Anular lançamento'));
  expect(screen.getByRole('group', { name: 'Motivo' })).toHaveAccessibleDescription('Escolha o motivo.');
  expect(enviados).toEqual([]);
  fireEvent.click(screen.getByRole('radio', { name: 'Outro motivo' }));
  recusar = () => recusa(400, 'CAMPO_OBRIGATORIO', 'Preencha este campo.', 'motivo');
  fireEvent.click(botao('Anular lançamento'));
  await waitFor(() => expect(screen.getByLabelText('Escreva o motivo')).toHaveFocus());
  recusar = null;
  fireEvent.click(screen.getByRole('radio', { name: 'Fornecedor errado' }));
  fireEvent.click(botao('Anular lançamento'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/equipe/coleta/lancar/?id=a&data=${hoje}`));
  expect(enviados.at(-1)).toEqual(['POST /lancamentos/a/anular', { motivo: 'Fornecedor errado', pessoaId: 'eu' }]);
  fireEvent.click(screen.getByRole('link', { name: 'Voltar' }));
  expect(router.push).toHaveBeenCalledWith(`/equipe/coleta/lancar/?id=a&data=${hoje}`);
});

test('a meia-noite passa com a lista de hoje aberta: Anular e Lançar continuam no dia em que o lançamento foi visto', async () => {
  dias[hoje].push(linha('g', 'gilo', [lancamento('g1', 4, null, { meu: true })], { tipo: 'escrito', unidadeId: null }));
  const ir = await abrir();
  const daAntiga = main().getByRole('link', { name: /^Anular 4/ }).getAttribute('href')!;
  const daLinha = main().getByRole('link', { name: /^Tomate/ }).getAttribute('href')!;
  const antes = hoje;
  [hoje, ontem] = [somarDias(hoje, 1), hoje];
  // Coleta > Anular, na marcação antiga.
  ir('anular', daAntiga.slice(daAntiga.indexOf('?')));
  expect(await screen.findByRole('group', { name: 'Motivo' })).toBeInTheDocument();
  // Coleta > Lançar > "Já lançados" > Anular.
  ir('lancar', daLinha.slice(daLinha.indexOf('?')));
  const lancados = await screen.findByRole('region', { name: new RegExp(`^Já lançados em .+${diaEMes(antes)}$`) });
  expect(screen.getByText(new RegExp(`^O que você lançar agora entra em hoje, .+${diaEMes(hoje)}\\.$`))).toBeInTheDocument();
  const anular = within(lancados).getByRole('link', { name: /^Anular 6/ }).getAttribute('href')!;
  ir('anular', anular.slice(anular.indexOf('?')));
  fireEvent.click(await screen.findByRole('radio', { name: 'Quantidade errada' }));
  fireEvent.click(botao('Anular lançamento'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/equipe/coleta/lancar/?id=a&data=${antes}`));
  expect(enviados).toEqual([['POST /lancamentos/a/anular', { motivo: 'Quantidade errada', pessoaId: 'eu' }]]);
});

test('Lançar: o botão fica fora do conteúdo que rola, junto do menu, envia com Enter e leva até o erro geral', async () => {
  const rolar = vi.fn();
  Element.prototype.scrollIntoView = rolar;
  semEspaco();
  try {
    await abrirLancar();
    expect(screen.getByRole('main')).not.toContainElement(botao('Lançar'));
    digitar(/^Quantidade de/, '6');
    escolherNaBusca('João');
    recusar = () => recusa(500, 'ERRO', 'Não deu certo.');
    const form = screen.getByLabelText<HTMLInputElement>(/^Quantidade de/).form!;
    expect((botao('Lançar') as HTMLButtonElement).form).toBe(form);
    fireEvent.submit(form);
    const alerta = await main().findByRole('alert');
    expect(alerta).toHaveTextContent('Não deu certo.');
    await waitFor(() => expect(rolar.mock.contexts).toContain(alerta));
  } finally {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  }
});

test('Anular: o que não existe, o já anulado e o de outra pessoa não abrem o formulário', async () => {
  dias[hoje][1].lancamentos[0].motivoAnulacao = 'x';
  for (const [busca, texto] of [['', 'Lançamento não encontrado.'], ['?lancamento=zzz', 'Lançamento não encontrado.'], ['?lancamento=a', 'Este lançamento já foi anulado.'], ['?lancamento=b', 'Só quem lançou ou o dono pode anular.']]) {
    montar('anular', busca);
    expect(await screen.findByText(texto)).toBeInTheDocument();
    expect(caminho(screen.getByRole('link', { name: 'Ver coleta' }))).toBe('/equipe/coleta/');
    expect(screen.queryByRole('radio')).toBeNull();
    cleanup();
  }
});

const PRECO = 'Preço de 1 Caixa, em R$ (opcional)';
const escolherJoao = () => fireEvent.click(screen.queryByRole('radio', { name: 'João' }) ?? (fireEvent.click(screen.queryByRole('button', { name: 'Buscar outro fornecedor' }) ?? document.body), botao('João')));

test('preço de compra: só o admin tem o caminho e o campo; o funcionário não vê nada no lugar', async () => {
  const ir = await abrir();
  expect(main().queryByRole('link', { name: 'Preços da compra' })).toBeNull();
  ir('lancar', '?id=a');
  await screen.findByRole('group', { name: 'De quem' });
  expect(main().queryByLabelText(/^Preço/)).toBeNull();
  expect(screen.getByRole('main').textContent).not.toMatch(/preço|R\$/i);
  cleanup();
  papel = 'admin';
  const irAdmin = await abrir();
  expect(caminho(main().getByRole('link', { name: 'Preços da compra' }))).toBe('/equipe/coleta/precos/');
  irAdmin('lancar', '?id=a');
  expect(await screen.findByLabelText(PRECO)).toHaveAccessibleDescription('Sem preço, você pode pôr depois.');
});

test('Lançar com preço: o total acompanha, o erro só ao sair, trocar de produto limpa, e nada do que se lê fala o valor', async () => {
  papel = 'admin';
  semEspaco();
  const ir = await abrirLancar();
  const preco = () => screen.getByLabelText<HTMLInputElement>(PRECO);
  digitar(PRECO, '37,7');
  expect(preco()).toHaveAccessibleDescription('Diga quanto para ver o total.');
  digitar(/^Quantidade de/, '10');
  expect(preco()).toHaveAccessibleDescription(/^Total R\$\s377,00$/);
  fireEvent.blur(preco());
  expect(preco()).toHaveValue('37,70');
  digitar(PRECO, '3x');
  expect(preco()).toBeValid();
  fireEvent.blur(preco());
  expect(preco()).toBeInvalid();
  escolherJoao();
  fireEvent.click(botao('Lançar'));
  expect(preco()).toHaveFocus();
  expect(enviados).toEqual([]);

  digitar(PRECO, '37,77');
  fireEvent.click(botao('Trocar produto'));
  escolherNaBusca('Couve, Molho');
  expect(screen.getByLabelText('Preço de 1 Molho, em R$ (opcional)')).toHaveValue('');
  fireEvent.click(botao('Trocar produto'));
  escolherNaBusca('Tomate, Caixa (20 kg)');
  digitar(/^Quantidade de/, '10');
  digitar(PRECO, '37,77');
  fireEvent.click(botao('Lançar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  expect(enviados).toEqual([['POST /lancamentos', expect.objectContaining({ quantidade: 10, precoCentavos: 3777 })]]);
  ir('coleta');
  expect(await screen.findByText(/^Lançado: 10 Caixa de Tomate, de João\.$/)).toBeInTheDocument();
  expect(document.body.textContent).not.toContain('37,77');
  expect(JSON.stringify({ ...localStorage })).not.toMatch(/3777|37,77|preco/i);
});

test('Lançar escrito à mão: trocar a unidade limpa o preço; sem preço, o corpo não o cita', async () => {
  papel = 'admin';
  semEspaco();
  montar('lancar');
  fireEvent.change(await screen.findByLabelText('Buscar produto'), { target: { value: 'Jiló' } });
  fireEvent.click(botao('Escrever o nome'));
  digitar('Unidade', 'caixa');
  digitar(PRECO, '5');
  digitar('Unidade', 'kg');
  expect(screen.getByLabelText('Preço de 1 Kg, em R$ (opcional)')).toHaveValue('');
  digitar(/^Quantidade de/, '2');
  escolherJoao();
  fireEvent.click(botao('Lançar'));
  await waitFor(() => expect(enviados).toHaveLength(1));
  expect(enviados[0][1]).not.toHaveProperty('precoCentavos');
});

test('aparelho cheio e resposta perdida: se só o preço mudou no meio, manda conferir, também ao voltar ao primeiro preço', async () => {
  papel = 'admin';
  semEspaco();
  await abrirLancar();
  digitar(/^Quantidade de/, '10');
  digitar(PRECO, '40');
  escolherJoao();
  perderResposta = true;
  fireEvent.click(botao('Lançar'));
  await waitFor(() => expect(enviados).toHaveLength(1));
  await screen.findByText(/não conseguiu guardar o lançamento/);
  digitar(PRECO, '45');
  fireEvent.click(botao('Lançar'));
  await waitFor(() => expect(enviados).toHaveLength(2));
  await waitFor(() => expect(botao('Lançar')).toBeEnabled());
  // Qual dos dois ficou, a resposta não diz.
  perderResposta = false;
  digitar(PRECO, '40');
  fireEvent.click(botao('Lançar'));
  expect(await screen.findByText('O lançamento já tinha chegado: 10 Caixa de Tomate, de João. Confira o preço em Preços da compra.')).toBeInTheDocument();
});
