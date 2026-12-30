// @vitest-environment jsdom
// A equipe pedindo para um cliente, dentro da moldura e com uma API falsa. As telas são as do cliente: aqui só o que muda.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Conta from '@/app/(dentro)/conta/Conta';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { abrirDoZero } from '@/lib/navegar';
import type { CatalogoDoCliente, PedidoDaEquipe } from '@/types/api';
import CatalogoDoClienteEscolhido from './catalogo/CatalogoDoCliente';
import CriarPedido from './CriarPedido';
import EscreverPara from './escrever/EscreverPara';
import RevisarPara from './revisar/RevisarPara';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const ANA = { id: 'f', nome: 'Ana', papel: 'funcionario' };
const TIO = { id: 'f', nome: 'Tio', papel: 'admin' };
const CLIENTES = [{ id: 'c1', nome: 'Mercado do João' }, { id: 'c2', nome: 'Sacolão' }];
const catalogoDe = (i: number, precoCentavos: number): CatalogoDoCliente => ({
  cliente: CLIENTES[i],
  produtos: [
    { id: 't', nome: 'Tomate', categoria: 'Legumes', fotoUrl: null, disponivel: true, unidades: [{ produtoUnidadeId: 'cx', nome: 'Caixa', conteudo: '20 kg', aceitaFracao: false, precoCentavos }] },
    { id: 'r', nome: 'Rúcula', categoria: 'Folhas', fotoUrl: null, disponivel: true, unidades: [{ produtoUnidadeId: 'ru', nome: 'Molho', conteudo: null, aceitaFracao: false, precoCentavos: null }] },
  ],
});
const OPCOES = {
  datas: [{ data: '2026-12-31' }, { data: '2027-01-01' }, { data: '2027-01-02' }],
  enderecos: [{ id: 'e1', descricao: 'Rua 1', referencia: null }],
};
const CRIADO: PedidoDaEquipe = { pedidoId: 'p1', notaId: 'n1', notaNumero: 152, dataEntrega: '2026-12-31', reabriu: false, repetido: false };

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  api = {
    'GET /api/sessao': () => ok({ usuario: ANA }), 'GET /api/pedir-para': () => ok({ clientes: CLIENTES }),
    'GET /api/pedir-para/c1/catalogo': () => ok(catalogoDe(0, 6000)), 'GET /api/pedir-para/c2/catalogo': () => ok(catalogoDe(1, 7500)),
    'GET /api/pedir-para/c1/opcoes-de-entrega': () => ok(OPCOES), 'GET /api/pedir-para/c2/opcoes-de-entrega': () => ok(OPCOES),
    'GET /api/catalogo/unidades': () => ok({ unidades: [{ id: 'u1', nome: 'Caixa', aceitaFracao: false }] }),
    'POST /api/pedir-para/c1/pedidos': () => ok(CRIADO),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method }: RequestInit) => api[`${method} ${url}`]()));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const PEDIR = '/equipe/hoje/pedir/';
const naMoldura = (conteudo: React.ReactNode) => <Area>{conteudo}</Area>;
function abrir(conteudo: React.ReactNode, endereco: string) {
  window.history.replaceState(null, '', endereco);
  const { rerender } = render(naMoldura(conteudo), { wrapper: QueryProvider });
  // Troca de tela sem recarregar: a memória continua.
  return (outro: React.ReactNode, novo: string) => {
    window.history.replaceState(null, '', novo);
    rerender(naMoldura(outro));
  };
}
const abrirCatalogo = async (id = 'c1') => {
  const irPara = abrir(<CatalogoDoClienteEscolhido />, `${PEDIR}catalogo/?id=${id}`);
  await screen.findByText('Rúcula');
  return irPara;
};
const item = (produtoUnidadeId = 'cx', quantidade = 2) => ({ produtoUnidadeId, quantidade, nome: 'Tomate', unidade: 'Caixa' });
const BASE = { id: 'r1', dataEntrega: null, enderecoId: null, observacao: '', itens: [item()], digitados: [], tentado: false, mudou: false };
const guardar = (cliente = 'c1', dados: object = {}, usuarioId = 'f') =>
  localStorage.setItem(`rascunho:${cliente}`, JSON.stringify({ usuarioId, em: Date.now(), valor: { ...BASE, ...dados } }));
const salvo = (cliente = 'c1') => JSON.parse(localStorage.getItem(`rascunho:${cliente}`) ?? 'null');
async function revisar(dados?: object) {
  guardar('c1', dados);
  const irPara = abrir(<RevisarPara />, `${PEDIR}revisar/?cliente=c1`);
  await screen.findByRole('button', { name: 'Enviar pedido' });
  return irPara;
}
async function escolherData(value = '2026-12-31') {
  fireEvent.change(screen.getByLabelText('Data da entrega'), { target: { value } });
  // O rascunho avisa a tela logo depois, e não na hora.
  await waitFor(() => expect(screen.getByLabelText('Data da entrega')).toHaveValue(value));
}
const enviar = () => fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));
const enviados = () => vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === 'POST').map(([url, opcoes]) => [url, JSON.parse(opcoes!.body as string)]);
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const campo = (nome: string) => screen.getByLabelText(`Quantidade de ${nome}`);

