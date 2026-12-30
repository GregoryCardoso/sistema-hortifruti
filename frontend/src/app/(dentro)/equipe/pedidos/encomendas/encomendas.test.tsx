// @vitest-environment jsdom
// As telas da encomenda ao fornecedor, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { hojeEmSaoPaulo, somarDias } from '@/lib/datas';
import { haQuantosDias } from '@/lib/encomendas';
import { comODedo, simularLugares } from '@/lib/lugaresDeTeste';
import type { Encomenda as DaLista, EncomendaCompleta, LinhaDaColeta, NovaEncomenda as Nova, OpcoesDaColeta } from '@/types/api';
import CancelarEncomenda from './cancelar/CancelarEncomenda';
import ListaDeEncomendas from './ListaDeEncomendas';
import NovaEncomenda from './nova/NovaEncomenda';
import PrecoDaEncomenda from './preco/PrecoDaEncomenda';
import Encomenda from './ver/Encomenda';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const HOJE = '2026-12-30';
const RAIZ = '/equipe/pedidos/encomendas/';
const daLista = (dados: Partial<DaLista> = {}): DaLista => ({
  id: 'e1', fornecedor: 'João', fornecedorAtivo: true, nome: 'Tomate italiano', unidade: 'Caixa', conteudo: '20 kg', quantidade: 10, chegou: 6, aChegar: 4, situacao: 'a_chegar', precoCentavos: 4000,
  encomendadoEm: '2026-12-27T21:10:00Z', ...dados,
});
const completa = (dados: Partial<EncomendaCompleta> = {}): EncomendaCompleta => ({
  ...daLista(), encomendadoPor: 'Tio', cancelamento: null, precosAnteriores: [],
  chegadas: [{ lancamentoId: 'k1', quantidade: 6, lancadoEm: '2026-12-28T11:40:00Z', lancadoPor: 'Rui', motivoAnulacao: null }], ...dados,
});
const OPCOES: OpcoesDaColeta = {
  produtos: [{ id: 'p', nome: 'Tomate', unidades: [{ produtoUnidadeId: 'tomate', nome: 'Caixa', conteudo: '20 kg', aceitaFracao: false }, { produtoUnidadeId: 'tomate-kg', nome: 'Kg', conteudo: null, aceitaFracao: true }] }],
  unidades: [{ id: 'caixa', nome: 'Caixa', aceitaFracao: false }, { id: 'kg', nome: 'Kg', aceitaFracao: true }],
  fornecedores: [{ id: 'joao', nome: 'João' }, { id: 'maria', nome: 'Maria' }],
};
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);

let listas: Record<string, DaLista[]>;
let aberta: EncomendaCompleta | null;
let coletadas: LinhaDaColeta[];
let recusar: (() => Response | Promise<Response>) | null;
let semRede: boolean;
let perderResposta: boolean;
let gravadas: Map<string, Nova>;
const enviados: [string, Record<string, unknown>][] = [];

