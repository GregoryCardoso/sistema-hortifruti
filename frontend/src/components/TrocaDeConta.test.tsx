// @vitest-environment jsdom
import { focusManager } from '@tanstack/react-query';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import QueryProvider, { createQueryClient } from '@/components/QueryProvider';
import { abrirDoZero } from '@/lib/navegar';
import { trocarDeConta } from '@/lib/sessao';
import TrocaDeConta from './TrocaDeConta';

vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

let usuario: { id: string } | null;
const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { usuario } }), { status: 200 }));

beforeEach(() => {
  usuario = { id: 'a' };
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function abrir() {
  render(<TrocaDeConta />, { wrapper: QueryProvider });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
}
async function voltarParaOApp(consultas: number) {
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(consultas));
}

test('ao voltar para o app, só recomeça se a pessoa mudou', async () => {
  await abrir();
  await voltarParaOApp(2);
  expect(abrirDoZero).not.toHaveBeenCalled();
  usuario = null;
  await voltarParaOApp(3);
  await waitFor(() => expect(abrirDoZero).toHaveBeenCalledWith('/'));
});

test('recomeça com o aviso de outra aba, mas não com o próprio', async () => {
  await abrir();
  trocarDeConta(createQueryClient(), '/entrar/');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(vi.mocked(abrirDoZero).mock.calls).toEqual([['/entrar/']]);

  const outraAba = new BroadcastChannel('troca-de-conta');
  outraAba.postMessage('trocou');
  await waitFor(() => expect(abrirDoZero).toHaveBeenLastCalledWith('/'));
  outraAba.close();
});

test('recomeça quando a página volta guardada do histórico', async () => {
  await abrir();
  const evento = (nome: string, persisted: boolean) => window.dispatchEvent(Object.assign(new Event(nome), { persisted }));
  evento('pageshow', false);
  expect(abrirDoZero).not.toHaveBeenCalled();
  evento('pagehide', true);
  expect(document.documentElement.style.visibility).toBe('hidden');
  evento('pageshow', true);
  expect(abrirDoZero).toHaveBeenCalledWith('/');
  document.documentElement.style.visibility = '';
});
