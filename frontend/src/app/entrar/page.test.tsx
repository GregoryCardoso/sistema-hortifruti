// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import QueryProvider from '@/components/QueryProvider';
import { abrirDoZero } from '@/lib/navegar';
import PaginaEntrar from './page';

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const ANA = { id: '1', nome: 'Ana', papel: 'cliente' };
const resposta = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const recusa = (error: object, status: number) => resposta({ success: false, error }, status);

let sessao: unknown;
const login = vi.fn<() => Promise<Response>>();
beforeEach(() => {
  sessao = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) =>
      init.method === 'POST' ? login() : resposta({ success: true, data: { usuario: sessao } })
    )
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  login.mockReset();
});

const abrir = () => render(<PaginaEntrar />, { wrapper: QueryProvider });
const telefone = () => screen.getByLabelText<HTMLInputElement>('Telefone com DDD');
const senha = () => screen.getByLabelText<HTMLInputElement>('Senha');
const enviar = () => fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
function preencher() {
  fireEvent.change(telefone(), { target: { value: '(10) 90000-0001' } });
  fireEvent.change(senha(), { target: { value: 'errada' } });
}

test('quem já tem sessão vai para o início', async () => {
  sessao = ANA;
  abrir();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
});

test('campo vazio avisa sem chamar a API', () => {
  abrir();
  enviar();
  expect(screen.getAllByText('Preencha este campo.')).toHaveLength(2);
  expect(telefone()).toHaveFocus();
  expect(telefone()).toHaveAccessibleDescription('Preencha este campo.');
  expect(login).not.toHaveBeenCalled();
});

test('erro geral e erro de campo mantêm o que foi digitado', async () => {
  login.mockResolvedValueOnce(recusa({ code: 'LOGIN_INVALIDO', message: 'Telefone ou senha errados.' }, 401));
  abrir();
  preencher();
  enviar();
  expect(await screen.findByRole('alert')).toHaveTextContent('Telefone ou senha errados.');
  login.mockResolvedValueOnce(recusa({ code: 'TELEFONE_INVALIDO', message: 'Digite o telefone com DDD.', field: 'telefone' }, 400));
  enviar();
  await waitFor(() => expect(telefone()).toHaveAccessibleDescription('Digite o telefone com DDD.'));
  expect(telefone()).toHaveFocus();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect([telefone().value, senha().value]).toEqual(['(10) 90000-0001', 'errada']);
});

test('toque duplo envia uma vez, e depois de entrar continua carregando', async () => {
  login.mockResolvedValue(resposta({ success: true, data: { usuario: ANA } }));
  abrir();
  preencher();
  enviar();
  enviar();
  await waitFor(() => expect(abrirDoZero).toHaveBeenCalledWith('/'));
  enviar();
  expect(login).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Entrar' })).toHaveAttribute('aria-busy', 'true');
});

test('"Mostrar senha" mostra e esconde', () => {
  abrir();
  expect(senha().type).toBe('password');
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }));
  expect(senha().type).toBe('text');
  fireEvent.click(screen.getByRole('button', { name: 'Esconder senha' }));
  expect(senha().type).toBe('password');
});