function servidor(url: string, method: string, corpo: Record<string, unknown>): Response | Promise<Response> {
  const { pathname, searchParams } = new URL(url, 'http://localhost');
  const caminho = pathname.replace('/api', '');
  if (caminho === '/sessao') return ok({ usuario: { id: 'tio', nome: 'Tio', papel: 'admin' } });
  if (caminho === '/coleta/opcoes') return ok(OPCOES);
  if (caminho === '/coleta') {
    const hoje = hojeEmSaoPaulo();
    return ok({ hoje, ontem: somarDias(hoje, -1), data: hoje, linhas: coletadas, aBuscar: [] });
  }
  if (method === 'GET' && caminho === '/encomendas') return ok({ hoje: HOJE, encomendas: listas[searchParams.get('situacao')!] });
  if (method === 'GET') return aberta ? ok({ encomenda: aberta }) : recusa(404, 'ENCOMENDA_NAO_ENCONTRADA', 'Encomenda não encontrada.');
  enviados.push([caminho, corpo]);
  if (recusar) return recusar();
  if (caminho !== '/encomendas') return ok({ encomenda: aberta });
  const nova = corpo as unknown as Nova;
  const repetido = gravadas.has(nova.id);
  if (!repetido) gravadas.set(nova.id, nova);
  const { quantidade, precoCentavos = null, fornecedorId } = gravadas.get(nova.id)!;
  const doCatalogo = 'produtoUnidadeId' in nova;
  return ok({
    repetido,
    encomenda: completa({ quantidade, precoCentavos, fornecedor: OPCOES.fornecedores.find((f) => f.id === fornecedorId)!.nome, nome: doCatalogo ? 'Tomate' : nova.nome, unidade: doCatalogo ? 'Caixa' : 'Kg' }),
  });
}
beforeEach(() => {
  [listas, aberta, coletadas, recusar, semRede, perderResposta, gravadas] = [{ abertas: [daLista()], encerradas: [] }, completa(), [], null, false, false, new Map()];
  enviados.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method = 'GET', body }: RequestInit) => {
    if (semRede) throw new TypeError('Failed to fetch');
    const res = await servidor(url, method, body ? JSON.parse(body as string) : {});
    if (perderResposta && method === 'POST') throw new TypeError('Failed to fetch');
    return res;
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const TELAS = { lista: ['', ListaDeEncomendas], nova: ['nova/', NovaEncomenda], ver: ['ver/', Encomenda], preco: ['preco/', PrecoDaEncomenda], cancelar: ['cancelar/', CancelarEncomenda] } as const;
type Qual = keyof typeof TELAS;
function abrir(tela: Qual, busca = '') {
  const ir = (qual: Qual, com = '') => {
    const [caminho, Tela] = TELAS[qual];
    window.history.replaceState(null, '', RAIZ + caminho + com);
    return <Area><Tela key={qual + com} /></Area>;
  };
  const { rerender } = render(ir(tela, busca), { wrapper: QueryProvider });
  return (qual: Qual, com = '') => rerender(ir(qual, com));
}
const main = () => within(screen.getByRole('main'));
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const itens = () => main().queryAllByRole('listitem').map((li) => li.textContent!.replaceAll('\u00a0', ' '));
const caminho = (el: HTMLElement) => el.getAttribute('href')!.replace(/\/?(\?|$)/, '/$1');
const botao = (nome: string) => screen.getByRole('button', { name: nome });
const digitar = (rotulo: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value } });
const PRECO = /^Preço de 1 /;

test('a lista: por fornecedor, na ordem do servidor, com o que falta, o dia e o preço', async () => {
  listas.abertas = [
    daLista(), daLista({ id: 'e2', fornecedor: 'Maria', fornecedorAtivo: false, nome: 'Jiló', unidade: 'Kg', conteudo: null, quantidade: 20.5, chegou: 0, aChegar: 20.5, precoCentavos: null, encomendadoEm: '2026-12-30T10:00:00Z' }),
    daLista({ id: 'e3', nome: 'Couve', unidade: 'Molho', conteudo: null, precoCentavos: null, encomendadoEm: '2026-12-29T10:00:00Z' }),
  ];
  abrir('lista');
  await waitFor(() => expect(itens()).toEqual([
    'Tomate italiano, Caixa (20 kg)Falta chegar 4Chegou 6 de 10. Há 3 diasR$ 40,00 por Caixa', 'Couve, MolhoFalta chegar 4Chegou 6 de 10. Ontem. Sem preço', 'Jiló, KgFalta chegar 20,5Hoje. Sem preço',
  ]));
  expect(main().getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['João', 'Maria']);
  expect(screen.getByRole('region', { name: 'Maria' })).toHaveTextContent('Desativado');
  expect(screen.getByRole('region', { name: 'João' })).not.toHaveTextContent('Desativado');
  expect(caminho(main().getAllByRole('link')[0])).toBe(`${RAIZ}ver/?id=e1`);
  expect(caminho(screen.getByRole('link', { name: 'Nova encomenda' }))).toBe(`${RAIZ}nova/`);
  expect(caminho(screen.getByRole('link', { name: 'Voltar' }))).toBe('/equipe/pedidos/');
});