test('para qual cliente: busca, "Pedido começado" só no da própria pessoa, e as listas vazias', async () => {
  guardar('c2');
  guardar('c1', {}, 'outra');
  abrir(<CriarPedido />, PEDIR);
  await screen.findByText('Para qual cliente?');
  const cartoes = () => within(screen.getByRole('main')).queryAllByRole('link').map((a) => a.textContent);
  expect(cartoes()).toEqual(['Mercado do João', 'SacolãoPedido começado']);
  expect(screen.getByRole('link', { name: 'Mercado do João' })).toHaveAttribute('href', expect.stringMatching(/pedir\/catalogo\/?\?id=c1$/));
  const buscar = (value: string) => fireEvent.change(screen.getByLabelText('Buscar cliente'), { target: { value } });
  buscar('joao');
  expect(cartoes()).toEqual(['Mercado do João']);
  buscar('xis ');
  expect(screen.getByText('Nenhum cliente encontrado para “xis”.')).toBeInTheDocument();
  cleanup();
  api['GET /api/pedir-para'] = () => ok({ clientes: [] });
  abrir(<CriarPedido />, PEDIR);
  expect(await screen.findByText('Nenhum cliente ativo.')).toBeInTheDocument();
});

test('do catálogo ao escrito à mão: diz de quem é, usa o preço dele, e nada do catálogo fica no aparelho', async () => {
  const irPara = await abrirCatalogo();
  expect(texto()).toMatch(/^Pedido para Mercado do João/);
  expect(texto()).toContain('R$ 60,00');
  fireEvent.click(screen.getByRole('button', { name: 'Aumentar Tomate, Caixa' }));
  expect(await screen.findByRole('link', { name: 'Revisar pedido (1 item)' })).toHaveAttribute('href', expect.stringMatching(/revisar\/?\?cliente=c1$/));
  expect(screen.getByRole('link', { name: 'Não encontrei o produto' })).toHaveAttribute('href', expect.stringMatching(/escrever\/?\?cliente=c1$/));
  fireEvent.change(screen.getByLabelText('Buscar produto'), { target: { value: 'gilo' } });
  irPara(<EscreverPara />, `${PEDIR}escrever/?cliente=c1`);
  expect(await screen.findByLabelText('Nome do produto')).toHaveValue('gilo');
  expect(screen.getByText('Pedido para Mercado do João')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'u1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Colocar no pedido' }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/hoje/pedir/catalogo/?id=c1'));
  expect(salvo().valor).toMatchObject({ itens: [{ produtoUnidadeId: 'cx', quantidade: 1 }], digitados: [{ nome: 'gilo' }] });
  irPara(<CatalogoDoClienteEscolhido />, `${PEDIR}catalogo/?id=c1`);
  expect(await screen.findByText('gilo entrou no pedido.')).toBeInTheDocument();
  expect(Object.keys(localStorage).sort()).toEqual(['quem-entrou', 'rascunho:c1']);
});

test('dois clientes não se misturam: nem itens, nem quantidade errada, nem busca, nem categoria', async () => {
  guardar('c1');
  guardar('c2', { id: 'r2', itens: [item('cx', 7)] });
  const irPara = await abrirCatalogo('c1');
  fireEvent.change(campo('Tomate, Caixa'), { target: { value: '2,5' } });
  fireEvent.blur(campo('Tomate, Caixa'));
  await waitFor(() => expect(campo('Tomate, Caixa')).toBeInvalid());
  fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'Legumes' } });
  fireEvent.change(screen.getByLabelText('Buscar produto'), { target: { value: 'tom' } });

  irPara(<CatalogoDoClienteEscolhido />, `${PEDIR}catalogo/?id=c2`);
  await screen.findByText('Pedido para Sacolão');
  expect(campo('Tomate, Caixa')).toHaveValue('7');
  expect(campo('Tomate, Caixa')).toBeValid();
  expect(texto()).toContain('R$ 75,00');
  expect([screen.getByLabelText('Buscar produto'), screen.getByLabelText('Categoria')].map((el) => (el as HTMLInputElement).value)).toEqual(['', '']);

  irPara(<CatalogoDoClienteEscolhido />, `${PEDIR}catalogo/?id=c1`);
  await screen.findByText('Pedido para Mercado do João');
  expect(campo('Tomate, Caixa')).toHaveValue('2,5');
  expect(screen.getByLabelText('Buscar produto')).toHaveValue('tom');
  expect([salvo('c1').valor.itens[0].quantidade, salvo('c2').valor.itens[0].quantidade]).toEqual([2, 7]);
});

