// @vitest-environment jsdom
// O painel do dia, a nota do funcionário, os itens aguardando e as quatro formas de resolver, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { ItemAguardando, ItemDoPedido, NotaDaLista, NotaDoDia, Painel, Produto } from '@/types/api';
import Hoje from './Hoje';
import ResolverItem from './item/ResolverItem';
import NotaDoFuncionario from './nota/NotaDoFuncionario';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const TIO = { id: '1', nome: 'Tio', papel: 'admin' };
const ITEM: ItemAguardando = {
  id: 'i1', versao: 3, nome: 'gilo', unidadeId: 'u1', unidade: 'Caixa', quantidade: 2, observacao: 'bem verde', cliente: 'Mercado do João', endereco: 'Rua 1', dataEntrega: '2026-12-28',
  notaNumero: 7, pedidoEm: '2026-12-27T18:00:00.000Z', observacaoDoPedido: 'cedo',
};
const notaDoDia = (dados: Partial<NotaDaLista>): NotaDaLista => ({
  id: 'n1', numero: 152, cliente: 'Mercado do João', endereco: 'Rua 1', dataEntrega: '2026-12-28', status: 'aberta', totalCentavos: 75000, pendencias: 0, ...dados,
});
const PAINEL: Painel = { hoje: '2026-12-28', amanha: '2026-12-29', data: '2026-12-28', notas: [], atrasadas: [], itensSemPreco: 0 };
const produto = (nome: string, dados: Partial<Produto> = {}, unidadeId = 'u1', ativa = true): Produto => ({
  id: nome, nome, categoria: null, fotoUrl: null, disponivel: true, ativo: true, versao: 1, unidades: [{ unidadeId, nome: 'x', conteudo: null, principal: true, ativa }], ...dados,
});
const PRODUTOS = [produto('Falta', { disponivel: false }), produto('Fora', { ativo: false }), produto('Jiló'), produto('Kiwi', {}, 'u2'), produto('Uva')];

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));
let aguardando: ItemAguardando[];
let painel: Painel;
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  aguardando = [ITEM];
  painel = PAINEL;
  // Como no servidor: resolvido, o item sai da lista.
  const resolvido = () => {
    aguardando = aguardando.filter((item) => item.id !== 'i1');
    return ok({ item: { id: 'i1', nome: 'x', unidade: 'Caixa', situacao: 'ok' } });
  };
  api = { 'GET /api/sessao': () => ok({ usuario: TIO }), 'GET /api/itens-aguardando': () => ok({ itens: aguardando }), 'GET /api/painel': () => ok(painel), 'GET /api/produtos': () => ok({ produtos: PRODUTOS }) };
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
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const titulos = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const cartoes = (name: string) => within(screen.getByRole('region', { name })).getAllByRole('listitem').map((li) => li.textContent!.replaceAll('\u00a0', ' '));
const enviados = () =>
  vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === 'POST').map(([url, opcoes]) => [String(url).replace('/api/itens-aguardando/i1/', ''), JSON.parse(opcoes!.body as string)]);