test('o que muda a altura do cartão de cima: o toque logo depois é ignorado; trocar um preço por outro não conta, nem trocar o filtro', async () => {
  const [pagina, dedo] = [simularLugares(), comODedo(fireEvent)];
  const tocar = () => dedo.tocar(main().getAllByRole('link')[1]);
  const passar = () => act(() => new Promise((resolve) => setTimeout(resolve, 600)));
  const mudar = async (dados: Partial<DaLista>, pronto: () => void) => {
    listas.abertas = [daLista(dados), daLista({ id: 'e2', nome: 'Couve' })];
    await act(async () => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(pronto);
  };
  try {
    listas.abertas = [daLista({ precoCentavos: null, chegou: 0, aChegar: 10 }), daLista({ id: 'e2', nome: 'Couve' })];
    listas.encerradas = [daLista({ id: 'e3', situacao: 'completa' }), daLista({ id: 'e4', situacao: 'completa' })];
    abrir('lista');
    await waitFor(() => expect(itens()).toHaveLength(2));
    expect(tocar()).toBe(true);
    // O texto dos detalhes passa a ocupar duas linhas.
    await mudar({ precoCentavos: null, chegou: 2.5, quantidade: 10.5 }, () => expect(itens()[0]).toContain('Chegou 2,5 de 10,5'));
    expect(tocar()).toBe(false);
    await passar();
    // Uma linha a menos nos detalhes e uma a mais do preço: nada sai do lugar.
    await mudar({}, () => expect(itens()[0]).toContain('R$ 40,00'));
    expect(tocar()).toBe(true);
    await mudar({ precoCentavos: null, chegou: 0, aChegar: 10 }, () => expect(itens()[0]).toContain('Sem preço'));
    expect(tocar()).toBe(false);
    await passar();
    await mudar({}, () => expect(itens()[0]).toContain('R$ 40,00'));
    expect(tocar()).toBe(false);
    await passar();
    expect(tocar()).toBe(true);
    await mudar({ precoCentavos: 4100 }, () => expect(itens()[0]).toContain('R$ 41,00'));
    expect(tocar()).toBe(true);
    await mudar({ precoCentavos: 4100, fornecedorAtivo: false }, () => expect(main().getByText('Desativado')).toBeInTheDocument());
    expect(tocar()).toBe(false);
    await passar();
    expect(tocar()).toBe(true);
    digitar('Mostrar', 'encerradas');
    await waitFor(() => expect(itens()[0]).toContain('Chegou tudo'));
    expect(tocar()).toBe(true);
  } finally {
    pagina.desfazer();
    dedo.desfazer();
  }
});

test('encerradas, vazias, e a escolha continua ao voltar', async () => {
  listas = { abertas: [], encerradas: [daLista({ situacao: 'completa', chegou: 10, aChegar: 0 }), daLista({ id: 'e2', situacao: 'cancelada', aChegar: 0 })] };
  const ir = abrir('lista');
  expect(await screen.findByText('Nada a chegar.')).toBeInTheDocument();
  digitar('Mostrar', 'encerradas');
  await waitFor(() => expect(itens().map((t) => t.replace(/^.*\(20 kg\)/, ''))).toEqual(['Chegou tudo, 10Há 3 diasR$ 40,00 por Caixa', 'Cancelada. Chegou 6 de 10Há 3 diasR$ 40,00 por Caixa']));
  ir('ver', '?id=e1');
  listas.encerradas = [];
  ir('lista');
  expect(await screen.findByText('Nenhuma encomenda encerrada.')).toBeInTheDocument();
  expect(screen.getByLabelText<HTMLSelectElement>('Mostrar').value).toBe('encerradas');
});

test('o dia conta no horário do Brasil', () => {
  expect(['2026-12-30T03:00:00Z', '2026-12-30T02:59:00Z', '2026-12-28T12:00:00Z', '2026-12-31T12:00:00Z'].map((em) => haQuantosDias(em, HOJE))).toEqual(['Hoje', 'Ontem', 'Há 2 dias', 'Hoje']);
});

async function abrirNova(busca = '?produto=tomate') {
  const ir = abrir('nova', busca);
  await screen.findByRole('group', { name: 'De quem' });
  return ir;
}
const encomendar = () => fireEvent.click(botao('Encomendar'));

test('20: aberta por Somar por produto, já vem com o produto, do catálogo ou escrito à mão, sem quantidade; o que não existe abre a busca', async () => {
  await abrirNova();
  expect(main().getByRole('heading', { level: 2, name: 'Tomate, Caixa (20 kg)' })).toBeInTheDocument();
  expect(screen.getByLabelText<HTMLInputElement>('Quantidade de Tomate, Caixa (20 kg)').value).toBe('');
  cleanup();
  await abrirNova('?nome=jil%C3%B3&unidade=kg');
  expect(main().getByRole('heading', { level: 2, name: 'jiló, Kg' })).toBeInTheDocument();
  digitar(/^Quantidade de jiló/, '2,5');
  fireEvent.click(botao('Maria'));
  encomendar();
  await waitFor(() => expect(enviados).toEqual([['/encomendas', { id: expect.any(String), fornecedorId: 'maria', quantidade: 2.5, nome: 'jiló', unidadeId: 'kg' }]]));
  for (const busca of ['?produto=x', '?nome=uva&unidade=x', '']) {
    cleanup();
    abrir('nova', busca);
    expect(await screen.findByLabelText('Buscar produto')).toBeInTheDocument();
  }
});

test('encomendar: confere na ordem dos campos, o preço é opcional, e volta para a lista com o aviso', async () => {
  const ir = abrir('nova');
  fireEvent.click(await screen.findByRole('button', { name: 'Tomate, Caixa (20 kg)' }));
  encomendar();
  expect(screen.getByLabelText(/^Quantidade de/)).toHaveFocus();
  expect(main().getByText('Escolha o fornecedor.')).toBeInTheDocument();
  digitar(/^Quantidade de/, '10');
  digitar(PRECO, 'abc');
  encomendar();
  expect(screen.getByLabelText(PRECO)).toHaveFocus();
  expect(main().getByText('Use só números e vírgula, como 75,50.')).toBeInTheDocument();
  digitar(PRECO, '38,5');
  encomendar();
  expect(screen.getByRole('group', { name: 'De quem' })).toHaveFocus();
  expect(enviados).toEqual([]);
  fireEvent.click(botao('João'));
  encomendar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(RAIZ));
  expect(enviados).toEqual([['/encomendas', { id: expect.any(String), fornecedorId: 'joao', quantidade: 10, produtoUnidadeId: 'tomate', precoCentavos: 3850 }]]);
  ir('lista');
  expect(await screen.findByText('Encomenda lançada: 10 Caixa de Tomate, de João.')).toBeInTheDocument();
});

