// @vitest-environment jsdom
// Recebido por pessoa e Mais vendidos, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { Formas, OrigemDaVenda } from '@/types/api';
import MaisVendidos from './mais-vendidos/MaisVendidos';
import RecebidoPorPessoa from './recebido/RecebidoPorPessoa';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const HOJE = '2026-12-30';
const DIA = { hoje: HOJE, inicio: HOJE, fim: HOJE };
const MES = { hoje: HOJE, inicio: '2026-12-01', fim: '2026-12-31' };
const NOVEMBRO = { hoje: HOJE, inicio: '2026-11-01', fim: '2026-11-30' };
const formas = (pixCentavos = 0, dinheiroCentavos = 0, cartaoCentavos = 0): Formas => ({ pixCentavos, dinheiroCentavos, cartaoCentavos, totalCentavos: pixCentavos + dinheiroCentavos + cartaoCentavos });
const NADA = { recebeu: formas(), estornado: formas(), fica: formas() };
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }));
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  api = { '/api/sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }) };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => api[url]()));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function abrir(conteudo: React.ReactNode, endereco: string) {
  window.history.replaceState(null, '', `/equipe/mais/financeiro/${endereco}`);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const limpo = (el: Element) => el.textContent!.replaceAll('\u00a0', ' ');
const texto = () => limpo(screen.getByRole('main'));
const cartoes = () => screen.getAllByRole('listitem').filter((el) => el.closest('main')).map(limpo);
const pedidos = () => vi.mocked(fetch).mock.calls.map(([url]) => url).filter((url) => String(url).includes('/financeiro/'));
const periodo = (value: string) => fireEvent.change(screen.getByLabelText('Período'), { target: { value } });
const vendidos = (origem: OrigemDaVenda, nome: string, soComTotalCentavos = 0) => ({
  ...MES, origem, soComTotalCentavos, totalCentavos: 100, produtos: [{ chave: 'a', nome, unidade: 'Caixa', conteudo: '20 kg', quantidade: 2.5, valorCentavos: 100 }],
});

test('Recebido: abre em Hoje, cada valor na pessoa e na forma, e o estorno só onde houve', async () => {
  const total = { recebeu: formas(90000, 64000), estornado: formas(5000), fica: formas(85000, 64000) };
  api['/api/financeiro/recebido?periodo=hoje'] = () =>
    ok({
      ...DIA, total,
      pessoas: [
        { id: 'a', nome: 'Rui', notas: formas(60000, 64000), pedra: formas(30000), recebeu: formas(90000, 64000), estornado: formas(), fica: formas(90000, 64000) },
        { id: 'b', nome: 'Rui', notas: formas(), pedra: formas(), recebeu: formas(), estornado: formas(5000), fica: formas(-5000) },
      ],
    });
  abrir(<RecebidoPorPessoa />, 'recebido/');
  await screen.findByRole('list', { name: 'Pessoas' });
  expect(screen.getByLabelText('Período')).toHaveValue('hoje');
  expect(limpo(screen.getByRole('region', { name: 'Total' }))).toBe('TotalR$ 1.540,00PixR$ 900,00DinheiroR$ 640,00CartãoR$ 0,00Estornado:R$ 50,00 em PixFica em PixR$ 850,00Estorno conta no dia em que foi feito.');
  expect(cartoes()).toEqual([
    'RuiR$ 1.540,00PixR$ 900,00DinheiroR$ 640,00CartãoR$ 0,00NotasR$ 1.240,00PedraR$ 300,00',
    'RuiR$ 0,00PixR$ 0,00DinheiroR$ 0,00CartãoR$ 0,00NotasR$ 0,00PedraR$ 0,00Estornado:R$ 50,00 em PixFica em Pix-R$ 50,00',
  ]);
});

test('Recebido: o período do endereço vale, vazio diz que ninguém recebeu, e a recusa não deixa números', async () => {
  api['/api/financeiro/recebido?mes=2026-11'] = () => ok({ ...NOVEMBRO, pessoas: [], total: NADA });
  api['/api/financeiro/recebido?inicio=2027-01-05&fim=2027-01-05'] = () => new Response(JSON.stringify({ success: false, error: { code: 'DATA_INVALIDA', message: 'Escolha até hoje.', field: 'inicio' } }), { status: 400 });
  abrir(<RecebidoPorPessoa />, 'recebido/?mes=2026-11');
  expect(await screen.findByText('Ninguém recebeu nada neste período.')).toBeInTheDocument();
  expect(texto()).toContain('Novembro de 2026');
  cleanup();
  abrir(<RecebidoPorPessoa />, 'recebido/?inicio=2027-01-05&fim=2027-01-05');
  expect(await screen.findByText('Escolha até hoje.')).toBeInTheDocument();
  expect(texto()).not.toMatch(/R\$|Tentar de novo|Carregando/);
});

test('Mais vendidos: abre no mês; trocar origem ou período nunca mostra um com o nome de outro, em qualquer ordem', async () => {
  const espera: Record<string, (res: Response) => void> = {};
  api['/api/financeiro/mais-vendidos?origem=todas'] = () => ok(vendidos('todas', 'Tomate', 80000));
  for (const url of ['origem=pedra', 'origem=notas', 'periodo=hoje&origem=notas']) api[`/api/financeiro/mais-vendidos?${url}`] = () => new Promise((resolve) => (espera[url] = resolve));
  abrir(<MaisVendidos />, 'mais-vendidos/');
  await screen.findByText('1. Tomate, Caixa (20 kg)');
  expect(cartoes()).toEqual(['1. Tomate, Caixa (20 kg)2,5R$ 1,00']);
  expect(texto()).toContain('Vendas na pedra só com o total, R$ 800,00, ficam fora.');
  expect(screen.getByRole('radio', { name: 'Todas' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Pedra' }));
  expect(await screen.findByText('Carregando...')).toBeInTheDocument();
  expect(texto()).not.toMatch(/Tomate|800,00/);
  fireEvent.click(screen.getByRole('radio', { name: 'Notas' }));
  await waitFor(() => expect(Object.keys(espera)).toHaveLength(2));
  espera['origem=notas'](ok(vendidos('notas', 'Alface')));
  await screen.findByText('1. Alface, Caixa (20 kg)');
  espera['origem=pedra'](ok(vendidos('pedra', 'Jiló')));
  periodo('hoje');
  await waitFor(() => expect(Object.keys(espera)).toHaveLength(3));
  expect(texto()).not.toMatch(/Alface|Jiló/);
  expect(screen.getByRole('radio', { name: 'Notas' })).toBeChecked();
  expect(window.location.search).toBe('?periodo=hoje');
  // Sem nada na lista, a frase da pedra aparece mesmo assim.
  espera['periodo=hoje&origem=notas'](ok({ ...DIA, origem: 'notas', totalCentavos: 0, soComTotalCentavos: 1000, produtos: [] }));
  expect(await screen.findByText('Nada vendido neste período.')).toBeInTheDocument();
  expect(texto()).toContain('Vendas na pedra só com o total, R$ 10,00, ficam fora.');
  expect(pedidos()).toHaveLength(4);
});

test('sem internet: avisa, e tentar de novo traz os números', async () => {
  api['/api/financeiro/recebido?periodo=hoje'] = () => {
    throw new TypeError('sem rede');
  };
  abrir(<RecebidoPorPessoa />, 'recebido/');
  const tentar = await screen.findByRole('button', { name: 'Tentar de novo' }, { timeout: 5000 });
  expect(screen.getByLabelText('Período')).toHaveValue('hoje');
  api['/api/financeiro/recebido?periodo=hoje'] = () => ok({ ...DIA, pessoas: [], total: NADA });
  fireEvent.click(tentar);
  expect(await screen.findByText('Ninguém recebeu nada neste período.')).toBeInTheDocument();
});
