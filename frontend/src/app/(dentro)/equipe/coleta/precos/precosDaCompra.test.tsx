// @vitest-environment jsdom
// Preços da compra dentro da moldura, com uma API falsa que confere e grava como o servidor. As medidas em pixels estão em e2e/compras.spec.js.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { diaDoInstante, hojeEmSaoPaulo, somarDias } from '@/lib/datas';
import { comODedo, simularLugares } from '@/lib/lugaresDeTeste';
import { subtotal } from '@/lib/quantidade';
import type { Compras, LancamentoComPreco, PrecoDaCompra } from '@/types/api';
import PrecosDaCompra from './PrecosDaCompra';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

type NoBanco = Omit<LancamentoComPreco, 'totalCentavos'> & { fornecedor: string; anulado?: boolean };
let hoje: string;
let banco: NoBanco[];
let temMais: boolean;
let semRede: boolean;
let cairDepois: boolean;
let papel: string;
const pedidos: string[] = [];
const enviados: PrecoDaCompra[][] = [];
const novo = (id: string, nome: string, fornecedor: string, dados: Partial<NoBanco> = {}): NoBanco => ({
  id, nome, fornecedor, unidade: 'Caixa', conteudo: null, quantidade: 10, lancadoEm: `${hoje}T11:40:00.000Z`, lancadoPor: 'Rui', precoCentavos: null, daEncomenda: false, anteriorCentavos: null, ...dados,
});
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);

function listar(data: string | null): Compras {
  const valem = banco.filter((l) => !l.anulado);
  const linhas = valem.filter((l) => (data === null ? l.precoCentavos === null : diaDoInstante(l.lancadoEm) === data));
  const fornecedores = [...new Set(linhas.map((l) => l.fornecedor))].sort().map((nome) => {
    const lancamentos = linhas.filter((l) => l.fornecedor === nome).map((l) => ({ ...l, totalCentavos: l.precoCentavos === null ? null : subtotal(l.quantidade, l.precoCentavos) }));
    return { id: nome, nome, totalCentavos: lancamentos.reduce((soma, l) => soma + (l.totalCentavos ?? 0), 0), semPreco: lancamentos.filter((l) => l.precoCentavos === null).length, lancamentos };
  });
  return { hoje, data, semPreco: valem.filter((l) => l.precoCentavos === null).length, temMais: data === null && temMais, fornecedores };
}
function salvar(precos: PrecoDaCompra[]) {
  enviados.push(precos);
  const atual = (id: string) => banco.find((l) => l.id === id)!;
  const nomes = (quais: PrecoDaCompra[]) => quais.map(({ lancamentoId: id }) => `${atual(id).nome}, de ${atual(id).fornecedor}`).join(' e ');
  const anulados = precos.filter((p) => atual(p.lancamentoId).anulado);
  if (anulados.length > 0) return recusa(409, 'LANCAMENTO_ANULADO', `Foi anulado depois que você abriu: ${nomes(anulados)}. Confira e salve de novo.`, 'precos');
  const trocados = precos.filter((p) => p.precoCentavos !== atual(p.lancamentoId).precoCentavos);
  const mudaram = trocados.filter((p) => (p.vistoCentavos ?? null) !== atual(p.lancamentoId).precoCentavos);
  if (mudaram.length > 0) return recusa(409, 'PRECO_JA_MUDOU', `Outra pessoa mudou o preço: ${nomes(mudaram)}. Confira e salve de novo.`, 'precos');
  for (const { lancamentoId, precoCentavos } of trocados) Object.assign(atual(lancamentoId), { precoCentavos, anteriorCentavos: atual(lancamentoId).precoCentavos, daEncomenda: false });
  semRede = cairDepois;
  return ok({ precosSalvos: trocados.length });
}

