// @vitest-environment jsdom
// Itens aguardando e as quatro formas de resolver, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { ItemAguardando, Produto } from '@/types/api';
import Hoje from './Hoje';
import ResolverItem from './item/ResolverItem';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const TIO = { id: '1', nome: 'Tio', papel: 'admin' };
const ITEM: ItemAguardando = {
  id: 'i1', versao: 3, nome: 'gilo', unidadeId: 'u1', unidade: 'Caixa', quantidade: 2, observacao: 'bem verde', cliente: 'Mercado do João', endereco: 'Rua 1', dataEntrega: '2026-12-28',
  notaNumero: 7, pedidoEm: '2026-12-27T18:00:00.000Z', observacaoDoPedido: 'cedo',
};
const produto = (nome: string, dados: Partial<Produto> = {}, unidadeId = 'u1', ativa = true): Produto => ({
  id: nome, nome, categoria: null, fotoUrl: null, disponivel: true, ativo: true, versao: 1, unidades: [{ unidadeId, nome: 'x', conteudo: null, principal: true, ativa }], ...dados,
});
const PRODUTOS = [produto('Falta', { disponivel: false }), produto('Fora', { ativo: false }), produto('Jiló'), produto('Kiwi', {}, 'u2'), produto('Uva')];

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));
let aguardando: ItemAguardando[];
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  aguardando = [ITEM];
  // Como no servidor: resolvido, o item sai da lista.
  const resolvido = () => {
    aguardando = aguardando.filter((item) => item.id !== 'i1');
    return ok({ item: { id: 'i1', nome: 'x', unidade: 'Caixa', situacao: 'ok' } });
  };
  api = { 'GET /api/sessao': () => ok({ usuario: TIO }), 'GET /api/itens-aguardando': () => ok({ itens: aguardando }), 'GET /api/produtos': () => ok({ produtos: PRODUTOS }) };
  for (const forma of ['ligar', 'cadastrar', 'aceitar', 'recusar']) api[`POST /api/itens-aguardando/i1/${forma}`] = resolvido;
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method }: RequestInit) => api[`${method} ${url}`]()));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function abrir(conteudo: React.ReactNode, endereco: string) {
  window.history.replaceState(null, '', endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const abrirItem = async () => {
  const tela = abrir(<ResolverItem />, '/equipe/hoje/item/?id=i1');
  await screen.findByRole('button', { name: 'Salvar' });
  return tela;
};
const escolher = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const salvar = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
const mudar = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const texto = () => screen.getByRole('main').textContent;
const enviados = () =>
  vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === 'POST').map(([url, opcoes]) => [String(url).replace('/api/itens-aguardando/i1/', ''), JSON.parse(opcoes!.body as string)]);

test('hoje: um cartão por item, nenhum, falha, e o funcionário continua em construção', async () => {
  aguardando = [ITEM, { ...ITEM, id: 'i2', nome: 'Caqui', unidade: 'Kg', quantidade: 2.5, observacao: null }];
  abrir(<Hoje />, '/equipe/hoje/');
  expect(await screen.findByRole('heading', { name: 'Itens aguardando (2)' })).toBeInTheDocument();
  const links = within(screen.getByRole('main')).getAllByRole('link');
  expect(links.map((a) => a.textContent)).toEqual(['gilo, 2 CaixaMercado do JoãoEntrega segunda, 28/12Observação: bem verde', 'Caqui, 2,5 KgMercado do JoãoEntrega segunda, 28/12']);
  expect(links[0]).toHaveAttribute('href', expect.stringContaining('id=i1'));
  cleanup();
  aguardando = [];
  abrir(<Hoje />, '/equipe/hoje/');
  await screen.findByText('Nenhum item aguardando.');
  expect(texto()).toBe('Itens aguardandoNenhum item aguardando.As notas do dia ainda não estão prontas.');
  cleanup();
  api['GET /api/itens-aguardando'] = semRede;
  abrir(<Hoje />, '/equipe/hoje/');
  expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  cleanup();
  vi.mocked(fetch).mockClear();
  api['GET /api/sessao'] = () => ok({ usuario: { ...TIO, papel: 'funcionario' } });
  abrir(<Hoje />, '/equipe/hoje/');
  expect(await screen.findByText('Em construção')).toBeInTheDocument();
  expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).not.toContain('/api/itens-aguardando');
});

test('resolver: mostra o que foi pedido e não escolhe nada sozinho', async () => {
  await abrirItem();
  expect(texto()).toContain('gilo2 CaixaObservação: bem verdeMercado do JoãoEntrega segunda, 28/12Rua 1Nota 0007, pedido em 27/12, 15:00Observação do pedido: cedo');
  expect(screen.getAllByRole('radio').map((r) => (r as HTMLInputElement).checked)).toEqual([false, false, false, false]);
  salvar();
  const grupo = screen.getByRole('group', { name: 'O que fazer?' });
  await waitFor(() => expect(grupo).toHaveFocus());
  expect(grupo).toHaveAccessibleDescription('Escolha o que fazer.');
  expect(enviados()).toEqual([]);
});

