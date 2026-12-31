// @vitest-environment jsdom
// Configurações dentro da moldura, com uma API falsa: o que vai para a API, a frase, o erro no campo e outra pessoa que salvou antes.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { Configuracao } from '@/types/api';
import Configuracoes from './Configuracoes';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const CONFIGURACAO: Configuracao = {
  limiteDiasAntes: 1, limiteHora: '18:00', versao: 4,
  exemplos: [
    { diasAntes: 0, entrega: '2027-01-01', pedirAte: '2027-01-01' },
    { diasAntes: 1, entrega: '2027-01-02', pedirAte: '2027-01-01' },
    { diasAntes: 2, entrega: '2027-01-03', pedirAte: '2027-01-01' },
  ],
};
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }));
const recusa = (status: number, code: string, message: string, field?: string) => new Response(JSON.stringify({ success: false, error: { code, message, field } }), { status });

let api: Record<string, () => Response>;
const fetchMock = vi.fn(async (url: string, init: RequestInit) => api[`${init.method} ${url.replace('/api', '')}`]());
const corpo = () => JSON.parse(fetchMock.mock.calls.filter(([, init]) => init.method === 'PUT').at(-1)?.[1].body as string);

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  api = {
    'GET /sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }),
    'GET /configuracoes': () => ok({ configuracao: CONFIGURACAO }),
  };
  window.history.replaceState(null, '', '/equipe/mais/configuracoes/');
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const hora = () => screen.getByLabelText('Hora');
const quando = () => screen.getByLabelText('Quando');
const salvar = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

test('mostra o que vale, a frase acompanha as escolhas, e salvar volta para Mais', async () => {
  render(<Area><Configuracoes /></Area>, { wrapper: QueryProvider });
  expect(await screen.findByText('Para entrega no sábado, 02/01, o cliente pede até sexta, 01/01, às 18:00.')).toBeInTheDocument();
  expect([...(quando() as HTMLSelectElement).options].map((o) => o.text)).toEqual(['No dia da entrega', 'No dia anterior', '2 dias antes']);
  fireEvent.change(quando(), { target: { value: '0' } });
  fireEvent.change(hora(), { target: { value: '01:30' } });
  expect(screen.getByText('Para entrega na sexta, 01/01, o cliente pede até sexta, 01/01, à 01:30.')).toBeInTheDocument();
  fireEvent.change(hora(), { target: { value: '' } });
  expect(screen.queryByText(/^Para entrega/)).toBeNull();

  api['PUT /configuracoes'] = () => recusa(400, 'CAMPO_OBRIGATORIO', 'Preencha este campo.', 'limiteHora');
  salvar();
  await waitFor(() => expect(hora()).toHaveFocus());
  expect(hora()).toHaveAccessibleDescription('Preencha este campo.');

  fireEvent.change(hora(), { target: { value: '06:00' } });
  api['PUT /configuracoes'] = () => ok({ configuracao: CONFIGURACAO });
  salvar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/mais/'));
  expect(corpo()).toEqual({ limiteDiasAntes: 0, limiteHora: '06:00', versao: 4 });
});

test('outra pessoa salvou antes: nada se perde até "Ver como ficou", que traz o novo', async () => {
  render(<Area><Configuracoes /></Area>, { wrapper: QueryProvider });
  await screen.findByText(/^Para entrega/);
  fireEvent.change(hora(), { target: { value: '10:00' } });
  api['PUT /configuracoes'] = () => recusa(409, 'CONFIGURACAO_MUDOU', 'O horário limite mudou.');
  salvar();
  expect(await screen.findByText('O horário limite mudou.')).toBeInTheDocument();
  expect(hora()).toHaveValue('10:00');
  api['GET /configuracoes'] = () => ok({ configuracao: { ...CONFIGURACAO, limiteHora: '17:00', versao: 5 } });
  fireEvent.click(screen.getByRole('button', { name: 'Ver como ficou' }));
  await waitFor(() => expect(hora()).toHaveValue('17:00'));
  expect(router.replace).not.toHaveBeenCalled();
});
