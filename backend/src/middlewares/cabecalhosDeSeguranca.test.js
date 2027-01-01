const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../app');

const SEMPRE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'content-security-policy': "frame-ancestors 'none'" };
let pasta;
let app;
beforeAll(() => {
  pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pedidos cabecalhos '));
  for (const nome of ['index.html', '404.html', 'sw.js']) fs.writeFileSync(path.join(pasta, nome), 'x');
  app = createApp({ pool: { query: async () => ({ rows: [] }) }, staticDir: pasta });
});
afterAll(() => fs.rmSync(pasta, { recursive: true, force: true }));

test.each([
  ['tela', 'get', '/', 200], ['arquivo', 'get', '/sw.js', 200], ['tela que não existe', 'get', '/nada/', 404], ['API', 'get', '/api/sessao', 200],
  ['sem sessão', 'get', '/api/notas', 401], ['rota que não existe', 'get', '/api/nada', 404], ['origem recusada', 'post', '/api/sessao', 403],
])('%s sai com os cabeçalhos, e o de https só com https', async (_nome, metodo, url, status) => {
  const http = await request(app)[metodo](url);
  expect([http.status, http.headers]).toEqual([status, expect.objectContaining(SEMPRE)]);
  expect(http.headers).not.toHaveProperty('strict-transport-security');
  // Como chega pelo proxy, que é quem tem o certificado.
  const https = await request(app)[metodo](url).set('X-Forwarded-Proto', 'https');
  expect(https.headers).toMatchObject({ ...SEMPRE, 'strict-transport-security': 'max-age=31536000' });
});

test('corpo que não é JSON também', async () => {
  const res = await request(app).post('/api/sessao').set('Content-Type', 'application/json').send('{');
  expect([res.status, res.headers]).toEqual([400, expect.objectContaining(SEMPRE)]);
});