test('hoje do admin: aguardando e sem preço de todas as datas, atrasadas e notas do dia, cada cartão abre a Nota', async () => {
  aguardando = [ITEM, { ...ITEM, id: 'i2', nome: 'Caqui', unidade: 'Kg', quantidade: 2.5, observacao: null }];
  painel = { ...PAINEL, itensSemPreco: 8, atrasadas: [notaDoDia({ id: 'n0', numero: 9, dataEntrega: '2026-12-26' })], notas: [notaDoDia({ pendencias: 1 }), notaDoDia({ id: 'n2', numero: 153, cliente: 'Sacolão', status: 'cancelada' })] };
  abrir(<Hoje />, '/equipe/hoje/');
  await screen.findByRole('heading', { name: 'Itens aguardando (2)' });
  await screen.findByRole('heading', { name: 'Notas de segunda, 28/12 (2)' });
  expect(titulos()).toEqual(['Itens aguardando (2)', 'Itens sem preço (8)', 'Atrasadas (1)', 'Notas de segunda, 28/12 (2)']);
  for (const name of ['Itens aguardando (2)', 'Itens sem preço (8)']) expect(screen.getByRole('region', { name })).toHaveTextContent('De todas as datas.');
  expect(cartoes('Itens aguardando (2)')).toEqual(['gilo, 2 CaixaMercado do JoãoEntrega segunda, 28/12Observação: bem verde', 'Caqui, 2,5 KgMercado do JoãoEntrega segunda, 28/12']);
  expect(screen.getByRole('link', { name: /^gilo/ })).toHaveAttribute('href', expect.stringContaining('id=i1'));
  expect(cartoes('Atrasadas (1)')).toEqual(['Mercado do JoãoNota 0009Entrega sábado, 26/12Rua 1Total R$ 750,00Aberta']);
  expect(cartoes('Notas de segunda, 28/12 (2)')).toEqual(['Mercado do JoãoNota 0152Entrega segunda, 28/12Rua 1Total até agora R$ 750,00Aberta1 pendência', 'SacolãoNota 0153Entrega segunda, 28/12Rua 1Total R$ 750,00Cancelada']);
  expect(screen.getByRole('link', { name: 'Ver preços do dia' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/mais\/precos\/?$/));
  expect(screen.getByRole('link', { name: /Nota 0152/ })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/notas\/ver\/?\?id=n1$/));
  expect(screen.getByLabelText('Data da entrega')).toHaveValue('2026-12-28');
  expect(screen.getByRole('link', { name: 'Criar pedido para o cliente' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/hoje\/pedir\/?$/));
});

test('hoje vazio, e a falha de uma parte não esconde a outra', async () => {
  aguardando = [];
  abrir(<Hoje />, '/equipe/hoje/');
  await screen.findByText('Nenhum item aguardando.');
  await screen.findByText('Nenhuma nota para este dia.');
  expect(texto()).toBe('Data da entregaItens aguardandoDe todas as datas.Nenhum item aguardando.Itens sem preçoDe todas as datas.Nenhum item sem preço.Notas de segunda, 28/12Nenhuma nota para este dia.');
  cleanup();
  aguardando = [ITEM];
  api['GET /api/painel'] = semRede;
  abrir(<Hoje />, '/equipe/hoje/');
  expect(await screen.findByRole('link', { name: /^gilo/ })).toBeInTheDocument();
  api['GET /api/painel'] = () => ok(painel);
  fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
  expect(await screen.findByText('Nenhuma nota para este dia.')).toBeInTheDocument();
  cleanup();
  api['GET /api/itens-aguardando'] = semRede;
  abrir(<Hoje />, '/equipe/hoje/');
  expect(await screen.findByText('Nenhuma nota para este dia.')).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
});

test('admin escolhe outra data, ela continua ao voltar para a tela, e "Voltar para hoje" some com o foco no campo', async () => {
  api['GET /api/painel?data=2027-01-05'] = () => ok({ ...painel, data: '2027-01-05', itensSemPreco: 8 });
  const { rerender } = abrir(<Hoje />, '/equipe/hoje/');
  await screen.findByRole('heading', { name: 'Notas de segunda, 28/12' });
  const campo = () => screen.getByLabelText('Data da entrega');
  expect(screen.queryByRole('button', { name: 'Voltar para hoje' })).toBeNull();
  mudar(campo(), '2027-01-05');
  expect(await screen.findByRole('heading', { name: 'Notas de terça, 05/01' })).toBeInTheDocument();
  // As pendências continuam: são de todas as datas.
  expect(titulos()).toEqual(['Itens aguardando (1)', 'Itens sem preço (8)', 'Notas de terça, 05/01']);
  rerender(<Area><p>outra tela</p></Area>);
  rerender(<Area><Hoje /></Area>);
  expect(campo()).toHaveValue('2027-01-05');
  fireEvent.click(screen.getByRole('button', { name: 'Voltar para hoje' }));
  await waitFor(() => expect(campo()).toHaveFocus());
  expect(await screen.findByRole('heading', { name: 'Notas de segunda, 28/12' })).toBeInTheDocument();
  expect(campo()).toHaveValue('2026-12-28');
  expect(screen.queryByRole('button', { name: 'Voltar para hoje' })).toBeNull();
  // Escolher o próprio dia de hoje é o mesmo que não escolher.
  vi.mocked(fetch).mockClear();
  mudar(campo(), '2026-12-28');
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('data='))).toEqual([]);
});

