const request = require('supertest');
const { createApp } = require('../src/app');
const { AppError, ValidationError, NotFoundError, ConflictError } = require('../src/errors/AppError');

const pool = { query: async () => ({ rows: [] }) };
const app = createApp({ pool });

// `now` roda dentro da rota: é um jeito de provocar erro sem mudar o app.
function appQueFalha(err) {
  return createApp({
    pool,
    now: () => {
      throw err;
    },
  });
}

let log;
beforeEach(() => {
  log = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

function expectErro(res, status, error) {
  expect(res.status).toBe(status);
  expect(res.body).toEqual({ success: false, error });
  expect(res.headers['content-type']).toMatch(/^application\/json/);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.text).not.toMatch(/node_modules|[A-Z]:\\|\bat .+:\d+:\d+|SyntaxError/);
}

const NAO_ENCONTRADA = { code: 'ROTA_NAO_ENCONTRADA', message: 'Endereço não encontrado.' };

test.each(['/api', '/api/nao-existe', '/api/health/outra'])('get %s responde 404 em JSON', async (url) => {
  expectErro(await request(app).get(url), 404, NAO_ENCONTRADA);
});

test.each([
  ['post', '/api/health'],
  ['delete', '/api/nao-existe'],
])('%s %s responde 403 sem Origin e 404 com a origem certa, em JSON', async (metodo, url) => {
  expectErro(await request(app)[metodo](url), 403, {
    code: 'ORIGEM_RECUSADA',
    message: 'Abra o sistema pelo endereço certo e tente de novo.',
  });
  const certa = await request(app)[metodo](url).set({ Host: 'localhost', Origin: 'http://localhost' });
  expectErro(certa, 404, NAO_ENCONTRADA);
});

test('JSON inválido responde 400', async () => {
  const res = await request(app).post('/api/x').set('Content-Type', 'application/json').send('{"a":');
  expectErro(res, 400, { code: 'JSON_INVALIDO', message: 'Os dados enviados estão com erro.' });
});

test('corpo acima do limite responde 413', async () => {
  const res = await request(app).post('/api/x').send({ texto: 'a'.repeat(150 * 1024) });
  expectErro(res, 413, { code: 'CORPO_GRANDE_DEMAIS', message: 'O envio é grande demais.' });
});

test.each([
  ['Content-Encoding', 'inventada'],
  ['Content-Type', 'application/json; charset=inventado'],
])('%s não aceito responde 415', async (nome, valor) => {
  const res = await request(app).post('/api/x').set('Content-Type', 'application/json').set(nome, valor).send('{}');
  expectErro(res, 415, { code: 'TIPO_NAO_SUPORTADO', message: 'Tipo de envio não aceito.' });
});

test('outro 4xx de biblioteca não mostra a mensagem original', async () => {
  const err = Object.assign(new Error('C:\\segredo\\arquivo.js'), { status: 422, code: 'QUALQUER' });
  expectErro(await request(appQueFalha(err)).get('/api/health'), 422, {
    code: 'REQUISICAO_INVALIDA',
    message: 'Não foi possível entender o pedido enviado.',
  });
});

test.each([
  ['erro comum', new Error('select * from segredo em C:\\pasta\\x.js')],
  ['erro com status 500 e code', Object.assign(new Error('segredo'), { status: 500, code: 'VAZOU' })],
  ['texto lançado', 'segredo'],
])('%s responde 500 com texto fixo e vai para o log', async (_nome, err) => {
  expectErro(await request(appQueFalha(err)).get('/api/health'), 500, {
    code: 'ERRO_INTERNO',
    message: 'Algo deu errado. Tente de novo.',
  });
  expect(log).toHaveBeenCalledWith(err);
});

test.each([
  [400, new ValidationError('CAMPO_INVALIDO', 'Confira a data.', { field: 'dataEntrega' }), 'dataEntrega'],
  [404, new NotFoundError('NAO_ACHOU', 'Não encontrado.'), undefined],
  [409, new ConflictError('CONFLITO', 'Já existe.'), undefined],
  [418, new AppError(418, 'OUTRO', 'Mensagem pronta.', { cause: new Error('segredo') }), undefined],
])('AppError %i devolve code, message e field só quando existe', async (status, err, field) => {
  const esperado = { code: err.code, message: err.message, ...(field && { field }) };
  const res = await request(appQueFalha(err)).get('/api/health');
  expectErro(res, status, esperado);
  expect('field' in res.body.error).toBe(Boolean(field));
});