test('trocar o produto limpa o preço e o erro dele: o do anterior não é gravado no novo', async () => {
  await abrirNova();
  digitar(/^Quantidade de/, '10');
  digitar(PRECO, '40x');
  encomendar();
  expect(screen.getByLabelText(PRECO)).toBeInvalid();
  fireEvent.click(botao('Trocar produto'));
  fireEvent.click(await screen.findByRole('button', { name: 'Tomate, Kg' }));
  expect(screen.getByLabelText<HTMLInputElement>('Preço de 1 Kg, em R$ (opcional)').value).toBe('');
  expect(screen.getByLabelText(PRECO)).toBeValid();
  digitar(PRECO, '40');
  fireEvent.click(botao('Trocar produto'));
  fireEvent.click(await screen.findByRole('button', { name: 'Tomate, Caixa (20 kg)' }));
  digitar(/^Quantidade de/, '3');
  fireEvent.click(botao('João'));
  encomendar();
  await waitFor(() => expect(enviados).toEqual([['/encomendas', { id: expect.any(String), fornecedorId: 'joao', quantidade: 3, produtoUnidadeId: 'tomate' }]]));
});

test('mudar a unidade do produto escrito à mão limpa o preço; mudar só o nome, não', async () => {
  abrir('nova');
  await screen.findByLabelText('Buscar produto');
  digitar('Buscar produto', 'jiló');
  fireEvent.click(botao('Escrever o nome'));
  digitar('Unidade', 'caixa');
  digitar(/^Quantidade de/, '3');
  digitar('Preço de 1 Caixa, em R$ (opcional)', '40');
  digitar('Nome do produto', 'jiló novo');
  expect(screen.getByLabelText<HTMLInputElement>(PRECO).value).toBe('40');
  digitar('Unidade', 'kg');
  expect(screen.getByLabelText<HTMLInputElement>('Preço de 1 Kg, em R$ (opcional)').value).toBe('');
  fireEvent.click(botao('João'));
  encomendar();
  await waitFor(() => expect(enviados).toEqual([['/encomendas', { id: expect.any(String), fornecedorId: 'joao', quantidade: 3, nome: 'jiló novo', unidadeId: 'kg' }]]));
});

