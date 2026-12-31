// @vitest-environment jsdom
// Somar por produto, dentro da moldura e com uma API falsa. A ida e a volta com Pedidos usam o mesmo filtro de data.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { comODedo, simularLugares } from '@/lib/lugaresDeTeste';
import type { LinhaPorProduto } from '@/types/api';
import PedidosPendentes from '../PedidosPendentes';
import PorProduto from './PorProduto';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const DIAS = { hoje: '2026-12-29', amanha: '2026-12-30' };
const TELA = '/equipe/pedidos/por-produto/';
const linha = (dados: Partial<LinhaPorProduto>): LinhaPorProduto => ({ tipo: 'produto', id: 'v1', nome: 'Tomate italiano', unidade: 'Caixa', conteudo: null, total: 20, clientes: 3, aChegar: 0, unidadeId: 'u1', ...dados });
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
// As linhas de cada dia. `null` é a soma de todas as datas.
let somas: Map<string | null, { aguardando: number; linhas: LinhaPorProduto[] }>;
let semRede: boolean;
beforeEach(() => {
  semRede = false;
  somas = new Map([[null, { aguardando: 0, linhas: [linha({})] }], ['2026-12-30', { aguardando: 0, linhas: [linha({ total: 8, clientes: 1 })] }]]);
  vi.stubGlobal('fetch', vi.fn(async (endereco: string) => {
    const url = new URL(endereco, 'http://localhost');
    if (url.pathname === '/api/sessao') return ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } });
    if (semRede) throw new TypeError('Failed to fetch');
    if (url.pathname === '/api/painel/pedidos') return ok({ ...DIAS, avisos: { aguardando: 0, semPreco: 0, atrasados: 1 }, clientes: [] });
    if (url.pathname === '/api/painel/pedidos/por-produto') return ok({ ...DIAS, ...(somas.get(url.searchParams.get('data')) ?? { aguardando: 0, linhas: [] }) });
    return resposta({ success: false, error: { code: 'ROTA_NAO_ENCONTRADA', message: 'x' } }, 404);
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function abrir(conteudo: React.ReactNode = <PorProduto />, endereco = TELA) {
  window.history.replaceState(null, '', endereco);
  const { rerender } = render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
  return (outro: React.ReactNode, novo: string) => {
    window.history.replaceState(null, '', novo);
    rerender(<Area>{outro}</Area>);
  };
}
const main = () => within(screen.getByRole('main'));
const itens = () => main().queryAllByRole('listitem').map((li) => li.textContent);
const caminho = (el: HTMLElement) => el.getAttribute('href')!.replace(/\/?(\?|$)/, '/$1');
const campo = (nome: string) => screen.getByLabelText<HTMLInputElement>(nome);
const mudar = (nome: string, value: string) => fireEvent.change(campo(nome), { target: { value } });

test('cada linha com total e clientes, na ordem do servidor, o "só desta vez" com etiqueta, e o aviso dos aguardando', async () => {
  somas.set(null, { aguardando: 2, linhas: [linha({ id: 'i1', tipo: 'escrito', nome: 'jiló', total: 5, clientes: 1, aChegar: 2.5 }), linha({ conteudo: '20 kg' }), linha({ id: 'v2', unidade: 'Kg', total: 0.3, clientes: 2, aChegar: 10 })] });
  abrir();
  await waitFor(() => expect(itens()).toEqual(['jiló, Caixa5, de 1 clienteA chegar: 2,5Só desta vezEncomendar', 'Tomate italiano, Caixa (20 kg)20, de 3 clientesEncomendar', 'Tomate italiano, Kg0,3, de 2 clientesA chegar: 10Encomendar']));
  expect(screen.getByRole('heading', { level: 1, name: 'Somar por produto' })).toBeInTheDocument();
  expect(main().getByText('2 itens aguardando não entram na soma.')).toBeInTheDocument();
  expect(main().getByText('Só os pedidos que ainda não viraram nota emitida, de todos os clientes.')).toBeInTheDocument();
  expect(main().getByText('A chegar é a soma de todas as encomendas, de qualquer data.')).toBeInTheDocument();
  // Critério 20.
  expect(main().getAllByRole('link').map((l) => [l.getAttribute('aria-label') ?? l.textContent, caminho(l)])).toEqual([
    ['Ver estoque', '/equipe/mais/estoque/'],
    ['Encomendar jiló, Caixa', '/equipe/pedidos/encomendas/nova/?nome=jil%C3%B3&unidade=u1'], ['Encomendar Tomate italiano, Caixa', '/equipe/pedidos/encomendas/nova/?produto=v1'], ['Encomendar Tomate italiano, Kg', '/equipe/pedidos/encomendas/nova/?produto=v2'],
  ]);
  expect(screen.getByRole('main').textContent).not.toMatch(/R\$|faltam/i);
  expect(caminho(screen.getByRole('link', { name: 'Voltar' }))).toBe('/equipe/pedidos/');
});

test('"A chegar" que entra em cima move o botão, e o toque logo depois é ignorado; o número que cresce e outra data, já vista, não contam', async () => {
  const [pagina, dedo] = [simularLugares(), comODedo(fireEvent)];
  const tocar = () => dedo.tocar(main().getAllByRole('link', { name: /^Encomendar/ }).at(-1)!);
  const buscarDeNovo = async (aChegar: number, texto: string) => {
    somas.set(null, { aguardando: 0, linhas: [linha({ aChegar }), linha({ id: 'v2', nome: 'Uva' })] });
    await act(async () => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(itens()[0]).toContain(texto));
  };
  try {
    abrir();
    await waitFor(() => expect(itens()).toHaveLength(1));
    mudar('Data da entrega', '2026-12-30');
    await waitFor(() => expect(itens()[0]).toContain('8, de 1 cliente'));
    // A soma de todas as datas já foi vista e aparece na hora.
    fireEvent.click(screen.getByRole('button', { name: 'Todas as datas' }));
    expect(itens()[0]).toContain('20, de 3 clientes');
    expect(tocar()).toBe(true);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    await buscarDeNovo(4, 'A chegar: 4');
    expect(tocar()).toBe(false);
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    await buscarDeNovo(5, 'A chegar: 5');
    expect(tocar()).toBe(true);
  } finally {
    pagina.desfazer();
    dedo.desfazer();
  }
});

test('vazia, com e sem data; só com aguardando; e um item', async () => {
  somas = new Map([['2026-12-31', { aguardando: 1, linhas: [] }]]);
  abrir();
  expect(await screen.findByText('Nenhum item para somar.')).toBeInTheDocument();
  mudar('Data da entrega', '2026-12-30');
  expect(await screen.findByText('Nenhum item para somar neste dia.')).toBeInTheDocument();
  mudar('Data da entrega', '2026-12-31');
  expect(await screen.findByText('1 item aguardando não entra na soma.')).toBeInTheDocument();
  expect(screen.getByText('Nenhum item para somar neste dia.')).toBeInTheDocument();
});

test('a data vai de Pedidos para a soma e volta, e a busca continua como estava', async () => {
  const irPara = abrir(<PedidosPendentes />, '/equipe/pedidos/');
  expect(caminho(await screen.findByRole('link', { name: 'Somar por produto' }))).toBe(TELA);
  mudar('Buscar cliente', 'joao');
  mudar('Data da entrega', '2026-12-30');
  irPara(<PorProduto />, TELA);
  expect(campo('Data da entrega').value).toBe('2026-12-30');
  await waitFor(() => expect(itens()).toEqual(['Tomate italiano, Caixa8, de 1 clienteEncomendar']));
  fireEvent.click(screen.getByRole('button', { name: 'Todas as datas' }));
  expect(campo('Data da entrega')).toHaveFocus();
  // Até a resposta, a soma do filtro anterior não aparece como se fosse a deste.
  expect(itens()).toEqual([]);
  await waitFor(() => expect(itens()).toEqual(['Tomate italiano, Caixa20, de 3 clientesEncomendar']));
  irPara(<PedidosPendentes />, '/equipe/pedidos/');
  expect([campo('Buscar cliente').value, campo('Data da entrega').value]).toEqual(['joao', '']);
  irPara(<PorProduto />, TELA);
  mudar('Data da entrega', '2026-12-31');
  irPara(<PedidosPendentes />, '/equipe/pedidos/');
  expect([campo('Buscar cliente').value, campo('Data da entrega').value]).toEqual(['joao', '2026-12-31']);
});

test('nos atrasados não há o link; escolher uma data na soma, aberta pelo navegador, sai deles', async () => {
  const irPara = abrir(<PedidosPendentes />, '/equipe/pedidos/');
  fireEvent.click(await screen.findByRole('button', { name: '1 entrega atrasada' }));
  await screen.findByRole('heading', { name: 'Entregas atrasadas (1)' });
  expect(screen.queryByRole('link', { name: 'Somar por produto' })).toBeNull();
  irPara(<PorProduto />, TELA);
  mudar('Data da entrega', '2026-12-30');
  irPara(<PedidosPendentes />, '/equipe/pedidos/');
  expect(campo('Data da entrega').value).toBe('2026-12-30');
});

test('voltar para a soma busca de novo; sem internet, avisa e mantém a que já viu', async () => {
  const irPara = abrir();
  await waitFor(() => expect(itens()).toEqual(['Tomate italiano, Caixa20, de 3 clientesEncomendar']));
  irPara(<p>nota</p>, '/equipe/notas/ver/?id=n1');
  somas.set(null, { aguardando: 0, linhas: [linha({ total: 12 })] });
  irPara(<PorProduto />, TELA);
  await waitFor(() => expect(itens()).toEqual(['Tomate italiano, Caixa12, de 3 clientesEncomendar']));
  irPara(<p>nota</p>, '/equipe/notas/ver/?id=n1');
  semRede = true;
  irPara(<PorProduto />, TELA);
  expect(await screen.findByText('Não foi possível atualizar. A lista pode estar antiga.')).toBeInTheDocument();
  expect(itens()).toEqual(['Tomate italiano, Caixa12, de 3 clientesEncomendar']);
  mudar('Data da entrega', '2026-12-30');
  await screen.findByRole('button', { name: 'Tentar de novo' });
  expect(itens()).toEqual([]);
});
