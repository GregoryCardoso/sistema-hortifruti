const express = require('express');
const request = require('supertest');
const { conferirOrigem } = require('./conferirOrigem');
const { errorHandler } = require('./errorHandler');
const routes = require('../routes');
const { createApp } = require('../app');

const app = createApp({ pool: { query: async () => ({ rows: [] }) } });

test('rota de escrita criada depois, sem nada na própria linha, também exige Origin', async () => {
  const executar = jest.fn((req, res) => res.json({ success: true, data: {} }));
  // Entra direto no roteador, como uma fatia futura faria.
  routes.post('/rota-de-teste', executar);
  try {
    const recusada = await request(app).post('/api/rota-de-teste');
    expect([recusada.status, recusada.body.error.code]).toEqual([403, 'ORIGEM_RECUSADA']);
    expect(executar).not.toHaveBeenCalled();
    await request(app).post('/api/rota-de-teste').set({ Host: 'localhost', Origin: 'http://localhost' }).expect(200);
  } finally {
    routes.stack.pop();
  }
});

test('escrita sem Origin em rota que não existe também é recusada, e leitura passa', async () => {
  await request(app).delete('/api/nao-existe').expect(403);
  await request(app).get('/api/nao-existe').expect(404);
});

test.each(['put', 'patch', 'post', 'delete'])('%s sem Origin é recusado', async (metodo) => {
  const proprio = express().use(conferirOrigem, (req, res) => res.end());
  proprio.use(errorHandler);
  await request(proprio)[metodo]('/').expect(403);
});
