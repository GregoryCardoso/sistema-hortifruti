// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import QueryProvider from '@/components/QueryProvider';
import PaginaInicial from './page';

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  fetchMock.mockReset();
});

const abrir = () => render(<PaginaInicial />, { wrapper: QueryProvider });
const responder = (usuario: unknown) => new Response(JSON.stringify({ success: true, data: { usuario } }), { status: 200 });
const ANA = { id: '1', nome: 'Ana', papel: 'funcionario' };
const guardarAna = () => localStorage.setItem('quem-entrou', JSON.stringify({ usuario: ANA, em: Date.now() }));

test('mostra "Verificando" e depois encaminha para a tela inicial, sem mostrar o nome', async () => {
  let soltar: (response: Response) => void = () => {};
  fetchMock.mockReturnValue(new Promise((resolve) => (soltar = resolve)));
  abrir();
  expect(screen.getByText('Verificando o sistema...')).toBeInTheDocument();
  expect(router.replace).not.toHaveBeenCalled();
  soltar(responder(ANA));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/hoje/'));
  expect(screen.getByText('Verificando o sistema...')).toBeInTheDocument();
  expect(screen.queryByText('Ana')).not.toBeInTheDocument();
});

test('o admin vai para Pedidos', async () => {
  fetchMock.mockResolvedValue(responder({ ...ANA, papel: 'admin' }));
  abrir();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/pedidos/'));
});

test('sem sessão, esquece quem estava guardado e vai para Entrar', async () => {
  guardarAna();
  fetchMock.mockResolvedValue(responder(null));
  abrir();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/entrar/'));
  expect(localStorage.length).toBe(0);
});

test('5xx mostra que o sistema está fora do ar', async () => {
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ success: false, error: { code: 'ERRO_INTERNO', message: 'x' } }), { status: 500 })
  );
  abrir();
  expect(await screen.findByText('O sistema está fora do ar. Tente de novo em instantes.')).toBeInTheDocument();
});

test('sem internet mostra "Sem conexão", e dois toques em "Tentar de novo" fazem uma consulta só', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  abrir();
  expect(await screen.findByText('Sem conexão com o sistema. Confira sua internet.')).toBeInTheDocument();

  fetchMock.mockImplementation(async () => responder(ANA));
  const botao = screen.getByRole('button', { name: 'Tentar de novo' });
  fireEvent.click(botao);
  fireEvent.click(botao);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/hoje/'));
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('sem internet, com alguém guardado, encaminha com o guardado', async () => {
  guardarAna();
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  abrir();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/hoje/'));
});