test('revisar: a data começa vazia, sem "Peça até", o único endereço já vem, e o funcionário é avisado antes de enviar', async () => {
  await revisar({ observacao: 'Cedo' });
  expect(screen.getByLabelText('Data da entrega')).toHaveDisplayValue('Escolha a data');
  await waitFor(() => expect(screen.getByLabelText('Endereço')).toHaveDisplayValue('Rua 1'));
  expect(texto()).toContain('Depois de enviar, só o admin pode mudar.');
  enviar();
  expect(await screen.findByText('Escolha a data.')).toBeInTheDocument();
  expect(screen.getByLabelText('Data da entrega')).toHaveFocus();
  expect(enviados()).toEqual([]);
  await escolherData();
  await waitFor(() => expect(screen.getByLabelText('Data da entrega')).toHaveDisplayValue('quinta, 31/12'));
  expect(texto()).not.toContain('Peça até');
  enviar();
  enviar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/hoje/'));
  expect(enviados()).toEqual([
    ['/api/pedir-para/c1/pedidos', { id: 'r1', dataEntrega: '2026-12-31', enderecoId: 'e1', observacao: 'Cedo', itens: [{ produtoUnidadeId: 'cx', quantidade: 2, precoCentavos: 6000 }] }],
  ]);
  expect(salvo()).toBeNull();
});

test.each([
  ['funcionário, para hoje', ANA, {}, '/equipe/hoje/', 'Pedido criado na nota 0152.'],
  ['funcionário, para amanhã', ANA, { dataEntrega: '2027-01-01' }, '/equipe/hoje/', 'Pedido criado na nota 0152.'],
  ['funcionário, para depois', ANA, { dataEntrega: '2027-01-02' }, '/equipe/hoje/', 'Pedido criado na nota 0152, para sábado, 02/01. Ela aparece aqui na véspera.'],
  ['funcionário, em nota confirmada', ANA, { reabriu: true }, '/equipe/hoje/', 'Pedido criado. A nota 0152 estava confirmada e voltou para aberta.'],
  ['funcionário, em nota confirmada de depois', ANA, { reabriu: true, dataEntrega: '2027-01-02' }, '/equipe/hoje/', 'Pedido criado. A nota 0152 estava confirmada e voltou para aberta. Ela aparece aqui na véspera.'],
  ['admin, para depois', TIO, { dataEntrega: '2027-01-02' }, '/equipe/pedidos/', 'Pedido criado na nota 0152.'],
  ['admin, em nota confirmada', TIO, { reabriu: true }, '/equipe/pedidos/', 'Pedido criado. A nota 0152 estava confirmada e voltou para aberta.'],
])('enviou, %s: vai para a tela certa, com o aviso', async (_nome, usuario, dados, destino, aviso) => {
  api['GET /api/sessao'] = () => ok({ usuario });
  const criado = { ...CRIADO, ...dados };
  api['POST /api/pedir-para/c1/pedidos'] = () => ok(criado);
  const irPara = await revisar();
  await escolherData(criado.dataEntrega);
  expect(screen.queryByText('Depois de enviar, só o admin pode mudar.') === null).toBe(usuario === TIO);
  enviar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(destino));
  irPara(<p>chegou</p>, destino);
  expect(await screen.findByText(aviso)).toBeInTheDocument();
});

test('sem endereço: não há o que enviar, e só o admin tem o atalho para o cliente', async () => {
  api['GET /api/pedir-para/c1/opcoes-de-entrega'] = () => ok({ ...OPCOES, enderecos: [] });
  for (const usuario of [ANA, TIO]) {
    api['GET /api/sessao'] = () => ok({ usuario });
    guardar();
    abrir(<RevisarPara />, `${PEDIR}revisar/?cliente=c1`);
    expect(await screen.findByText('Este cliente não tem endereço ativo.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar pedido' })).toBeNull();
    const atalho = screen.queryByRole('link', { name: 'Ver cliente' });
    if (usuario === TIO) expect(atalho).toHaveAttribute('href', expect.stringMatching(/clientes\/ver\/?\?id=c1$/));
    else expect(atalho).toBeNull();
    cleanup();
  }
});

