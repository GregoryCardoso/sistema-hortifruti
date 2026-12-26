// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import QueryProvider from '@/components/QueryProvider';
import { abrirDoZero } from '@/lib/navegar';
import PaginaConvite from './page';

vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const INVALIDO = 'Este link não vale mais. Peça um novo para quem enviou.';
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const sucesso = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200 });
const recusa = (error: object, status: number) => new Response(JSON.stringify({ success: false, error }), { status });
const convite = (nome: string, trocaDeSenha = false) => sucesso({ nome, telefone: '10900000004', trocaDeSenha });

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  fetchMock.mockReset();
  window.location.hash = '';
});

function abrir(token: string) {
  window.location.hash = token;
  render(<PaginaConvite />, { wrapper: QueryProvider });
}

test('primeira senha: mostra nome e telefone, e o erro da senha fica no campo', async () => {
  fetchMock.mockResolvedValueOnce(convite('João'));
  abrir('abc');
  expect(screen.getByText('Abrindo o link...')).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'Olá, João' })).toBeInTheDocument();
  expect(screen.getByText('Crie uma senha para entrar no sistema.')).toBeInTheDocument();
  expect(screen.getByLabelText('Seu telefone para entrar:')).toHaveValue('(10) 90000-0004');

  const senha = screen.getByLabelText('Nova senha');
  fireEvent.change(senha, { target: { value: '12345678' } });
  fetchMock.mockResolvedValueOnce(recusa({ code: 'SENHA_FACIL', message: 'Esta senha é fácil de adivinhar. Escolha outra.', field: 'senha' }, 400));
  fireEvent.click(screen.getByRole('button', { name: 'Salvar e entrar' }));
  await waitFor(() => expect(senha).toHaveAccessibleDescription(/^Esta senha é fácil de adivinhar/));
  expect(senha).toHaveValue('12345678');
  await waitFor(() => expect(senha).toHaveFocus());

  fetchMock.mockResolvedValueOnce(sucesso({ usuario: { id: '1', nome: 'João', papel: 'cliente' } }));
  fireEvent.click(screen.getByRole('button', { name: 'Salvar e entrar' }));
  await waitFor(() => expect(abrirDoZero).toHaveBeenCalledWith('/'));
});

test('link usado enquanto a pessoa digitava', async () => {
  fetchMock.mockResolvedValueOnce(convite('João', true));
  abrir('abc');
  expect(await screen.findByText('Crie uma nova senha. A antiga deixa de valer.')).toBeInTheDocument();
  const mensagem = 'Este link já foi usado. Entre com seu telefone e senha.';
  fetchMock.mockResolvedValueOnce(recusa({ code: 'CONVITE_USADO', message: mensagem }, 410));
  fireEvent.click(screen.getByRole('button', { name: 'Salvar e entrar' }));
  expect(await screen.findByText(mensagem)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ir para Entrar' })).toHaveAttribute('href', '/entrar');
});

test('sem token, nem pergunta para a API', () => {
  abrir('');
  expect(screen.getByText(INVALIDO)).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});

test('sem conexão, tenta de novo; e outro link na mesma aba troca a tela', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  abrir('abc');
  await screen.findByText('Sem conexão com o sistema. Confira sua internet.');
  fetchMock.mockResolvedValueOnce(convite('João'));
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  fireEvent.change(await screen.findByLabelText('Nova senha'), { target: { value: 'digitada' } });

  fetchMock.mockResolvedValueOnce(convite('Maria'));
  act(() => {
    window.location.hash = 'def';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(await screen.findByRole('heading', { name: 'Olá, Maria' })).toBeInTheDocument();
  expect(screen.getByLabelText('Nova senha')).toHaveValue('');
});
