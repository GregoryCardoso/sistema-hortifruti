// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import QueryProvider from '@/components/QueryProvider';
import PaginaInicial from './page';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const abrir = () => render(<PaginaInicial />, { wrapper: QueryProvider });
const respostaOk = () =>
  new Response(JSON.stringify({ success: true, data: { status: 'ok', banco: 'ok', horario: '' } }), { status: 200 });

test('mostra "Verificando" e depois "Sistema no ar"', async () => {
  let responder: (response: Response) => void = () => {};
  fetchMock.mockReturnValue(new Promise((resolve) => (responder = resolve)));
  abrir();
  expect(screen.getByText('Verificando o sistema...')).toBeInTheDocument();
  responder(respostaOk());
  expect(await screen.findByText('Sistema no ar')).toBeInTheDocument();
});

test('5xx mostra que o sistema está fora do ar', async () => {
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ success: false, error: { code: 'BANCO_INDISPONIVEL', message: 'x' } }), { status: 503 })
  );
  abrir();
  expect(await screen.findByText('O sistema está fora do ar. Tente de novo em instantes.')).toBeInTheDocument();
});

test('sem internet mostra "Sem conexão", mesmo com o navegador dizendo que está offline', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  abrir();
  expect(await screen.findByText('Sem conexão com o sistema. Confira sua internet.')).toBeInTheDocument();
  vi.restoreAllMocks();
});

test('dois toques em "Tentar de novo" fazem uma consulta só', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  abrir();
  await screen.findByText(/Sem conexão/);

  fetchMock.mockImplementation(async () => respostaOk());
  const botao = screen.getByRole('button', { name: 'Tentar de novo' });
  fireEvent.click(botao);
  fireEvent.click(botao);
  expect(await screen.findByText('Sistema no ar')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