test('falhou: o pedido fica; na resposta perdida o id é o mesmo, e o que já tinha ido sem as mudanças é avisado', async () => {
  api['POST /api/pedir-para/c1/pedidos'] = semRede;
  await revisar({ dataEntrega: '2026-12-31', enderecoId: 'e1' });
  enviar();
  expect(await screen.findByText('O pedido continua salvo neste aparelho.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Aumentar Tomate, Caixa' }));
  await waitFor(() => expect(salvo().valor).toMatchObject({ tentado: true, mudou: true }));
  api['POST /api/pedir-para/c1/pedidos'] = () => ok({ ...CRIADO, repetido: true });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeEnabled());
  enviar();
  expect(await screen.findByText('O pedido para Mercado do João já tinha sido enviado, sem as últimas mudanças. Peça ao admin para conferir a nota 0152.')).toBeInTheDocument();
  expect(enviados().map(([, corpo]) => corpo.id)).toEqual(['r1', 'r1']);
});

test('quem já está no pedido de outro cliente é avisado de qual foi enviado, de qual falhou e da nota que reabriu', async () => {
  const JOAO = 'O pedido para Mercado do João';
  for (const [responder, mensagem] of [
    [() => ok(CRIADO), `${JOAO} foi enviado.`],
    [() => ok({ ...CRIADO, reabriu: true }), `${JOAO} foi enviado. A nota 0152 estava confirmada e voltou para aberta.`],
    [() => recusa(409, 'PRECO_MUDOU', 'O preço mudou: Tomate.'), `${JOAO} não foi enviado. O preço mudou: Tomate.`],
    [semRede, `Sem resposta do sistema. ${JOAO} pode não ter sido enviado. Confira na lista.`],
  ] as const) {
    let soltar!: () => void;
    const espera = new Promise<void>((pronto) => (soltar = pronto));
    api['POST /api/pedir-para/c1/pedidos'] = () => espera.then(responder);
    guardar('c2');
    const irPara = await revisar({ dataEntrega: '2026-12-31', enderecoId: 'e1' });
    enviar();
    await waitFor(() => expect(enviados().length).toBeGreaterThan(0));
    irPara(<RevisarPara />, `${PEDIR}revisar/?cliente=c2`);
    expect(await screen.findByText('Pedido para Sacolão')).toBeInTheDocument();
    soltar();
    expect(await screen.findByText(mensagem)).toBeInTheDocument();
    expect(salvo('c2').valor.itens).toHaveLength(1);
    expect(router.replace).not.toHaveBeenCalled();
    cleanup();
    localStorage.clear();
    vi.mocked(fetch).mockClear();
  }
});

test('cliente desativado: ao enviar, a mensagem aparece e o pedido fica; ao abrir, mostra a saída', async () => {
  const inativo = () => recusa(409, 'CLIENTE_INATIVO', 'Este cliente está desativado. Reative o cadastro para pedir.');
  api['POST /api/pedir-para/c1/pedidos'] = inativo;
  await revisar({ dataEntrega: '2026-12-31', enderecoId: 'e1' });
  enviar();
  expect(await screen.findByRole('alert')).toHaveTextContent('Este cliente está desativado. Reative o cadastro para pedir.');
  // Nada foi gravado: mudar agora não é mudar depois de enviado.
  await waitFor(() => expect(salvo().valor).toMatchObject({ tentado: false, mudou: false }));
  cleanup();
  api['GET /api/pedir-para/c1/catalogo'] = inativo;
  api['GET /api/pedir-para/x/catalogo'] = () => recusa(404, 'CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
  for (const [endereco, mensagem] of [['?id=c1', /está desativado/], ['?id=x', 'Cliente não encontrado.'], ['', 'Cliente não encontrado.']] as const) {
    abrir(<CatalogoDoClienteEscolhido />, `${PEDIR}catalogo/${endereco}`);
    expect(await screen.findByText(mensagem)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Escolher outro cliente' })).toHaveAttribute('href', expect.stringMatching(/hoje\/pedir\/?$/));
    cleanup();
  }
});

test('data que passou com a tela aberta: pede outra, sem falar de horário', async () => {
  await revisar({ dataEntrega: '2026-12-30', enderecoId: 'e1' });
  expect(await screen.findByText('O dia 30/12 já passou. Escolha outra data.')).toBeInTheDocument();
});

test('sair: um ou vários pedidos em montagem têm o texto certo, seguem a outra aba e somem todos', async () => {
  guardar('c1');
  abrir(<Conta />, '/conta/');
  expect(await screen.findByText('Ao sair, o pedido que você está montando será apagado.')).toBeInTheDocument();
  guardar('c2');
  fireEvent(window, new StorageEvent('storage', { key: 'rascunho:c2' }));
  expect(await screen.findByText('Ao sair, os pedidos que você está montando serão apagados.')).toBeInTheDocument();
  api['DELETE /api/sessao'] = () => {
    api['GET /api/sessao'] = () => ok({ usuario: null });
    return ok({ usuario: null });
  };
  fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
  await waitFor(() => expect(abrirDoZero).toHaveBeenCalledWith('/entrar/'));
  expect(localStorage.length).toBe(0);
});
