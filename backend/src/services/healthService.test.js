const { checkHealth } = require('./healthService');

const now = () => new Date('2026-12-26T15:00:00.000Z');

test('com o banco no ar, devolve a situação e o horário do relógio', async () => {
  const db = { query: jest.fn().mockResolvedValue({ rows: [] }) };
  await expect(checkHealth(db, { now })).resolves.toEqual({
    status: 'ok',
    banco: 'ok',
    horario: '2026-12-26T15:00:00.000Z',
  });
});

test('com o banco fora, lança 503 e guarda o erro original só em cause', async () => {
  const cause = new Error('connect ECONNREFUSED 127.0.0.1:5432');
  const db = { query: jest.fn().mockRejectedValue(cause) };
  const err = await checkHealth(db, { now }).catch((e) => e);
  expect(err).toMatchObject({ status: 503, code: 'BANCO_INDISPONIVEL', cause });
  expect(err.message).not.toContain('ECONNREFUSED');
});