test('sem internet: avisa, guarda o que foi digitado e reenvia com o mesmo `id`; se o primeiro tinha chegado, vale ele', async () => {
  const ir = await abrirNova();
  digitar(/^Quantidade de/, '10');
  fireEvent.click(botao('João'));
  perderResposta = true;
  encomendar();
  expect(await main().findByRole('alert')).toHaveTextContent('Sem conexão');
  expect(screen.getByLabelText<HTMLInputElement>(/^Quantidade de/).value).toBe('10');
  expect(router.replace).not.toHaveBeenCalled();
  perderResposta = false;
  digitar(/^Quantidade de/, '12');
  encomendar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(RAIZ));
  expect(enviados[1][1].id).toBe(enviados[0][1].id);
  expect(gravadas.size).toBe(1);
  ir('lista');
  expect(await screen.findByText(/^O primeiro envio já tinha chegado, e o que você mudou depois não foi gravado\. Ficou: 10 Caixa de Tomate, de João\./)).toBeInTheDocument();
  expect(screen.queryByText(/^Encomenda lançada/)).toBeNull();
});

test('a recusa do fornecedor aparece no campo dele; `ID_JA_USADO` troca o `id`', async () => {
  await abrirNova();
  digitar(/^Quantidade de/, '10');
  fireEvent.click(botao('João'));
  recusar = () => recusa(409, 'FORNECEDOR_DESATIVADO', 'Este fornecedor está desativado. Reative para encomendar.', 'fornecedorId');
  encomendar();
  await waitFor(() => expect(screen.getByRole('group', { name: 'De quem' })).toHaveAccessibleDescription('Este fornecedor está desativado. Reative para encomendar.'));
  expect(screen.getByRole('group', { name: 'De quem' })).toHaveFocus();
  recusar = () => recusa(409, 'ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  encomendar();
  expect(await main().findByRole('alert')).toHaveTextContent('Não foi possível enviar.');
  recusar = null;
  encomendar();
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  expect(enviados[1][1].id).toBe(enviados[0][1].id);
  expect(enviados[2][1].id).not.toBe(enviados[0][1].id);
});

test('o aviso do já coletado hoje: só os que valem, deste fornecedor e produto, no fim da tela, e não impede', async () => {
  const lancado = (id: string, quantidade: number, fornecedor: string, motivoAnulacao: string | null = null) => ({ id, quantidade, fornecedor, lancadoEm: HOJE, meu: false, motivoAnulacao });
  coletadas = [
    { tipo: 'produto', id: 'tomate', nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', unidadeId: 'caixa', aceitaFracao: false, coletado: 14, lancamentos: [lancado('a', 6, 'João'), lancado('b', 4, 'João'), lancado('c', 9, 'João', 'x'), lancado('d', 1, 'Maria')] },
    { tipo: 'escrito', id: 'z', nome: 'Tomate', unidade: 'Caixa', conteudo: null, unidadeId: 'caixa', aceitaFracao: false, coletado: 50, lancamentos: [lancado('e', 50, 'João')] },
  ];
  await abrirNova();
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(texto()).not.toMatch(/Já foram? coletad/);
  fireEvent.click(botao('João'));
  const aviso = main().getByText('Já foram coletadas 10 deste fornecedor hoje. Elas não entram nesta encomenda.');
  expect(aviso.closest('[role=status]')).not.toBeNull();
  expect(texto().endsWith(aviso.textContent!)).toBe(true);
  fireEvent.click(botao('Buscar outro fornecedor'));
  fireEvent.click(botao('Maria'));
  expect(main().getByText('Já foi coletada 1 deste fornecedor hoje. Ela não entra nesta encomenda.')).toBeInTheDocument();
  digitar(/^Quantidade de/, '3');
  encomendar();
  await waitFor(() => expect(enviados).toHaveLength(1));
});

test('a encomenda: o que falta, quem lançou, o que chegou e o que foi anulado; encerrada, sem os botões', async () => {
  aberta = completa({ chegadas: [...completa().chegadas, { lancamentoId: 'k2', quantidade: 3, lancadoEm: '2026-12-28T12:00:00Z', lancadoPor: 'Ana', motivoAnulacao: 'Produto errado' }] });
  abrir('ver', '?id=e1');
  await screen.findByRole('heading', { level: 2, name: 'Tomate italiano, Caixa (20 kg)' });
  expect(texto()).toContain('De JoãoPedido 10. Chegou 6. Falta 4R$ 40,00 por CaixaLançada em 27/12, 18:10, por Tio');
  expect(itens()).toEqual(['6, 28/12, 08:40, Rui', '3, 28/12, 09:00, AnaAnulado: Produto errado']);
  expect(screen.getByText('3, 28/12, 09:00, Ana').tagName).toBe('S');
  expect(caminho(screen.getByRole('link', { name: 'Mudar preço' }))).toBe(`${RAIZ}preco/?encomenda=e1`);
  expect(caminho(screen.getByRole('link', { name: 'Cancelar o que falta' }))).toBe(`${RAIZ}cancelar/?encomenda=e1`);
  for (const [dados, frase] of [
    [{ situacao: 'completa', chegou: 10, aChegar: 0 }, 'Chegou tudo.'],
    [{ situacao: 'cancelada', aChegar: 0, cancelamento: { por: 'Tio', em: '2026-12-30T12:00:00Z', motivo: 'Não vai chegar' } }, 'Cancelada em 30/12, por Tio: Não vai chegar.'],
  ] as const) {
    cleanup();
    aberta = completa(dados);
    abrir('ver', '?id=e1');
    expect(await screen.findByText(frase)).toBeInTheDocument();
    expect(texto()).not.toContain('Falta');
    expect(main().queryAllByRole('link')).toEqual([]);
  }
  cleanup();
  aberta = completa({ precoCentavos: null, chegou: 0, aChegar: 10, chegadas: [] });
  abrir('ver', '?id=e1');
  expect(await screen.findByRole('link', { name: 'Pôr preço' })).toBeInTheDocument();
  expect(texto()).toContain('Sem preço');
  aberta = null;
  for (const tela of ['ver', 'preco', 'cancelar'] as const) {
    for (const busca of ['?id=x&encomenda=x', '']) {
      cleanup();
      abrir(tela, busca);
      expect(await screen.findByText('Encomenda não encontrada.')).toBeInTheDocument();
      expect(caminho(screen.getByRole('link', { name: 'Ver encomendas' }))).toBe(RAIZ);
    }
  }
});

test('a encomenda: se o texto quebra e os botões descem, o toque logo depois é ignorado', async () => {
  const [pagina, dedo] = [simularLugares(), comODedo(fireEvent)];
  try {
    aberta = completa({ chegou: 0, aChegar: 10, chegadas: [] });
    abrir('ver', '?id=e1');
    const cancelar = await screen.findByRole('link', { name: 'Cancelar o que falta' });
    expect(dedo.tocar(cancelar)).toBe(true);
    aberta = completa({ quantidade: 1000.125, chegou: 999.125, aChegar: 1 });
    await act(async () => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(texto()).toContain('Chegou 999,125'));
    expect(dedo.tocar(cancelar)).toBe(false);
    expect(dedo.soltar(cancelar, 0)).toBe(true);
  } finally {
    pagina.desfazer();
    dedo.desfazer();
  }
});

test('preço: envia o que estava na tela; se outra pessoa mudou, mostra o de agora e o digitado continua', async () => {
  aberta = completa({ precosAnteriores: [{ precoCentavos: 3800, por: 'Tio', em: '2026-12-28T12:00:00Z' }] });
  abrir('preco', '?encomenda=e1');
  await screen.findByLabelText(PRECO);
  expect(texto()).toContain('Agora: R$ 40,00 por Caixa');
  expect(texto()).toContain('Vale para o que chegar daqui em diante.');
  expect(itens()).toEqual(['Antes: R$ 38,00, até 28/12']);
  fireEvent.click(botao('Salvar'));
  expect(main().getByText('Digite o preço.')).toBeInTheDocument();
  digitar(PRECO, '42');
  aberta = completa({ precoCentavos: 4100 });
  recusar = () => recusa(409, 'PRECO_JA_MUDOU', 'Outra pessoa mudou o preço. Confira e salve de novo.', 'precoCentavos');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(texto()).toContain('Agora: R$ 41,00 por Caixa'));
  expect(main().getByText('Outra pessoa mudou o preço. Confira e salve de novo.')).toBeInTheDocument();
  expect(screen.getByLabelText<HTMLInputElement>(PRECO).value).toBe('42,00');
  recusar = null;
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${RAIZ}ver/?id=e1`));
  expect(enviados).toEqual([['/encomendas/e1/preco', { precoCentavos: 4200, vistoCentavos: 4000 }], ['/encomendas/e1/preco', { precoCentavos: 4200, vistoCentavos: 4100 }]]);
  cleanup();
  aberta = completa({ precoCentavos: null });
  abrir('preco', '?encomenda=e1');
  await screen.findByLabelText(PRECO);
  digitar(PRECO, '40');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(enviados.at(-1)).toEqual(['/encomendas/e1/preco', { precoCentavos: 4000 }]));
  fireEvent.click(screen.getByRole('link', { name: 'Voltar' }));
  expect(router.push).toHaveBeenCalledWith(`${RAIZ}ver/?id=e1`);
});

test('18: cancelar exige motivo e diz o que falta; se completar com a tela aberta, leva a ver a encomenda', async () => {
  abrir('cancelar', '?encomenda=e1');
  await screen.findByRole('group', { name: 'Motivo' });
  expect(texto()).toContain('Faltam 4 Caixa de Tomate italiano, de João.O que já chegou continua.');
  expect(main().getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(['Não vai chegar', 'Lancei errado', 'Outro motivo']);
  fireEvent.click(botao('Cancelar o que falta'));
  expect(screen.getByRole('group', { name: 'Motivo' })).toHaveAccessibleDescription('Escolha o motivo.');
  expect(enviados).toEqual([]);
  fireEvent.click(screen.getByRole('radio', { name: 'Não vai chegar' }));
  recusar = () => recusa(409, 'ENCOMENDA_COMPLETA', 'Já chegou tudo desta encomenda.');
  fireEvent.click(botao('Cancelar o que falta'));
  expect(await main().findByRole('alert')).toHaveTextContent('Já chegou tudo desta encomenda.');
  expect(caminho(screen.getByRole('link', { name: 'Ver encomenda' }))).toBe(`${RAIZ}ver/?id=e1`);
  recusar = null;
  fireEvent.click(botao('Cancelar o que falta'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${RAIZ}ver/?id=e1`));
  expect(enviados.at(-1)).toEqual(['/encomendas/e1/cancelar', { motivo: 'Não vai chegar' }]);
  for (const [situacao, frase] of [['completa', 'Já chegou tudo desta encomenda.'], ['cancelada', 'Esta encomenda foi cancelada.']] as const) {
    cleanup();
    aberta = completa({ situacao, aChegar: 0 });
    abrir('cancelar', '?encomenda=e1');
    expect(await screen.findByText(frase)).toBeInTheDocument();
    expect(caminho(screen.getByRole('link', { name: 'Ver encomenda' }))).toBe(`${RAIZ}ver/?id=e1`);
  }
});
