// @vitest-environment jsdom
// Pedidos do admin e os itens aguardando, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { ClienteComPedidos, EntregaPendente, ItemAguardando, ItemPendente, PedidoPendente } from '@/types/api';
import ListaDeNotas from '../notas/ListaDeNotas';
import ItensAguardando from './aguardando/ItensAguardando';
import PedidosPendentes from './PedidosPendentes';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const HOJE = '2026-12-29';
const item = (dados: Partial<ItemPendente>): ItemPendente => ({
  id: 'i1', nome: 'Tomate', unidade: 'Caixa', conteudo: null, nomeDigitado: null, observacao: null, quantidadePedida: dados.quantidade ?? 10, quantidade: 10, situacao: 'ok', soDestaVez: false, ...dados,
});
const pedido = (dados: Partial<PedidoPendente> = {}): PedidoPendente => ({ id: 'p1', criadoEm: '2026-12-29T17:10:00.000Z', pelaEquipe: false, observacao: null, itens: [item({})], ...dados });
const entrega = (dados: Partial<EntregaPendente> = {}): EntregaPendente => ({ notaId: 'n1', numero: 152, dataEntrega: '2026-12-30', endereco: 'Rua das Flores, 120', semPreco: 0, pedidos: [pedido()], ...dados });
const JOAO: ClienteComPedidos = { id: 'c1', nome: 'Mercado do João', entregas: [entrega()] };
const ANA: ClienteComPedidos = {
  id: 'c2', nome: 'Restaurante da Ana', entregas: [entrega({ notaId: 'n2', numero: 9, dataEntrega: '2026-12-28', endereco: 'Rua 2' }), entrega({ notaId: 'n3', numero: 160, dataEntrega: '2027-01-08', endereco: 'Rua 2' })],
};
const AGUARDANDO: ItemAguardando = {
  id: 'i9', versao: 3, nome: 'gilo', unidadeId: 'u1', unidade: 'Caixa', quantidade: 2, observacao: 'bem verde', cliente: 'Mercado do João', endereco: 'Rua 1', dataEntrega: '2026-12-30', notaNumero: 152,
  pedidoEm: '2026-12-29T17:10:00.000Z', observacaoDoPedido: null,
};

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));
let clientes: ClienteComPedidos[];
let semPreco: number;
let api: Record<string, (data: string | null) => Response | Promise<Response>>;
beforeEach(() => {
  [clientes, semPreco] = [[JOAO, ANA], 0];
  api = {
    '/api/sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }), '/api/itens-aguardando': () => ok({ itens: [AGUARDANDO] }), '/api/clientes': () => ok({ clientes: [] }),
    '/api/notas': () => ok({ notas: [], temMais: false }),
    // Como no servidor: a data filtra os clientes, e os avisos são sempre de todas.
    '/api/painel/pedidos': (data) => {
      const entregas = clientes.flatMap((c) => c.entregas);
      return ok({
        hoje: HOJE, amanha: '2026-12-30',
        avisos: {
          aguardando: entregas.flatMap((e) => e.pedidos).flatMap((p) => p.itens).filter((i) => i.situacao === 'aguardando').length, semPreco, atrasados: entregas.filter((e) => e.dataEntrega < HOJE).length,
        },
        clientes: clientes.map((c) => ({ ...c, entregas: c.entregas.filter((e) => data === null || e.dataEntrega === data) })).filter((c) => c.entregas.length > 0),
      });
    },
  };
  vi.stubGlobal('fetch', vi.fn(async (endereco: string) => {
    const url = new URL(endereco, 'http://localhost');
    return api[url.pathname](url.searchParams.get('data'));
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function abrir(conteudo: React.ReactNode = <PedidosPendentes />, endereco = '/equipe/pedidos/') {
  window.history.replaceState(null, '', endereco);
  const { rerender } = render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
  return (outro: React.ReactNode, novo: string) => {
    window.history.replaceState(null, '', novo);
    rerender(<Area>{outro}</Area>);
  };
}
const main = () => within(screen.getByRole('main'));
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const nomes = () => main().queryAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const dias = () => main().queryAllByRole('heading', { level: 3 }).map((h) => h.textContent);
const caminho = (el: HTMLElement) => el.getAttribute('href')!.replace(/\/?(\?|$)/, '/$1');
const campo = (nome: string) => screen.getByLabelText(nome);
const mudar = (nome: string, value: string) => fireEvent.change(campo(nome), { target: { value } });
const esperarLista = () => screen.findByRole('heading', { level: 2, name: 'Mercado do João' });

test('por cliente, um cartão por nota, com os pedidos separados; cada situação do item tem o próprio texto, e não há valores', async () => {
  clientes = [
    {
      ...JOAO,
      entregas: [
        entrega({
          pedidos: [
            pedido({
              observacao: 'entregar cedo',
              itens: [item({ quantidade: 8, quantidadePedida: 10, conteudo: '20 kg' }), item({ id: 'i2', nome: 'Couve', unidade: 'Molho', quantidade: 0, quantidadePedida: 5 }), item({ id: 'i3', nome: 'uva', nomeDigitado: 'uva', quantidade: 0, quantidadePedida: 2, situacao: 'recusado' })],
            }),
            pedido({
              id: 'p2', criadoEm: '2026-12-29T19:32:00.000Z', pelaEquipe: true,
              itens: [
                item({ id: 'i9', nome: 'gilo', nomeDigitado: 'gilo', quantidade: 2.5, unidade: 'Kg', situacao: 'aguardando', observacao: 'bem verde' }),
                item({ id: 'i5', nome: 'caqui', nomeDigitado: 'caqui', quantidade: 1, soDestaVez: true }), item({ id: 'i6', nome: 'Tomate', nomeDigitado: 'tomatinho', quantidade: 3 }),
              ],
            }),
          ],
        }),
      ],
    },
    ANA,
  ];
  abrir();
  await esperarLista();
  expect(nomes()).toEqual(['Mercado do João', 'Restaurante da Ana']);
  expect(dias()).toEqual(['Amanhã, quarta, 30/12', 'segunda, 28/12', 'sexta, 08/01']);
  const doJoao = screen.getByRole('region', { name: 'Mercado do João' });
  expect(doJoao.textContent).toBe(
    'Mercado do JoãoAmanhã, quarta, 30/12Rua das Flores, 120' +
      'Pedido de 29/12, 14:108 Caixa (20 kg) Tomate (pediu 10)0 Molho Couve (pediu 5)Removido0 Caixa uva (pediu 2)Não atendidoObs.: entregar cedo' +
      'Pedido de 29/12, 16:32feito pela equipe2,5 Kg giloObs.: bem verdeAguardandoResolver1 Caixa caquiSó desta vez3 Caixa TomateEscrito no pedido: tomatinhoPara emitir, falta: 1 item para resolver.Ver nota 0152'
  );
  expect(caminho(within(doJoao).getByRole('link', { name: 'Resolver item: gilo, Kg' }))).toBe('/equipe/hoje/item/?id=i9');
  expect(caminho(within(doJoao).getByRole('link', { name: 'Ver nota 0152' }))).toBe('/equipe/notas/ver/?id=n1');
  expect(screen.getAllByText('Atrasado')).toHaveLength(1);
  expect(texto()).not.toContain('R$');
  expect(caminho(screen.getByRole('link', { name: 'Criar pedido para o cliente' }))).toBe('/equipe/hoje/pedir/');
});

test('emitir: só com tudo certo; senão, o que falta e onde resolver', async () => {
  const doCartao = async (dados: Partial<EntregaPendente>) => {
    cleanup();
    clientes = [{ ...JOAO, entregas: [entrega(dados)] }];
    abrir();
    await esperarLista();
    const cartao = screen.getByRole('region', { name: 'Mercado do João' });
    const links = within(cartao).getAllByRole('link').map((el) => `${el.getAttribute('aria-label') ?? el.textContent} ${caminho(el)}`);
    return [/Para emitir[^.]*\.|Nenhum item[^.]*\./.exec(cartao.textContent!)?.[0], ...links];
  };
  const [ESCRITO, REMOVIDO] = [item({ id: 'i9', nome: 'gilo', situacao: 'aguardando' }), item({ id: 'i2', quantidade: 0, quantidadePedida: 5 })];
  const [EMITIR, RESOLVER, PRECOS, VER] = ['Emitir nota 0152 /equipe/pedidos/emitir/?id=n1', 'Resolver item: gilo, Caixa /equipe/hoje/item/?id=i9', 'Ver preços do dia /equipe/mais/precos/', 'Ver nota 0152 /equipe/notas/ver/?id=n1'];
  expect(await doCartao({ pedidos: [pedido({ itens: [item({}), REMOVIDO] })] })).toEqual([undefined, EMITIR, VER]);
  expect(await doCartao({ semPreco: 2, pedidos: [pedido({ itens: [item({}), item({ id: 'i3' }), ESCRITO] })] })).toEqual(['Para emitir, falta: 1 item para resolver, 2 sem preço.', RESOLVER, PRECOS, VER]);
  expect(await doCartao({ semPreco: 1 })).toEqual(['Para emitir, falta: 1 item sem preço.', PRECOS, VER]);
  expect(await doCartao({ pedidos: [pedido({ itens: [REMOVIDO] })] })).toEqual(['Nenhum item para entregar.', VER]);
});

test('avisos: singular e plural, para onde vão, e nenhum em zero', async () => {
  clientes = [{ ...JOAO, entregas: [entrega({ dataEntrega: HOJE, pedidos: [pedido({ itens: [item({ situacao: 'aguardando' }), item({ id: 'i2', situacao: 'aguardando' })] })] })] }, ANA];
  semPreco = 1;
  const irPara = abrir();
  expect(caminho(await screen.findByRole('link', { name: '2 itens aguardando' }))).toBe('/equipe/pedidos/aguardando/');
  expect(caminho(screen.getByRole('link', { name: '1 item sem preço' }))).toBe('/equipe/mais/precos/');
  expect(screen.getByRole('button', { name: '1 entrega atrasada' })).toBeInTheDocument();
  expect(dias()[0]).toBe('Hoje, terça, 29/12');
  irPara(<ItensAguardando />, '/equipe/pedidos/aguardando/');
  expect(await screen.findByRole('heading', { level: 1, name: 'Itens aguardando' })).toBeInTheDocument();
  expect(caminho(screen.getByRole('link', { name: 'Voltar' }))).toBe('/equipe/pedidos/');
  cleanup();
  [clientes, semPreco] = [[JOAO], 0];
  abrir();
  await esperarLista();
  expect(main().queryByText(/aguardando|sem preço|atrasada/)).toBeNull();
});

test('atrasados: todos eles, mesmo com busca e data antes, com o foco no título; "Ver todos" volta', async () => {
  abrir();
  await esperarLista();
  mudar('Buscar cliente', 'joao');
  mudar('Data da entrega', '2026-12-30');
  await waitFor(() => expect(nomes()).toEqual(['Mercado do João']));
  fireEvent.click(await screen.findByRole('button', { name: '1 entrega atrasada' }));
  await waitFor(() => expect(nomes()).toEqual(['Entregas atrasadas (1)', 'Restaurante da Ana']));
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Entregas atrasadas (1)' })).toHaveFocus());
  expect(dias()).toEqual(['segunda, 28/12']);
  expect(screen.queryByLabelText('Buscar cliente')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Ver todos' }));
  await waitFor(() => expect(campo('Data da entrega')).toHaveFocus());
  expect([campo('Buscar cliente'), campo('Data da entrega')].map((el) => (el as HTMLInputElement).value)).toEqual(['', '']);
  expect(nomes()).toEqual(['Mercado do João', 'Restaurante da Ana']);
});

test('busca sem acento e data filtram, os avisos não mudam, e os dois continuam ao abrir a nota e voltar', async () => {
  const irPara = abrir();
  await esperarLista();
  mudar('Buscar cliente', 'JOAO');
  expect(nomes()).toEqual(['Mercado do João']);
  mudar('Buscar cliente', 'xis');
  expect(await screen.findByText('Nenhum cliente encontrado com pedido pendente.')).toBeInTheDocument();
  mudar('Buscar cliente', 'ana');
  mudar('Data da entrega', '2027-01-08');
  // Até a resposta, a lista de antes não aparece como se fosse a deste dia.
  expect(dias()).toEqual([]);
  await waitFor(() => expect(dias()).toEqual(['sexta, 08/01']));
  expect(screen.getByRole('button', { name: '1 entrega atrasada' })).toBeInTheDocument();
  irPara(<p>nota</p>, '/equipe/notas/ver/?id=n3');
  await screen.findByText('nota');
  irPara(<PedidosPendentes />, '/equipe/pedidos/');
  expect([campo('Buscar cliente'), campo('Data da entrega')].map((el) => (el as HTMLInputElement).value)).toEqual(['ana', '2027-01-08']);
  await waitFor(() => expect(dias()).toEqual(['sexta, 08/01']));
  mudar('Buscar cliente', '');
  mudar('Data da entrega', '2027-01-09');
  expect(await screen.findByText('Nenhum pedido pendente para este dia.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Todas as datas' }));
  await waitFor(() => expect(campo('Data da entrega')).toHaveFocus());
  await waitFor(() => expect(nomes()).toEqual(['Mercado do João', 'Restaurante da Ana']));
  expect(screen.queryByRole('button', { name: 'Todas as datas' })).toBeNull();
});

test('"Voltar" da nota: aberta por Pedidos, volta para Pedidos, também depois de editar; passando por Notas, volta para Notas', async () => {
  const irPara = abrir();
  await esperarLista();
  const abrirNota = () => {
    // O navegador simulado não sabe abrir outra página.
    window.addEventListener('click', (event) => event.preventDefault(), { once: true });
    fireEvent.click(screen.getByRole('link', { name: 'Ver nota 0152' }));
    irPara(<p>nota</p>, '/equipe/notas/ver/?id=n1');
  };
  const voltar = () => caminho(screen.getByRole('link', { name: 'Voltar' }));
  abrirNota();
  await waitFor(() => expect(voltar()).toBe('/equipe/pedidos/'));
  irPara(<p>editar</p>, '/equipe/notas/item/?nota=n1&id=i1');
  expect(voltar()).toBe('/equipe/notas/ver/');
  irPara(<p>nota</p>, '/equipe/notas/ver/?id=n1');
  expect(voltar()).toBe('/equipe/pedidos/');
  irPara(<ListaDeNotas />, '/equipe/notas/');
  await screen.findByText('Nenhuma nota encontrada.');
  irPara(<p>nota</p>, '/equipe/notas/ver/?id=n1');
  await waitFor(() => expect(voltar()).toBe('/equipe/notas/'));
});

test('vazia, falha com "Tentar de novo", e os campos continuam na falha', async () => {
  clientes = [];
  api['/api/painel/pedidos'] = ((certo) => () => (api['/api/painel/pedidos'] = certo, semRede()))(api['/api/painel/pedidos']);
  abrir();
  const tentar = await screen.findByRole('button', { name: 'Tentar de novo' });
  expect(campo('Data da entrega')).toBeInTheDocument();
  fireEvent.click(tentar);
  expect(await screen.findByText('Nenhum pedido pendente. As notas emitidas ficam em Notas.')).toBeInTheDocument();
  expect(texto()).toBe('Somar por produtoEncomendasBuscar clienteData da entregaMostrando todas as datas.Nenhum pedido pendente. As notas emitidas ficam em Notas.');
});

test('itens aguardando: de todas as datas, cada um abre Resolver; vazia; falha', async () => {
  api['/api/itens-aguardando'] = () => ok({ itens: [AGUARDANDO, { ...AGUARDANDO, id: 'i2', nome: 'Caqui', unidade: 'Kg', quantidade: 2.5, observacao: null }] });
  abrir(<ItensAguardando />, '/equipe/pedidos/aguardando/');
  await screen.findByRole('link', { name: /^gilo/ });
  expect(main().getAllByRole('listitem').map((li) => li.textContent)).toEqual(['gilo, 2 CaixaMercado do JoãoEntrega quarta, 30/12Observação: bem verde', 'Caqui, 2,5 KgMercado do JoãoEntrega quarta, 30/12']);
  expect(texto()).toMatch(/^De todas as datas\./);
  expect(caminho(screen.getByRole('link', { name: /^gilo/ }))).toBe('/equipe/hoje/item/?id=i9');
  cleanup();
  api['/api/itens-aguardando'] = semRede;
  abrir(<ItensAguardando />, '/equipe/pedidos/aguardando/');
  const tentar = await screen.findByRole('button', { name: 'Tentar de novo' });
  api['/api/itens-aguardando'] = () => ok({ itens: [] });
  fireEvent.click(tentar);
  expect(await screen.findByText('Nenhum item aguardando.')).toBeInTheDocument();
});