test('ligar: só os disponíveis com a unidade; sem escolher, não envia; o erro do produto fica no campo', async () => {
  await abrirItem();
  escolher('Ligar a um produto do catálogo');
  const campo = await screen.findByLabelText('Produto');
  expect(within(campo).getAllByRole('option').map((o) => o.textContent)).toEqual(['Escolha o produto', 'Jiló', 'Uva']);
  expect(campo).toHaveAccessibleDescription('Só aparecem produtos disponíveis na unidade Caixa.');
  salvar();
  await waitFor(() => expect(campo).toHaveFocus());
  expect(campo).toHaveAccessibleDescription(/^Escolha o produto\./);
  const certo = api['POST /api/itens-aguardando/i1/ligar'];
  api['POST /api/itens-aguardando/i1/ligar'] = () => recusa(409, 'PRODUTO_INDISPONIVEL', 'Jiló está em falta ou desativado.', 'produtoId');
  mudar(campo, 'Jiló');
  salvar();
  await waitFor(() => expect(campo).toHaveAccessibleDescription(/^Jiló está em falta ou desativado\./));
  await waitFor(() => expect(campo).toHaveFocus());
  expect(campo).toHaveValue('Jiló');
  // Em outra opção, o erro da anterior não aparece.
  escolher('Recusar');
  expect(texto()).not.toContain('está em falta');
  escolher('Ligar a um produto do catálogo');
  api['POST /api/itens-aguardando/i1/ligar'] = certo;
  salvar();
  salvar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/hoje/'));
  expect(enviados()).toEqual(Array(2).fill(['ligar', { versao: 3, produtoId: 'Jiló' }]));
});

test('ligar sem nenhum produto que sirva explica e não envia', async () => {
  api['GET /api/produtos'] = () => ok({ produtos: PRODUTOS.slice(0, 2) });
  await abrirItem();
  escolher('Ligar a um produto do catálogo');
  expect(await screen.findByText('Nenhum produto disponível nesta unidade.')).toBeInTheDocument();
  salvar();
  await waitFor(() => expect(screen.getByRole('group', { name: 'O que fazer?' })).toHaveFocus());
  expect(enviados()).toEqual([]);
});

test('cadastrar, aceitar e recusar mandam só os próprios campos; o motivo vazio é recusado no campo', async () => {
  const { rerender } = await abrirItem();
  escolher('Cadastrar no catálogo');
  const nome = screen.getByLabelText('Nome do produto');
  expect(nome).toHaveValue('gilo');
  expect(nome).toHaveAccessibleDescription('Entra na unidade Caixa. Foto e categoria você coloca depois, em Produtos.');
  mudar(nome, 'Jiló');
  api['POST /api/itens-aguardando/i1/recusar'] = () => recusa(400, 'CAMPO_OBRIGATORIO', 'Preencha este campo.', 'motivo');
  escolher('Recusar');
  salvar();
  const motivo = screen.getByLabelText('Motivo');
  await waitFor(() => expect(motivo).toHaveAccessibleDescription('Preencha este campo. O cliente vai ver este texto.'));
  await waitFor(() => expect(motivo).toHaveFocus());
  expect(screen.getByRole('radio', { name: 'Aceitar só desta vez' })).toHaveAccessibleDescription('Não entra no catálogo.');
  // Trocar de opção não apaga o que foi escrito.
  escolher('Cadastrar no catálogo');
  expect(screen.getByLabelText('Nome do produto')).toHaveValue('Jiló');
  salvar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/hoje/'));
  window.history.replaceState(null, '', '/equipe/hoje/');
  rerender(<Area><Hoje /></Area>);
  expect(await screen.findByText('Item resolvido.')).toBeInTheDocument();
  expect(await screen.findByText('Nenhum item aguardando.')).toBeInTheDocument();
  cleanup();
  aguardando = [ITEM];
  await abrirItem();
  escolher('Aceitar só desta vez');
  salvar();
  await waitFor(() => expect(enviados()).toEqual([['recusar', { versao: 3, motivo: '' }], ['cadastrar', { versao: 3, nome: 'Jiló' }], ['aceitar', { versao: 3 }]]));
});

test('o cliente mudou o pedido: "Ver como ficou" traz o novo; item que saiu ou não existe mostra a saída', async () => {
  await abrirItem();
  escolher('Recusar');
  mudar(screen.getByLabelText('Motivo'), 'acabou');
  api['POST /api/itens-aguardando/i1/recusar'] = () => recusa(409, 'PEDIDO_MUDOU', 'Este pedido mudou depois que você abriu. Veja como ficou antes de salvar.');
  salvar();
  expect(await screen.findByText(/^Este pedido mudou/)).toBeInTheDocument();
  expect(screen.getByLabelText('Motivo')).toHaveValue('acabou');
  aguardando = [{ ...ITEM, versao: 4, quantidade: 9 }];
  fireEvent.click(screen.getByRole('button', { name: 'Ver como ficou' }));
  expect(await screen.findByText('9 Caixa')).toBeInTheDocument();
  escolher('Aceitar só desta vez');
  salvar();
  await waitFor(() => expect(enviados().at(-1)).toEqual(['aceitar', { versao: 4 }]));
  for (const endereco of ['?id=i1', '']) {
    cleanup();
    aguardando = [];
    abrir(<ResolverItem />, `/equipe/hoje/item/${endereco}`);
    expect(await screen.findByText('Este item já foi resolvido ou saiu do pedido.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver itens aguardando' })).toHaveAttribute('href', expect.stringContaining('/equipe/hoje'));
  }
});
