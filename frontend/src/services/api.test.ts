import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { abrirConvite, getSessao, request } from './api';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  fetchMock.mockReset();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test('devolve o conteúdo de data e usa /api', async () => {
  const usuario = { id: '1', nome: 'Ana', papel: 'cliente' };
  fetchMock.mockResolvedValue(json({ success: true, data: { usuario } }));
  await expect(getSessao()).resolves.toEqual(usuario);
  expect(fetchMock.mock.calls[0][0]).toBe('/api/sessao');
});

test('o token do convite vai no corpo, nunca no endereço', async () => {
  fetchMock.mockResolvedValue(json({ success: true, data: {} }));
  await abrirConvite('segredo');
  expect(fetchMock.mock.calls[0][0]).toBe('/api/convites/abrir');
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{"token":"segredo"}' });
});

test('repassa o erro da API com code, status e field', async () => {
  fetchMock.mockResolvedValue(json({ success: false, error: { code: 'X', message: 'Oi', field: 'data' } }, 409));
  await expect(request('/x', { method: 'POST', body: { a: 1 } })).rejects.toMatchObject({
    code: 'X',
    message: 'Oi',
    status: 409,
    field: 'data',
  });
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{"a":1}' });
});

test.each([
  ['página HTML com status 200', new Response('<html>', { status: 200 })],
  ['erro 500 em texto', new Response('Internal Server Error', { status: 500 })],
  ['JSON fora do formato', json({ ok: true })],
])('%s vira RESPOSTA_INVALIDA', async (_nome, response) => {
  fetchMock.mockResolvedValue(response);
  await expect(request('/x')).rejects.toMatchObject({ code: 'RESPOSTA_INVALIDA', status: response.status });
});

test('falha de rede vira SEM_CONEXAO', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  await expect(request('/x')).rejects.toMatchObject({ code: 'SEM_CONEXAO', status: undefined });
});

test('depois de 15 s vira TEMPO_ESGOTADO', async () => {
  vi.useFakeTimers();
  fetchMock.mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      })
  );
  const resultado = expect(request('/x')).rejects.toMatchObject({ code: 'TEMPO_ESGOTADO' });
  await vi.advanceTimersByTimeAsync(15_000);
  await resultado;
});
