// @vitest-environment jsdom
// A lista de coleta dentro da moldura, com uma API falsa que soma, marca e recusa como o servidor.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { hojeEmSaoPaulo } from '@/lib/datas';
import type { Coleta as Lista, LinhaDaColeta } from '@/types/api';
import Coleta from './Coleta';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => window.location.pathname }));

const somar = (dia: string, dias: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
// Lido em cada teste: a lista guardada é comparada com o relógio do aparelho.
let hoje: string;
let amanha: string;
const diaEMes = (dia: string) => `${dia.slice(8)}/${dia.slice(5, 7)}`;

type Produto = Omit<LinhaDaColeta, 'falta'>;
const linha = (id: string, nome: string, total: number, coletado = 0, dados: Partial<Produto> = {}): Produto => ({
  tipo: 'produto', id, nome, unidade: 'Caixa', conteudo: null, cliente: null, observacao: null, total, coletado, ...dados,
});
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);

let papel: 'admin' | 'funcionario';
let banco: Produto[];
let aguardando: Lista['aguardando'];
let atrasadas: number;
let semRede: boolean;
let antesDeMarcar: (() => void) | null;
let perderResposta: boolean;
// Cada chamada de marcar ou de buscar pode esperar aqui.
let segurar: { marcar?: Promise<void>; buscar?: Promise<void> };
const enviados: [string, unknown][] = [];

function servidor(url: string, { method, body }: RequestInit) {
  const { pathname, searchParams } = new URL(url, 'http://localhost');
  if (pathname === '/api/sessao') return ok({ usuario: { id: 'p1', nome: 'Rui', papel } });
  if (method === 'GET' && pathname === '/api/coleta') {
    const data = searchParams.get('data') ?? hoje;
    if (papel === 'funcionario' && ![hoje, amanha].includes(data)) return recusa(400, 'DATA_INVALIDA', 'Escolha hoje ou amanhã.', 'data');
    const linhas = data === hoje ? banco.filter((l) => l.total > 0 || l.coletado > 0).map((l) => ({ ...l, falta: l.total - l.coletado })) : [];
    return ok({ hoje, amanha, data, linhas, aguardando: data === hoje ? aguardando : [], atrasadas: data === hoje ? atrasadas : 0 });
  }
  const [, tipo, id] = /^\/api\/coleta\/(produtos|itens)\/(.+)$/.exec(pathname)!;
  const dados = JSON.parse(body as string);
  enviados.push([`${tipo}/${id}`, dados]);
  antesDeMarcar?.();
  const alvo = banco.find((l) => l.id === id);
  if (!alvo) return recusa(404, 'ITEM_NAO_ENCONTRADO', 'Este item não está mais na coleta.');
  if (![dados.visto, dados.coletado].includes(alvo.coletado)) return recusa(409, 'COLETA_MUDOU', 'Outra pessoa mudou este item. Veja como ficou.');
  banco = banco.map((l) => (l === alvo ? { ...l, coletado: dados.coletado } : l));
  return ok({ coletado: dados.coletado });
}

