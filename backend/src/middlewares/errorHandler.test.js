const express = require('express');
const request = require('supertest');
const { AppError, ValidationError, NotFoundError, ConflictError } = require('../errors/AppError');
const { errorHandler } = require('./errorHandler');

function respondTo(err) {
  const app = express();
  app.get('/', () => {
    throw err;
  });
  app.use(errorHandler);
  return request(app).get('/');
}

let log;
beforeEach(() => {
  log = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => log.mockRestore());

test.each([
  [new ValidationError('A', 'a'), 400],
  [new NotFoundError('B', 'b'), 404],
  [new ConflictError('C', 'c'), 409],
  [new AppError(503, 'D', 'd'), 503],
])('AppError responde com o próprio status e mensagem', async (err, status) => {
  const res = await respondTo(err);
  expect(res.status).toBe(status);
  expect(res.body).toEqual({ success: false, error: { code: err.code, message: err.message } });
});

test('devolve field só quando existe', async () => {
  const res = await respondTo(new ValidationError('A', 'a', { field: 'data' }));
  expect(res.body.error).toEqual({ code: 'A', message: 'a', field: 'data' });
});

test('erro de biblioteca com status e code não mostra a mensagem original', async () => {
  const err = Object.assign(new Error("ENOENT: no such file, open 'C:\\segredo'"), { status: 404, code: 'ENOENT' });
  const res = await respondTo(err);
  expect(res.status).toBe(404);
  expect(res.body.error).toEqual({
    code: 'REQUISICAO_INVALIDA',
    message: 'Não foi possível entender o pedido enviado.',
  });
});

test('erro inesperado vira 500 genérico e vai inteiro para o log', async () => {
  const err = Object.assign(new Error('relation "x" does not exist'), { code: '42P01' });
  const res = await respondTo(err);
  expect(res.status).toBe(500);
  expect(res.body.error).toEqual({ code: 'ERRO_INTERNO', message: 'Algo deu errado. Tente de novo.' });
  expect(log).toHaveBeenCalledWith(err);
});

test('recusa prevista vai para o log em uma linha; com causa ou 500, vai inteira', async () => {
  await respondTo(new AppError(503, 'SISTEMA_OCUPADO', 'Ocupado.'));
  expect(log).toHaveBeenLastCalledWith('SISTEMA_OCUPADO: Ocupado.');
  for (const err of [new AppError(503, 'BANCO_INDISPONIVEL', 'x', { cause: new Error('porta fechada') }), new AppError(500, 'E', 'e')]) {
    await respondTo(err);
    expect(log).toHaveBeenLastCalledWith(err);
  }
});
