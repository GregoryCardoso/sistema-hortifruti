const net = require('net');
const request = require('supertest');
const env = require('../src/config/env');
const { createPool } = require('../src/config/database');
const { createApp } = require('../src/app');
const { closedPort } = require('./helpers');

const FORA_DO_AR = {
  success: false,
  error: { code: 'BANCO_INDISPONIVEL', message: 'O sistema está fora do ar. Tente de novo em instantes.' },
};
const now = () => new Date('2026-12-26T15:00:00.000Z');
const OK = { success: true, data: { status: 'ok', banco: 'ok', horario: '2026-12-26T15:00:00.000Z' } };

const pools = [];
function pool(overrides) {
  const created = createPool({ ...env.db, ...overrides });
  pools.push(created);
  return created;
}

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(async () => {
  jest.restoreAllMocks();
  await Promise.all(pools.splice(0).map((p) => p.end()));
});

async function expectForaDoAr(app, limiteMs = 5000) {
  const inicio = Date.now();
  const res = await request(app).get('/api/health');
  expect(Date.now() - inicio).toBeLessThan(limiteMs);
  expect(res.status).toBe(503);
  expect(res.body).toEqual(FORA_DO_AR);
  expect(res.headers['cache-control']).toBe('no-store');
}

test('os testes usam o banco pedidos_teste', async () => {
  const { rows } = await pool().query('select current_database() as nome');
  expect(rows).toEqual([{ nome: 'pedidos_teste' }]);
});

test('com o banco no ar, responde 200 com o horário do relógio injetado', async () => {
  const res = await request(createApp({ pool: pool(), now })).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual(OK);
  expect(res.headers['content-type']).toMatch(/^application\/json/);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.headers).not.toHaveProperty('x-powered-by');
});

test('50 consultas ao mesmo tempo respondem 200', async () => {
  const server = createApp({ pool: pool(), now }).listen(0, '127.0.0.1');
  try {
    const respostas = await Promise.all(Array.from({ length: 50 }, () => request(server).get('/api/health')));
    expect(respostas.map((r) => r.status)).toEqual(Array(50).fill(200));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('banco em porta fechada responde 503 sem detalhe, e o app continua', async () => {
  const app = createApp({ pool: pool({ host: '127.0.0.1', port: await closedPort() }), now });
  await expectForaDoAr(app);
  await expectForaDoAr(app);
});

test('senha recusada pelo banco responde 503 sem detalhe', async () => {
  await expectForaDoAr(createApp({ pool: pool({ password: 'senha-errada-de-teste' }), now }));
});

test('banco que aceita a conexão e não responde: 503 em até 5 s, também com várias consultas', async () => {
  const sockets = new Set();
  const mudo = net.createServer((s) => {
    sockets.add(s);
    s.on('error', () => {});
  });
  await new Promise((resolve) => mudo.listen(0, '127.0.0.1', resolve));
  try {
    const app = createApp({ pool: pool({ host: '127.0.0.1', port: mudo.address().port }), now });
    // Mais consultas do que conexões no pool: as que ficam na fila também respeitam o limite.
    await Promise.all(Array.from({ length: 15 }, () => expectForaDoAr(app)));
  } finally {
    sockets.forEach((s) => s.destroy());
    await new Promise((resolve) => mudo.close(resolve));
  }
});

// Um intermediário entre o app e o banco simula parar e religar, sem tocar no contêiner.
test('banco para e volta com o app no ar: o app se recupera sozinho', async () => {
  const sockets = new Set();
  const criarPonte = () =>
    net.createServer((cliente) => {
      const banco = net.connect(env.db.port, env.db.host);
      for (const s of [cliente, banco]) {
        sockets.add(s);
        s.on('error', () => {});
      }
      cliente.pipe(banco).pipe(cliente);
    });
  const parar = (ponte) => {
    sockets.forEach((s) => s.destroy());
    sockets.clear();
    return new Promise((resolve) => ponte.close(resolve));
  };

  let ponte = criarPonte();
  await new Promise((resolve) => ponte.listen(0, '127.0.0.1', resolve));
  const { port } = ponte.address();
  try {
    const app = createApp({ pool: pool({ host: '127.0.0.1', port }), now });
    expect((await request(app).get('/api/health')).status).toBe(200);
    await parar(ponte);
    await expectForaDoAr(app);
    ponte = criarPonte();
    await new Promise((resolve) => ponte.listen(port, '127.0.0.1', resolve));
    expect((await request(app).get('/api/health')).body).toEqual(OK);
  } finally {
    await parar(ponte);
  }
});
