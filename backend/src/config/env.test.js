const { loadEnv } = require('./env');

const base = { PGHOST: '127.0.0.1', PGUSER: 'pedidos', PGPASSWORD: 'segredo123', PGDATABASE: 'pedidos' };

function messageOf(fn) {
  try {
    fn();
  } catch (err) {
    return err.message;
  }
  throw new Error('era para ter falhado');
}

test('usa os padrões quando as opcionais não existem', () => {
  expect(loadEnv(base)).toEqual({
    host: '127.0.0.1',
    port: 3001,
    db: { host: '127.0.0.1', port: 5432, user: 'pedidos', password: 'segredo123', database: 'pedidos' },
  });
});

test('aceita PORT, HOST e PGPORT', () => {
  const env = loadEnv({ ...base, PORT: '3101', HOST: '0.0.0.0', PGPORT: '5433' });
  expect([env.port, env.host, env.db.port]).toEqual([3101, '0.0.0.0', 5433]);
});

test.each(['PGHOST', 'PGUSER', 'PGPASSWORD', 'PGDATABASE'])('falha sem %s e cita o nome', (name) => {
  for (const value of [undefined, '', '  ']) {
    const message = messageOf(() => loadEnv({ ...base, [name]: value }));
    expect(message).toContain(name);
    expect(message).not.toContain('segredo123');
  }
});

test.each([
  ['PORT', '70000'],
  ['PORT', '-7'],
  ['PGPORT', 'abc987'],
  ['HOST', 'um endereco'],
])('recusa %s inválida sem mostrar o valor', (name, value) => {
  const message = messageOf(() => loadEnv({ ...base, [name]: value }));
  expect(message).toContain(name);
  expect(message).not.toContain(value);
  expect(message).not.toContain('segredo123');
});

test('com NODE_ENV=test, só aceita o banco de testes', () => {
  expect(() => loadEnv({ ...base, NODE_ENV: 'test' })).toThrow('PGDATABASE');
  expect(loadEnv({ ...base, NODE_ENV: 'test', PGDATABASE: 'pedidos_teste' }).db.database).toBe('pedidos_teste');
});

test.each([
  ['pedidos_teste_tmp_123_ab', true],
  ['pedidos_teste_tmp_', false],
  ['pedidos_teste2', false],
  ['x_pedidos_teste_tmp_1', false],
])('com NODE_ENV=test, o banco %s é aceito: %s', (database, aceito) => {
  const carregar = () => loadEnv({ ...base, NODE_ENV: 'test', PGDATABASE: database });
  if (aceito) expect(carregar().db.database).toBe(database);
  else expect(carregar).toThrow('PGDATABASE');
});
