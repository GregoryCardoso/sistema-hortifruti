// @vitest-environment jsdom
// Minhas entregas, do fornecedor, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Conta from '@/app/(dentro)/conta/Conta';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { MinhasEntregas as DaApi } from '@/types/api';
import MinhasEntregas from './MinhasEntregas';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const tomate = { id: 'l1', dia: '2026-12-28', nome: 'Tomate italiano', unidade: 'Caixa', conteudo: '20 kg', quantidade: 10, precoCentavos: 4000, totalCentavos: 40000, anulada: false };
const conta: DaApi = {
  hoje: '2026-12-30', fornecedor: 'Sítio do João', entregueCentavos: 120000, recebidoCentavos: 80000, aReceberCentavos: 40000, semPreco: 1, mes: '2026-12', meses: ['2026-12', '2026-11'],
  entregas: [
    { ...tomate, id: 'l3', dia: '2026-12-29', nome: 'Rúcula', unidade: 'Molho', conteudo: null, quantidade: 5, precoCentavos: null, totalCentavos: null },
    tomate,
    { ...tomate, id: 'l2', quantidade: 3, precoCentavos: null, totalCentavos: null, anulada: true },
    { ...tomate, id: 'l4', nome: 'Couve', unidade: 'Molho', conteudo: null, precoCentavos: 0, totalCentavos: 0 },
  ],
  recebimentos: [
    { id: 'p1', pagoEm: '2026-12-28', valorCentavos: 80000, metodo: 'pix', estornado: false },
    { id: 'p2', pagoEm: '2026-12-27', valorCentavos: 100, metodo: 'cheque', estornado: true },
  ],
};
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }));
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));

let api: Record<string, () => Response | Promise<Response>>;
const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  const resposta = api[`${init.method} ${url.replace('/api', '')}`];
  if (!resposta) throw new Error(`Chamada sem resposta: ${init.method} ${url}`);
  return resposta();
});
const MINHAS = 'GET /minhas-entregas';
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  api = { 'GET /sessao': () => ok({ usuario: { id: '9', nome: 'João', papel: 'fornecedor' } }), [MINHAS]: () => ok(conta) };
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function abrir(conteudo = <MinhasEntregas />, caminho = '/fornecedor/entregas/') {
  window.history.replaceState(null, '', caminho);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const linhas = (nome: string) => within(screen.getByRole('region', { name: nome })).getAllByRole('listitem').map((li) => li.textContent!.replaceAll('\u00a0', ' '));

test('mostra os totais, os recebimentos e as entregas por dia, só para ler', async () => {
  abrir();
  expect(await screen.findByRole('heading', { name: 'Sítio do João' })).toBeInTheDocument();
  expect(texto()).toContain('A receber, até agoraR$ 400,00');
  expect(texto()).toContain('EntregueR$ 1.200,00RecebidoR$ 800,00');
  expect(texto()).toContain('1 entrega com preço a confirmar ainda não entra na conta.Os totais são de todos os meses.');
  expect(linhas('Recebimentos')).toEqual(['R$ 800,00, Pix, 28/12', 'R$ 1,00, Cheque, 27/12Estornado, não conta']);
  expect(linhas('Entregas')).toEqual([
    'Rúcula, Molho5Preço a confirmar', 'Tomate italiano, Caixa (20 kg)10 x R$ 40,00R$ 400,00', 'Tomate italiano, Caixa (20 kg)3Anulada, não conta', 'Couve, Molho10 x R$ 0,00R$ 0,00',
  ]);
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Terça, 29/12', 'Segunda, 28/12']);
  expect([...document.querySelectorAll('s')].map((s) => s.textContent!.replaceAll('\u00a0', ' '))).toEqual(['R$ 1,00, Cheque, 27/12', '3']);
  const principal = within(screen.getByRole('main'));
  expect([principal.queryAllByRole('link'), principal.queryAllByRole('button')]).toEqual([[], []]);
  expect(within(screen.getByRole('navigation', { name: 'Menu' })).getAllByRole('link').map((a) => a.textContent)).toEqual(['Minhas entregas']);
  // Nada da conta fica guardado no aparelho.
  expect(Object.keys(localStorage)).toEqual(['quem-entrou']);
});

test.each([
  [{ aReceberCentavos: 0, semPreco: 0 }, 'Sítio do JoãoNada a receberEntregue'],
  [{ aReceberCentavos: -5000, semPreco: 0 }, 'AdiantadoR$ 50,00Você já recebeu mais do que o valor das entregas.'],
  [{ semPreco: 2 }, '2 entregas com preço a confirmar ainda não entram na conta.'],
  [{ entregas: [], recebimentos: [] }, 'Nenhum recebimento neste mês.EntregasNenhuma entrega neste mês.'],
])('situação %#', async (parte, esperado) => {
  api[MINHAS] = () => ok({ ...conta, ...parte });
  abrir();
  await screen.findByRole('heading', { name: 'Sítio do João' });
  expect(texto()).toContain(esperado);
});

test('quem nunca entregou não vê números nem mês', async () => {
  api[MINHAS] = () => ok({ ...conta, entregueCentavos: 0, recebidoCentavos: 0, aReceberCentavos: 0, semPreco: 0, meses: ['2026-12'], entregas: [], recebimentos: [] });
  abrir();
  await screen.findByText('Nenhuma entrega ainda.');
  expect(texto()).toBe('Sítio do JoãoNenhuma entrega ainda.');
});

test('trocar o mês: os totais ficam, e a falha aparece só no lugar das listas', async () => {
  api[`${MINHAS}?mes=2026-11`] = semRede;
  abrir();
  const mes = await screen.findByLabelText('Mês');
  expect(within(mes).getAllByRole('option').map((o) => o.textContent)).toEqual(['Dezembro de 2026', 'Novembro de 2026']);
  fireEvent.change(mes, { target: { value: '2026-11' } });
  const tentar = await within(screen.getByRole('main')).findByRole('button', { name: 'Tentar de novo' }, { timeout: 5000 });
  expect(texto()).toContain('A receber, até agoraR$ 400,00');
  api[`${MINHAS}?mes=2026-11`] = () => ok({ ...conta, mes: '2026-11', entregas: [], recebimentos: [] });
  fireEvent.click(tentar);
  expect(await screen.findByText('Nenhuma entrega neste mês.')).toBeInTheDocument();
  expect(mes).toHaveValue('2026-11');
});

test('com algo antigo e sem conseguir atualizar, avisa', async () => {
  abrir();
  await screen.findByRole('heading', { name: 'Sítio do João' });
  api[MINHAS] = semRede;
  act(() => focusManager.setFocused(false));
  act(() => focusManager.setFocused(true));
  await waitFor(() => expect(texto()).toContain('Não foi possível atualizar. Os valores podem estar antigos.'), { timeout: 5000 });
  expect(texto()).toContain('R$ 400,00');
});

test('Conta: diz que é fornecedor e não fala de envios', async () => {
  abrir(<Conta />, '/conta/');
  await waitFor(() => expect(texto()).toBe('JoãoFornecedorSair'));
});