beforeEach(() => {
  hoje = hojeEmSaoPaulo();
  [temMais, semRede, cairDepois, papel] = [false, false, false, 'admin'];
  pedidos.length = enviados.length = 0;
  banco = [
    novo('t', 'Tomate', 'João'), novo('c', 'Couve', 'João', { unidade: 'Kg', quantidade: 0.335, lancadoPor: 'Ana' }), novo('j', 'Jiló', 'Maria'),
    novo('h', 'Abóbora', 'Maria', { precoCentavos: 3800, daEncomenda: true }),
    novo('o', 'Rúcula', 'Maria', { lancadoEm: `${somarDias(hoje, -3)}T11:40:00.000Z`, precoCentavos: 500, anteriorCentavos: 400 }),
  ];
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method = 'GET', body }: RequestInit) => {
    if (semRede) throw new TypeError('Failed to fetch');
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    if (pathname === '/api/sessao') return ok({ usuario: { id: 'eu', nome: 'Tio', papel } });
    pedidos.push(`${method} ${pathname.replace('/api', '')}${searchParams.size ? `?${searchParams}` : ''}`);
    if (method === 'POST') return salvar(JSON.parse(body as string).precos);
    const data = searchParams.get('data');
    return data !== null && data > hoje ? recusa(400, 'DATA_INVALIDA', 'Escolha até hoje.', 'data') : ok(listar(data));
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function montar() {
  window.history.replaceState(null, '', '/equipe/coleta/precos/');
  const tela = (aberta: boolean) => <Area>{aberta ? <PrecosDaCompra /> : <p>Outra tela</p>}</Area>;
  const { rerender } = render(tela(true), { wrapper: QueryProvider });
  return (aberta: boolean) => rerender(tela(aberta));
}
async function abrir() {
  const mostrar = montar();
  await screen.findByLabelText('Mostrar');
  await waitFor(() => expect(texto()).not.toContain('Carregando'));
  return mostrar;
}
const texto = () => screen.getByRole('main').textContent!;
const campo = (nome: string) => screen.getByLabelText<HTMLInputElement>(new RegExp(`^Preço em R\\$ de ${nome}`));
const digitar = (nome: string, value: string) => {
  fireEvent.focus(campo(nome));
  fireEvent.change(campo(nome), { target: { value } });
};
const escolher = (value: string) => fireEvent.change(screen.getByLabelText('Mostrar'), { target: { value } });
const campos = () => screen.queryAllByLabelText(/^Preço em R\$ de/).map((el) => /de ([^,]+),/.exec(el.getAttribute('aria-label')!)![1]);
const daLinha = (nome: string) => campo(nome).closest('li')!.textContent!;
const tocarSalvar = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar preços' }));
const confirmar = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salvar' }));
const aoVoltar = () => act(async () => void window.dispatchEvent(new Event('visibilitychange')));
const titulo = () => screen.getByRole('heading', { level: 1 });

test('sem preço: por fornecedor, com quanto, quando e quem lançou, e a conta de todos', async () => {
  await abrir();
  expect(pedidos).toEqual(['GET /compras']);
  expect(texto()).toContain('3 lançamentos sem preço');
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(expect.arrayContaining(['João', 'Maria']));
  expect(campos()).toEqual(['Tomate', 'Couve', 'Jiló']);
  expect(daLinha('Tomate')).toContain(`Tomate, Caixa10, ${hoje.slice(8)}/${hoje.slice(5, 7)}, 08:40, RuiPreço em R$Sem preço`);
  expect(campo('Couve')).toHaveAccessibleDescription('Sem preço');
  expect(texto()).not.toContain('200 mais novos');
});

test('o total da linha e o do fornecedor acompanham o digitado, arredondados por linha como no banco', async () => {
  await abrir();
  digitar('Tomate', '40');
  expect(campo('Tomate')).toHaveAccessibleDescription(/^Total R\$\s400,00$/);
  digitar('Couve', '1,5');
  expect(campo('Couve')).toHaveAccessibleDescription(/^Total R\$\s0,50$/);
  expect(texto()).toMatch(/JoãoTotal com preço: R\$\s400,50/);
  expect(texto()).toMatch(/MariaTotal com preço: R\$\s0,00/);
  fireEvent.blur(campo('Couve'));
  expect(campo('Couve')).toHaveValue('1,50');
});

test('salvar: pergunta, manda só o que mudou, tira da lista, avisa e leva o foco ao título', async () => {
  await abrir();
  digitar('Tomate', '40');
  digitar('Jiló', '0');
  tocarSalvar();
  const pergunta = screen.getByRole('dialog', { name: 'Salvar 2 preços?' });
  expect(pergunta).toHaveTextContent(/R\$\s0,00 em Jiló, Caixa\./);
  confirmar();
  await screen.findByText('2 preços salvos.');
  expect(enviados).toEqual([[{ lancamentoId: 't', precoCentavos: 4000 }, { lancamentoId: 'j', precoCentavos: 0 }]]);
  await waitFor(() => expect(campos()).toEqual(['Couve']));
  expect(texto()).toContain('1 lançamento sem preço');
  expect(titulo()).toHaveFocus();
  digitar('Couve', '2');
  tocarSalvar();
  confirmar();
  await waitFor(() => expect(texto()).toContain('Todos os lançamentos têm preço.'));
  expect(screen.getByText('1 preço salvo.')).toBeInTheDocument();
  expect(titulo()).toHaveFocus();
  expect(screen.queryByRole('button', { name: 'Salvar preços' })).toBeNull();
});

test('hoje e outro dia: etiquetas, troca com o visto, e o dia vazio', async () => {
  await abrir();
  escolher('hoje');
  await waitFor(() => expect(campos()).toEqual(['Tomate', 'Couve', 'Jiló', 'Abóbora']));
  expect(pedidos.at(-1)).toBe(`GET /compras?data=${hoje}`);
  expect(daLinha('Abóbora')).toMatch(/Total R\$\s380,00Preço da encomenda$/);
  expect(texto()).toMatch(/MariaTotal com preço: R\$\s380,00/);
  // O mesmo valor não vai.
  digitar('Abóbora', '38');
  fireEvent.blur(campo('Abóbora'));
  tocarSalvar();
  expect(screen.getByText('Nenhum preço para salvar.')).toHaveFocus();
  digitar('Abóbora', '42');
  tocarSalvar();
  confirmar();
  await waitFor(() => expect(daLinha('Abóbora')).toMatch(/Total R\$\s420,00Antes: R\$\s38,00$/));
  expect(enviados).toEqual([[{ lancamentoId: 'h', precoCentavos: 4200, vistoCentavos: 3800 }]]);

  escolher('dia');
  const dia = () => screen.getByLabelText('Dia da coleta');
  expect(dia()).toHaveValue(hoje);
  fireEvent.change(dia(), { target: { value: somarDias(hoje, -3) } });
  await waitFor(() => expect(campos()).toEqual(['Rúcula']));
  expect(texto()).toContain('Nenhum lançamento sem preço');
  expect(daLinha('Rúcula')).toMatch(/Antes: R\$\s4,00/);
  fireEvent.change(dia(), { target: { value: somarDias(hoje, -9) } });
  expect(await screen.findByText('Nada lançado neste dia.')).toBeInTheDocument();
});

test('erro: só depois de sair do campo, ligado a ele, e salvar leva até ele', async () => {
  await abrir();
  digitar('Tomate', '4,');
  expect(campo('Tomate')).toBeValid();
  fireEvent.blur(campo('Tomate'));
  await waitFor(() => expect(campo('Tomate')).toBeInvalid());
  expect(campo('Tomate')).toHaveAccessibleDescription('Use só números e vírgula, como 75,50.');
  tocarSalvar();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(campo('Tomate')).toHaveFocus();
  expect(enviados).toEqual([]);
  // Onde já há preço, vazio é erro. Onde não há, não.
  digitar('Tomate', '');
  escolher('hoje');
  await waitFor(() => expect(campos()).toContain('Abóbora'));
  digitar('Abóbora', '');
  tocarSalvar();
  expect(campo('Abóbora')).toHaveAccessibleDescription('Digite o preço.');
});

test('outra pessoa pôs preço: em "Sem preço" ele já não vem na lista, e mesmo assim a linha mostra o de agora sem trocar o digitado', async () => {
  await abrir();
  digitar('Tomate', '40');
  digitar('Jiló', '7');
  banco[0].precoCentavos = 4200;
  tocarSalvar();
  confirmar();
  await waitFor(() => expect(daLinha('Tomate')).toMatch(/Preço de agora: R\$\s42,00/));
  expect(daLinha('Tomate')).toContain('Outra pessoa mudou o preço: Tomate, de João. Confira e salve de novo.');
  expect([campo('Tomate').value, campo('Jiló').value]).toEqual(['40', '7']);
  expect(campo('Tomate')).toHaveFocus();
  expect(texto()).toContain('2 lançamentos sem preço');
  tocarSalvar();
  confirmar();
  await screen.findByText('2 preços salvos.');
  expect(enviados.at(-1)).toEqual([{ lancamentoId: 't', precoCentavos: 4000, vistoCentavos: 4200 }, { lancamentoId: 'j', precoCentavos: 700 }]);
});

test('anulado com a tela aberta: diz qual, ele sai da lista, e salvar de novo grava os outros', async () => {
  await abrir();
  digitar('Tomate', '40');
  digitar('Jiló', '7');
  banco[0].anulado = true;
  tocarSalvar();
  confirmar();
  const aviso = await screen.findByText('Foi anulado depois que você abriu: Tomate, de João. Confira e salve de novo.');
  await waitFor(() => expect(campos()).toEqual(['Couve', 'Jiló']));
  expect(aviso.isConnected || screen.getByText(/^Foi anulado/)).toBeTruthy();
  expect(screen.getAllByText(/^Foi anulado/).at(-1)).toHaveFocus();
  tocarSalvar();
  confirmar();
  await screen.findByText('1 preço salvo.');
  expect(enviados.at(-1)).toEqual([{ lancamentoId: 'j', precoCentavos: 700 }]);
});

test('sem resposta: a pergunta continua com o erro, e tentar de novo manda o mesmo', async () => {
  await abrir();
  digitar('Tomate', '40');
  tocarSalvar();
  semRede = true;
  confirmar();
  await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert')).toBeInTheDocument());
  semRede = false;
  confirmar();
  await screen.findByText('1 preço salvo.');
});

test('salvou e o sinal caiu antes da lista nova: o que foi salvo aparece assim mesmo', async () => {
  await abrir();
  escolher('hoje');
  await waitFor(() => expect(campos()).toContain('Abóbora'));
  digitar('Abóbora', '42');
  cairDepois = true;
  tocarSalvar();
  confirmar();
  await screen.findByText('1 preço salvo.');
  await waitFor(() => expect(daLinha('Abóbora')).toMatch(/Total R\$\s420,00Antes: R\$\s38,00$/));
  expect(campo('Abóbora')).toHaveValue('42,00');

  semRede = cairDepois = false;
  escolher('sem-preco');
  await waitFor(() => expect(campos()).toEqual(['Tomate', 'Couve', 'Jiló']));
  digitar('Tomate', '40');
  cairDepois = true;
  tocarSalvar();
  confirmar();
  await waitFor(() => expect(campos()).toEqual(['Couve', 'Jiló']));
  expect(texto()).toContain('2 lançamentos sem preço');
});

test('com um campo tocado, a lista nova espera; entra ao mudar o que se mostra. Sem campo tocado, entra sozinha', async () => {
  await abrir();
  banco.push(novo('n', 'Berinjela', 'João'));
  await aoVoltar();
  await waitFor(() => expect(campos()).toEqual(['Tomate', 'Couve', 'Berinjela', 'Jiló']));
  fireEvent.focus(campo('Couve'));
  banco.push(novo('p', 'Pepino', 'Alberto'));
  banco[0].precoCentavos = 100;
  const antes = pedidos.length;
  await aoVoltar();
  await waitFor(() => expect(pedidos.length).toBeGreaterThan(antes));
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(campos()).toEqual(['Tomate', 'Couve', 'Berinjela', 'Jiló']);
  escolher('hoje');
  await waitFor(() => expect(campos()).toContain('Pepino'));
  escolher('sem-preco');
  await waitFor(() => expect(campos()).toEqual(['Pepino', 'Couve', 'Berinjela', 'Jiló']));
});

test('o digitado e o que se mostra continuam ao trocar de tela, e nada fica guardado no aparelho', async () => {
  const mostrar = await abrir();
  digitar('Tomate', '37,77');
  // Em outra vista, o digitado continua com o lançamento dele.
  escolher('hoje');
  await waitFor(() => expect(campo('Tomate')).toHaveValue('37,77'));
  digitar('Jiló', '4x');
  mostrar(false);
  mostrar(true);
  await waitFor(() => expect(campo('Tomate')).toHaveValue('37,77'));
  expect(screen.getByLabelText('Mostrar')).toHaveValue('hoje');
  expect(campo('Jiló')).toBeInvalid();
  expect(JSON.stringify({ ...localStorage })).not.toMatch(/37[.,]?77|centavos/i);
});

test('a resposta que chega depois de sair vira aviso, e o que foi salvo não volta digitado', async () => {
  const mostrar = await abrir();
  digitar('Tomate', '40');
  tocarSalvar();
  confirmar();
  mostrar(false);
  expect(await screen.findByText('A lista de preços da compra foi salva.')).toBeInTheDocument();
  mostrar(true);
  await waitFor(() => expect(campos()).toEqual(['Couve', 'Jiló']));
  expect(texto()).toContain('2 lançamentos sem preço');
});

test('200 mais novos, e tudo com preço', async () => {
  temMais = true;
  await abrir();
  expect(texto()).toContain('Mostrando os 200 mais novos.');
  cleanup();
  temMais = false;
  for (const l of banco) l.precoCentavos ??= 1;
  await abrir();
  expect(texto()).toContain('Todos os lançamentos têm preço.');
});

test.each([['adiantado', 1], ['atrasado', -1]])('relógio do aparelho %s: "Hoje" é o do servidor', async (_, dias) => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + dias * 86_400_000 });
  await abrir();
  escolher('hoje');
  await waitFor(() => expect(campos()).toEqual(['Tomate', 'Couve', 'Jiló', 'Abóbora']));
});