beforeEach(() => {
  hoje = hojeEmSaoPaulo();
  amanha = somar(hoje, 1);
  papel = 'funcionario';
  banco = [linha('couve', 'Couve', 12, 0, { unidade: 'Molho' }), linha('tomate', 'Tomate', 10, 0, { conteudo: '20 kg' })];
  [aguardando, atrasadas, semRede, antesDeMarcar, perderResposta, segurar] = [[], 0, false, null, false, {}];
  enviados.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, opcoes: RequestInit) => {
    if (semRede) throw new TypeError('Failed to fetch');
    if (opcoes.method === 'PUT') await segurar.marcar;
    else if (url.includes('/coleta')) await segurar.buscar;
    const res = servidor(url, opcoes);
    if (perderResposta && opcoes.method === 'PUT') throw new TypeError('Failed to fetch');
    return res;
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function abrir() {
  window.history.replaceState(null, '', '/equipe/coleta/');
  const tela = render(<Area><Coleta /></Area>, { wrapper: QueryProvider });
  await screen.findByRole('heading', { name: /^Coleta de / });
  return tela;
}
const caixa = (nome: RegExp) => screen.getByRole('checkbox', { name: nome });
const textos = () => screen.getAllByRole('checkbox').map((c) => `${(c as HTMLInputElement).checked ? 'x' : '_'} ${c.closest('label')!.textContent!.replace(/\s+/g, ' ').trim()}`);
const contagem = () => screen.getByText(/^Coletados: /).textContent;
const pronta = (nome: RegExp) => waitFor(() => expect(caixa(nome)).not.toHaveAttribute('aria-busy'));
const voltarParaFrente = () => act(async () => void window.dispatchEvent(new Event('visibilitychange')));
const main = () => screen.getByRole('main');
function porta() {
  let abrirPorta = () => {};
  const espera = new Promise<void>((resolve) => (abrirPorta = resolve));
  return { espera, abrirPorta };
}

test('cada estado tem texto próprio, e o toque grava o total ou zero, com o que foi visto', async () => {
  banco = [
    linha('a', 'Alface', 10), linha('b', 'Batata', 10, 10), linha('c', 'Cebola', 12, 10), linha('d', 'Dill', 8, 10), linha('e', 'Ervilha', 0, 10, { conteudo: '5 kg' }),
    linha('f', 'gilo', 2.5, 0, { tipo: 'item', unidade: 'Kg', cliente: 'Loja da Ana', observacao: 'bem verde' }),
  ];
  await abrir();
  expect(textos()).toEqual([
    '_ Alface 10 Caixa', 'x Batata 10 Caixa Coletado', '_ Cebola 12 Caixa Já coletado: 10. Falta: 2.', 'x Dill 8 Caixa Coletado: 10. Sobra: 2.',
    '_ gilo 2,5 Kg Loja da Ana Observação: bem verde', 'x Ervilha Caixa (5 kg) Coletado: 10. Nenhum pedido precisa mais.',
  ]);
  expect(contagem()).toBe('Coletados: 2 de 5');
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([expect.stringMatching(`^Coleta de .+, ${diaEMes(hoje)}$`), 'Não precisa mais (1)']);
  for (const nome of [/^Alface/, /^Batata/, /^Cebola/, /^Dill/, /^gilo/]) {
    fireEvent.click(caixa(nome));
    await pronta(nome);
  }
  fireEvent.click(caixa(/^Ervilha/));
  await waitFor(() => expect(screen.queryByRole('checkbox', { name: /^Ervilha/ })).toBeNull());
  expect(enviados).toEqual([
    ['produtos/a', { data: hoje, coletado: 10, visto: 0 }], ['produtos/b', { data: hoje, coletado: 0, visto: 10 }], ['produtos/c', { data: hoje, coletado: 12, visto: 10 }],
    ['produtos/d', { data: hoje, coletado: 0, visto: 10 }], ['itens/f', { coletado: 2.5, visto: 0 }], ['produtos/e', { data: hoje, coletado: 0, visto: 10 }],
  ]);
  expect(textos()).toEqual(['x Alface 10 Caixa Coletado', '_ Batata 10 Caixa', 'x Cebola 12 Caixa Coletado', '_ Dill 8 Caixa', 'x gilo 2,5 Kg Coletado Loja da Ana Observação: bem verde']);
  expect(screen.queryByText(/Não precisa mais/)).toBeNull();
});

test('avisos e aguardando: fora da soma, sem caixa, no singular e no plural; vazia', async () => {
  papel = 'admin';
  const item = { id: 'g', nome: 'gilo', unidade: 'Caixa', quantidade: 2, cliente: 'Loja da Ana', observacao: 'bem verde' };
  aguardando = [item];
  atrasadas = 1;
  await abrir();
  expect(screen.getByText('1 item aguardando ficou fora da soma. Veja no fim da lista.')).toBeInTheDocument();
  expect(screen.getByText('1 nota atrasada ainda não saiu e não entra nesta soma. Veja em Hoje.')).toBeInTheDocument();
  const regiao = screen.getByRole('region', { name: 'Itens aguardando (1)' });
  expect(regiao).toHaveTextContent('Resolva em Hoje.gilo, 2 CaixaLoja da AnaObservação: bem verde');
  expect(within(regiao).queryByRole('checkbox')).toBeNull();
  cleanup();

  papel = 'funcionario';
  [banco, aguardando, atrasadas] = [[], [item, { ...item, id: 'h' }], 2];
  await abrir();
  expect(screen.getByText('2 itens aguardando ficaram fora da soma. Veja no fim da lista.')).toBeInTheDocument();
  expect(screen.getByText('2 notas atrasadas ainda não saíram e não entram nesta soma. Veja em Hoje.')).toBeInTheDocument();
  expect(screen.getByText('Nada para coletar neste dia.')).toBeInTheDocument();
  expect(main()).not.toHaveTextContent(/Resolva em Hoje|Coletados/);
});

test('carrega só a linha tocada, até a lista nova chegar; toque duplo envia uma vez; as outras respondem', async () => {
  await abrir();
  const [marcar, buscar] = [porta(), porta()];
  segurar = { marcar: marcar.espera, buscar: buscar.espera };
  const tomate = caixa(/^Tomate/);
  fireEvent.click(tomate);
  fireEvent.click(tomate);
  await waitFor(() => expect(tomate).toHaveAttribute('aria-busy', 'true'));
  expect(tomate).toBeChecked();
  expect(caixa(/^Couve/)).not.toHaveAttribute('aria-disabled');
  fireEvent.click(caixa(/^Couve/));
  await waitFor(() => expect(enviados.length + vi.mocked(fetch).mock.calls.filter(([, o]) => o?.method === 'PUT').length).toBe(2));
  marcar.abrirPorta();
  await waitFor(() => expect(enviados).toHaveLength(2));
  // Já gravado, mas a lista ainda é a de antes.
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
  for (const nome of [/^Tomate/, /^Couve/]) {
    expect(caixa(nome)).toHaveAttribute('aria-busy', 'true');
    expect(caixa(nome)).toBeChecked();
  }
  buscar.abrirPorta();
  for (const nome of [/^Tomate/, /^Couve/]) await pronta(nome);
  expect(contagem()).toBe('Coletados: 2 de 2');
  expect(enviados.map(([onde]) => onde).sort()).toEqual(['produtos/couve', 'produtos/tomate']);
});

test('outra pessoa mudou: a caixa volta, diz o que houve e mostra como ficou', async () => {
  await abrir();
  antesDeMarcar = () => {
    antesDeMarcar = null;
    banco = banco.map((l) => (l.id === 'tomate' ? { ...l, total: 12, coletado: 8 } : l));
  };
  fireEvent.click(caixa(/^Tomate/));
  expect(await screen.findByRole('alert')).toHaveTextContent('Outra pessoa mudou este item. Veja como ficou.');
  await waitFor(() => expect(textos()[1]).toBe('_ Tomate 12 Caixa (20 kg) Já coletado: 8. Falta: 4.'));
  expect(caixa(/^Tomate/)).toHaveAccessibleDescription('Outra pessoa mudou este item. Veja como ficou.');
  // O toque seguinte parte do que está na tela.
  fireEvent.click(caixa(/^Tomate/));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  await pronta(/^Tomate/);
  expect(enviados.at(-1)).toEqual(['produtos/tomate', { data: hoje, coletado: 12, visto: 8 }]);
});

test('resposta perdida: diz que pode ter sido marcado, busca de novo e mostra o que vale', async () => {
  await abrir();
  perderResposta = true;
  fireEvent.click(caixa(/^Tomate/));
  expect(await screen.findByRole('alert')).toHaveTextContent('Sem resposta do sistema. Este item pode ter sido marcado.');
  await waitFor(() => expect(textos()[1]).toBe('x Tomate 10 Caixa (20 kg) Coletado'));
});

test('a linha tocada sai da lista: o foco vai para o título', async () => {
  banco = [linha('tomate', 'Tomate', 0, 10)];
  await abrir();
  const tomate = caixa(/^Tomate/);
  tomate.focus();
  fireEvent.click(tomate);
  await screen.findByText('Nada para coletar neste dia.');
  await waitFor(() => expect(screen.getByRole('heading', { name: /^Coleta de / })).toHaveFocus());
});

test('sem internet ao reabrir: a última lista vista, com a hora, só para ver; com a rede de volta, destrava', async () => {
  banco[1].coletado = 10;
  await abrir();
  await waitFor(() => expect(localStorage.getItem('coleta')).toContain('Tomate'));
  cleanup();
  semRede = true;
  await abrir();
  expect(screen.getByText(/^Sem internet\. Lista vista em \d\d\/\d\d, \d\d:\d\d\. Pode ter mudado\.$/)).toBeInTheDocument();
  expect(screen.getByText('Para marcar, é preciso internet.')).toBeInTheDocument();
  expect(textos()).toEqual(['_ Couve 12 Molho', 'x Tomate 10 Caixa (20 kg) Coletado']);
  fireEvent.click(caixa(/^Couve/));
  expect(caixa(/^Couve/)).toHaveAttribute('aria-disabled', 'true');
  expect(caixa(/^Couve/)).not.toBeChecked();
  expect(enviados).toEqual([]);
  // Outra data não é a guardada.
  fireEvent.change(screen.getByLabelText('Data da entrega'), { target: { value: hoje } });
  semRede = false;
  fireEvent.click(within(main()).getByRole('button', { name: 'Tentar de novo' }));
  await waitFor(() => expect(caixa(/^Couve/)).not.toHaveAttribute('aria-disabled'));
  expect(main()).not.toHaveTextContent(/Sem internet|é preciso internet/);
});

test('a guardada de amanhã aparece sem data escolhida, com a data no título; a de ontem, a de outra pessoa e a estragada, não', async () => {
  const guardar = (dados: object, usuarioId = 'p1') =>
    localStorage.setItem('coleta', JSON.stringify({ usuarioId, em: Date.now(), valor: { hoje, amanha, data: amanha, linhas: [{ ...linha('uva', 'Uva', 3), falta: 3 }], aguardando: [], atrasadas: 0, ...dados } }));
  const entrar = () => localStorage.setItem('quem-entrou', JSON.stringify({ usuario: { id: 'p1', nome: 'Rui', papel }, em: Date.now() }));
  semRede = true;
  entrar();
  guardar({});
  await abrir();
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(new RegExp(`^Coleta de .+, ${diaEMes(amanha)}$`));
  expect(textos()).toEqual(['_ Uva 3 Caixa']);
  for (const estragar of [() => guardar({ data: somar(hoje, -1) }), () => guardar({}, 'p2'), () => guardar({ linhas: [{ nome: 'Uva' }] }), () => localStorage.setItem('coleta', '{estragado')]) {
    cleanup();
    entrar();
    estragar();
    window.history.replaceState(null, '', '/equipe/coleta/');
    render(<Area><Coleta /></Area>, { wrapper: QueryProvider });
    await waitFor(() => expect(main()).toHaveTextContent('Sem conexão com o sistema. Confira sua internet.'));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(main()).not.toHaveTextContent('Uva');
  }
});

test('a rede cai no toque: a caixa volta, avisa e trava; o erro do servidor não trava', async () => {
  await abrir();
  semRede = true;
  fireEvent.click(caixa(/^Tomate/));
  expect(await screen.findByText('Sem resposta do sistema. Este item pode ter sido marcado.')).toBeInTheDocument();
  await screen.findByText(/^Sem internet\. Lista vista em/);
  expect(caixa(/^Tomate/)).not.toBeChecked();
  expect(caixa(/^Tomate/)).toHaveAttribute('aria-disabled', 'true');
  cleanup();

  semRede = false;
  await abrir();
  const certo = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, opcoes) => (String(url).startsWith('/api/coleta') && opcoes?.method === 'GET' ? recusa(500, 'ERRO_INTERNO', 'Algo deu errado.') : certo(url, opcoes)));
  await voltarParaFrente();
  expect(await screen.findByText('Não foi possível atualizar. A lista pode estar antiga.')).toBeInTheDocument();
  expect(caixa(/^Tomate/)).not.toHaveAttribute('aria-disabled');
});