describe('funcionário', () => {
  const buscados = () => vi.mocked(fetch).mock.calls.map(([url]) => String(url));
  beforeEach(() => {
    api['GET /api/sessao'] = () => ok({ usuario: { ...TIO, papel: 'funcionario' } });
    painel = { hoje: '2026-12-28', amanha: '2026-12-29', data: '2026-12-28', notas: [notaDoDia({})], atrasadas: [notaDoDia({ id: 'n0', numero: 9, status: 'em_rota' })] };
    api['GET /api/painel?data=2026-12-29'] = () => ok({ ...painel, data: '2026-12-29', notas: [], atrasadas: [] });
  });

  test('hoje ou amanhã, sem as pendências do admin, e o cartão abre a nota só de ver', async () => {
    abrir(<Hoje />, '/equipe/hoje/');
    await screen.findByRole('heading', { name: 'Notas de segunda, 28/12 (1)' });
    expect(titulos()).toEqual(['Atrasadas (1)', 'Notas de segunda, 28/12 (1)']);
    expect(screen.getByRole('link', { name: /Nota 0152/ })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/hoje\/nota\/?\?id=n1$/));
    const campo = screen.getByLabelText('Data da entrega');
    expect(within(campo).getAllByRole('option').map((o) => o.textContent)).toEqual(['Hoje, segunda, 28/12', 'Amanhã, terça, 29/12']);
    mudar(campo, '2026-12-29');
    expect(await screen.findByRole('heading', { name: 'Notas de terça, 29/12' })).toBeInTheDocument();
    expect(campo).toHaveValue('2026-12-29');
    expect(buscados()).not.toContain('/api/itens-aguardando');
  });

  test('a data escolhida vira hoje à meia-noite e, no dia seguinte, volta para hoje sozinha', async () => {
    abrir(<Hoje />, '/equipe/hoje/');
    await screen.findByRole('option', { name: 'Amanhã, terça, 29/12' });
    const campo = screen.getByLabelText('Data da entrega');
    mudar(campo, '2026-12-29');
    await screen.findByRole('heading', { name: 'Notas de terça, 29/12' });
    api['GET /api/painel?data=2026-12-29'] = () => ok({ ...painel, hoje: '2026-12-29', amanha: '2026-12-30', data: '2026-12-29' });
    fireEvent(window, new Event('visibilitychange'));
    await screen.findByRole('option', { name: 'Hoje, terça, 29/12' });
    expect(campo).toHaveValue('');
    api['GET /api/painel?data=2026-12-29'] = () => recusa(400, 'DATA_INVALIDA', 'Escolha hoje ou amanhã.', 'data');
    painel = { ...painel, hoje: '2026-12-30', amanha: '2026-12-31', data: '2026-12-30' };
    fireEvent(window, new Event('visibilitychange'));
    expect(await screen.findByRole('heading', { name: 'Notas de quarta, 30/12 (1)' })).toBeInTheDocument();
    expect(campo).toHaveValue('');
    expect(texto()).not.toContain('Escolha hoje ou amanhã.');
  });

  test('sem internet ao abrir: a escolha da data continua na tela', async () => {
    api['GET /api/painel'] = semRede;
    abrir(<Hoje />, '/equipe/hoje/');
    await screen.findByRole('button', { name: 'Tentar de novo' });
    expect(within(screen.getByLabelText('Data da entrega')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Hoje']);
  });

  test('nota: pedidos, itens e mudanças sem dizer quem, total, e nenhum botão', async () => {
    const tomate: ItemDoPedido = {
      id: 'i1', produtoUnidadeId: 'cx', nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', aceitaFracao: false, quantidadePedida: 10, quantidade: 5, precoCentavos: 7500, subtotalCentavos: 37500,
      situacao: 'ok', nomeDigitado: null, observacao: null, motivoDaRecusa: null, editado: true,
      mudancas: [{ qtdAntes: 10, qtdDepois: 5, precoAntesCentavos: 7500, precoDepoisCentavos: 7500, motivo: 'Faltou', em: '2026-12-27T19:00:00.000Z' }],
    };
    const gilo: ItemDoPedido = { ...tomate, id: 'i2', produtoUnidadeId: null, nome: 'gilo', conteudo: null, quantidade: 2, precoCentavos: null, subtotalCentavos: null, situacao: 'aguardando', nomeDigitado: 'gilo', mudancas: [] };
    const pedido = { id: 'p1', criadoEm: '2026-12-27T18:00:00.000Z', status: 'enviado' as const, observacao: 'cedo', itens: [gilo, tomate] };
    const nota: NotaDoDia = { ...notaDoDia({ totalCentavos: 37500, pendencias: 1 }), motivoCancelamento: null, semItens: false, pedidos: [pedido, { ...pedido, id: 'p2', status: 'cancelado', observacao: null, itens: [gilo] }] };
    api['GET /api/painel/notas/n1'] = () => ok({ nota });
    abrir(<NotaDoFuncionario />, '/equipe/hoje/nota/?id=n1');
    await screen.findByRole('heading', { name: 'Nota 0152' });
    expect(texto()).toBe(
      'AbertaNota 0152Mercado do JoãoEntrega segunda, 28/12Rua 1Pedido de 27/12, 15:00Observação: cedogiloCaixa: 2Aguardando confirmaçãoTomateCaixa (20 kg): 5 × R$ 75,00R$ 375,00Pedido: 10. Ficou: 5.' +
        'De 10 para 5. Motivo: Faltou. 27/12, 16:00Pedido de 27/12, 15:00CanceladogiloCaixa: 2Total até agora R$ 375,001 item com preço a confirmarControle interno, sem valor fiscal'
    );
    const main = within(screen.getByRole('main'));
    expect([...main.queryAllByRole('link'), ...main.queryAllByRole('button')]).toEqual([]);
    expect(buscados()).not.toContain('/api/notas/n1');
    api['GET /api/painel/notas/n1'] = () => recusa(404, 'NOTA_NAO_ENCONTRADA', 'Nota não encontrada.');
    for (const endereco of ['?id=n1', '']) {
      cleanup();
      abrir(<NotaDoFuncionario />, `/equipe/hoje/nota/${endereco}`);
      expect(await screen.findByText('Nota não encontrada.')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Voltar para Hoje' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/hoje\/?$/));
    }
  });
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
