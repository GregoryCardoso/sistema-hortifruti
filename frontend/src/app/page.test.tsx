// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import QueryProvider from '@/components/QueryProvider';
import { abrirDoZero } from '@/lib/navegar';
import PaginaInicial from './page';

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  fetchMock.mockReset();
});

const abrir = () => render(<PaginaInicial />, { wrapper: QueryProvider });
const responder = (usuario: unknown) => new Response(JSON.stringify({ success: true, data: { usuario } }), { status: 200 });
const ANA = { id: '1', nome: 'Ana', papel: 'funcionario' };

test('mostra "Verificando" e depois o nome e o papel', async () => {
  let soltar: (response: Response) => void = () => {};
  fetchMock.mockReturnValue(new Promise((resolve) => (soltar = resolve)));
  abrir();
  expect(screen.getByText('Verificando o sistema...')).toBeInTheDocument();
  soltar(responder(ANA));
  expect(await screen.findByText('Ana')).toBeInTheDocument();
  expect(screen.getByText('Funcionário')).toBeInTheDocument();
});

test('sem sessão, vai para /entrar', async () => {
  fetchMock.mockResolvedValue(responder(null));
  abrir();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/entrar'));
});

test('5xx mostra que o sistema está fora do ar', async () => {
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ success: false, error: { code: 'ERRO_INTERNO', message: 'x' } }), { status: 500 })
  );
  abrir();
  expect(await screen.findByText('O sistema está fora do ar. Tente de novo em instantes.')).toBeInTheDocument();
});

test('sem internet mostra "Sem conexão", e dois toques em "Tentar de novo" fazem uma consulta só', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  abrir();
  expect(await screen.findByText('Sem conexão com o sistema. Confira sua internet.')).toBeInTheDocument();
  vi.restoreAllMocks();

  fetchMock.mockImplementation(async () => responder(ANA));
  const botao = screen.getByRole('button', { name: 'Tentar de novo' });
  fireEvent.click(botao);
  fireEvent.click(botao);
  expect(await screen.findByText('Ana')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('sair: falha avisa e mantém dentro; sucesso recomeça em /entrar', async () => {
  fetchMock.mockResolvedValueOnce(responder(ANA));
  abrir();
  const botao = await screen.findByRole('button', { name: 'Sair' });
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  fireEvent.click(botao);
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível sair. Confira sua internet e tente de novo.');
  expect(screen.getByText('Ana')).toBeInTheDocument();
  expect(abrirDoZero).not.toHaveBeenCalled();

  fetchMock.mockResolvedValueOnce(responder(null));
  fireEvent.click(botao);
  await waitFor(() => expect(abrirDoZero).toHaveBeenCalledWith('/entrar/'));
});
