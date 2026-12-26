const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../app');

let dir;
let app;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'front com espaço '));
  const files = {
    'index.html': 'inicio',
    '404.html': 'pagina que falta',
    'sw.js': '//',
    'manifest.webmanifest': '{}',
    '_next/static/a.js': '//',
  };
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  app = createApp({ staticDir: dir });
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

test.each([
  ['/', 'no-cache'],
  ['/sw.js', 'no-cache'],
  ['/manifest.webmanifest', 'no-cache'],
  ['/_next/static/a.js', 'public, max-age=31536000, immutable'],
])('%s sai com o cache certo', async (url, cache) => {
  const res = await request(app).get(url);
  expect(res.status).toBe(200);
  expect(res.headers['cache-control']).toBe(cache);
});

test('página que não existe responde 404 com a página do front', async () => {
  const res = await request(app).get('/nada/').set('Range', 'bytes=0-1');
  expect(res.status).toBe(404);
  expect(res.text).toBe('pagina que falta');
  expect(res.headers['cache-control']).toBe('no-cache');
});

test('endereço malformado responde 400 sem caminho do disco', async () => {
  const res = await request(app).get('/%E0%A4%A');
  expect(res.status).toBe(400);
  expect(res.body).toEqual({
    success: false,
    error: { code: 'REQUISICAO_INVALIDA', message: 'Não foi possível entender o pedido enviado.' },
  });
});

test('sem build, a tela explica e a API continua', async () => {
  const semBuild = createApp({ staticDir: path.join(dir, 'nao-existe'), pool: { query: async () => {} } });
  const tela = await request(semBuild).get('/');
  expect(tela.status).toBe(503);
  expect(tela.text).toContain('npm run build');
  expect((await request(semBuild).get('/api/health')).status).toBe(200);
});