test('à meia-noite, "Hoje" só vira o novo dia quando a pessoa escolhe de novo', async () => {
  await abrir();
  escolher('hoje');
  await waitFor(() => expect(campos()).toContain('Abóbora'));
  const amanha = somarDias(hoje, 1);
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 86_400_000 });
  hoje = amanha;
  banco.push(novo('n', 'Berinjela', 'João'));
  await aoVoltar();
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(campos()).toEqual(['Tomate', 'Couve', 'Jiló', 'Abóbora']);
  escolher('sem-preco');
  escolher('hoje');
  await waitFor(() => expect(campos()).toEqual(['Berinjela']));
});

test('a lista que muda antes de tocar: o toque logo depois não põe o cursor na linha errada', async () => {
  const [pagina, dedo] = [simularLugares(), comODedo(fireEvent)];
  try {
    await abrir();
    const encostar = () => {
      dedo.encostar(campo('Couve'));
      return fireEvent.mouseDown(campo('Couve'), { detail: 1 });
    };
    expect(encostar()).toBe(true);
    dedo.soltar(campo('Couve'));
    vi.useFakeTimers({ toFake: ['performance'] });
    banco.unshift(novo('n', 'Berinjela', 'João'));
    await aoVoltar();
    await vi.waitFor(() => expect(campos()).toContain('Berinjela'));
    expect(encostar()).toBe(false);
    expect(dedo.soltar(campo('Couve'))).toBe(false);
    vi.advanceTimersByTime(600);
    expect(encostar()).toBe(true);
  } finally {
    pagina.desfazer();
    dedo.desfazer();
  }
});
