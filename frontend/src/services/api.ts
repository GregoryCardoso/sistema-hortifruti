import type { ApiFailure, ApiSuccess, ConviteAberto, Sessao, Usuario } from '@/types/api';

const BASE = '/api';
const TIMEOUT_MS = 15_000;

type ErrorInfo = { code: string; message: string; status?: number; field?: string };

// `message` já vem pronta para a tela. `status` só existe quando o servidor respondeu.
export class ApiRequestError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly field?: string;

  constructor({ code, message, status, field }: ErrorInfo) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.status = status;
    this.field = field;
  }
}

// O servidor nem chegou a responder.
export function semResposta(error: Error): boolean {
  return error instanceof ApiRequestError && ['SEM_CONEXAO', 'TEMPO_ESGOTADO'].includes(error.code);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSuccess<T>(body: unknown): body is ApiSuccess<T> {
  return isObject(body) && body.success === true && 'data' in body;
}

function isFailure(body: unknown): body is ApiFailure {
  return (
    isObject(body) &&
    body.success === false &&
    isObject(body.error) &&
    typeof body.error.code === 'string' &&
    typeof body.error.message === 'string'
  );
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

type RequestOptions = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal };

export async function request<T>(path: string, { method = 'GET', body, signal }: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  // Quem chamou também pode desistir.
  const desistir = () => controller.abort();
  if (signal?.aborted) desistir();
  signal?.addEventListener('abort', desistir);

  let response: Response;
  let text: string;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    // A leitura também conta no limite de tempo.
    text = await response.text();
  } catch {
    throw controller.signal.aborted
      ? new ApiRequestError({ code: 'TEMPO_ESGOTADO', message: 'O sistema demorou para responder. Tente de novo.' })
      : new ApiRequestError({ code: 'SEM_CONEXAO', message: 'Sem conexão com o sistema. Confira sua internet.' });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', desistir);
  }

  const { ok, status } = response;
  const parsed = parseJson(text);
  if (ok && isSuccess<T>(parsed)) return parsed.data;
  if (!ok && isFailure(parsed)) throw new ApiRequestError({ ...parsed.error, status });
  throw new ApiRequestError({
    code: 'RESPOSTA_INVALIDA',
    message: 'O sistema respondeu de um jeito inesperado. Tente de novo.',
    status,
  });
}

export async function getSessao(signal?: AbortSignal): Promise<Usuario | null> {
  return (await request<Sessao>('/sessao', { signal })).usuario;
}

export function entrar(dados: { telefone: string; senha: string }): Promise<Sessao> {
  return request<Sessao>('/sessao', { method: 'POST', body: dados });
}

export function sair(): Promise<Sessao> {
  return request<Sessao>('/sessao', { method: 'DELETE' });
}

// O token vai no corpo, nunca no endereço.
export function abrirConvite(token: string): Promise<ConviteAberto> {
  return request<ConviteAberto>('/convites/abrir', { method: 'POST', body: { token } });
}

export function usarConvite(dados: { token: string; senha: string }): Promise<Sessao> {
  return request<Sessao>('/convites/usar', { method: 'POST', body: dados });
}