test('data: o funcionário tem hoje e amanhã, e o admin, qualquer uma; a escolhida que ficou para trás volta para hoje', async () => {
  await abrir();
  const campo = () => screen.getByLabelText('Data da entrega');
  expect(within(campo()).getAllByRole('option').map((o) => o.textContent)).toEqual([expect.stringMatching(/^Hoje, /), expect.stringMatching(/^Amanhã, /)]);
  fireEvent.change(campo(), { target: { value: amanha } });
  await screen.findByRole('heading', { name: new RegExp(`${diaEMes(amanha)}$`) });
  expect(screen.getByText('Nada para coletar neste dia.')).toBeInTheDocument();
  [hoje, amanha] = [somar(hoje, 2), somar(hoje, 3)];
  await voltarParaFrente();
  await screen.findByRole('heading', { name: new RegExp(`${diaEMes(hoje)}$`) });
  expect(campo()).toHaveValue('');
  cleanup();
  papel = 'admin';
  await abrir();
  expect(campo()).toHaveValue(hoje);
  fireEvent.change(campo(), { target: { value: somar(hoje, 9) } });
  await screen.findByRole('heading', { name: new RegExp(`${diaEMes(somar(hoje, 9))}$`) });
  fireEvent.click(screen.getByRole('button', { name: 'Voltar para hoje' }));
  await waitFor(() => expect(campo()).toHaveFocus());
});
