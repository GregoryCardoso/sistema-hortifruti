// RN52 no banco: quem vai da v003 para a v004, e o que cada pessoa lê com o cliente desativado.
const env = require('../env');
const { createClient } = require('../database');
const { migrar } = require('../migrar');
const { lerComo } = require('../transacao');
const { MIGRATIONS } = require('.');
const { criarBanco } = require('../../../tests/bancoTemporario');

let banco;
beforeAll(async () => {
  banco = await criarBanco({ migrar: false });
});
afterAll(() => banco.apagar());

test('a v004 entra sobre a v003, e só a pessoa do cliente desativado deixa de ler', async () => {
  const { pool } = banco;
  const client = createClient({ ...env.db, database: banco.nome });
  await client.connect();
  const ids = {};
  const lidos = async (nome, tabela) => (await lerComo(pool, ids[nome], (db) => db.query(`select nome from ${tabela} order by nome`))).rows.map((r) => r.nome);
  try {
    await migrar(client, MIGRATIONS.slice(0, 3));
    await pool.query(`
      insert into clientes (nome, telefone, ativo) values ('Fechado', '1', false), ('Aberto', '2', true);
      insert into perfis (nome, telefone, papel) values ('Tio', '3', 'admin');
      insert into perfis (nome, telefone, papel, cliente_id) select 'De ' || nome, telefone, 'cliente', id from clientes;`);
    for (const { id, nome } of (await pool.query('select id, nome from perfis')).rows) ids[nome] = id;
    expect(await lidos('De Fechado', 'perfis')).toEqual(['De Fechado']);
    expect((await migrar(client)).aplicadas).toContain(4);
  } finally {
    await client.end();
  }

  for (const tabela of ['perfis', 'clientes', 'unidades']) expect(await lidos('De Fechado', tabela)).toEqual([]);
  expect(await lidos('De Aberto', 'perfis')).toEqual(['De Aberto']);
  expect(await lidos('De Aberto', 'clientes')).toEqual(['Aberto']);
  expect(await lidos('Tio', 'clientes')).toEqual(['Aberto', 'Fechado']);
  await pool.query('update clientes set ativo = true');
  expect(await lidos('De Fechado', 'clientes')).toEqual(['Fechado']);

  // `create or replace` não pode devolver a permissão a todos.
  const { rows } = await pool.query(`
    select has_function_privilege('app_leitura', f, 'execute') as leitura,
           (select bool_or(a.grantee = 0) from pg_proc p, aclexplode(p.proacl) a where p.oid = f::regprocedure) as todos
    from unnest(array['meu_papel()', 'meu_cliente()']) f`);
  expect(rows).toEqual([{ leitura: true, todos: false }, { leitura: true, todos: false }]);
});
