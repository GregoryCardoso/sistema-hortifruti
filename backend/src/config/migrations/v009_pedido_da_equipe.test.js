// O cliente sabe se o pedido é da equipe, e mais nada: nem o nome de quem fez, nem pelo banco.
const env = require('../env');
const { createClient } = require('../database');
const { criarExemplo } = require('../exemplo');
const { migrar } = require('../migrar');
const { lerComo } = require('../transacao');
const { MIGRATIONS } = require('.');
const { DESFAZER_V010, criarBanco } = require('../../../tests/bancoTemporario');

let banco;
beforeEach(async () => {
  banco = await criarBanco();
});
afterEach(() => banco.apagar());
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

test('sobre a v008 com os dados de exemplo: cria a função e não muda mais nada', async () => {
  const config = { ...env.db, database: banco.nome };
  await criarExemplo(config);
  await sql(`${DESFAZER_V010} drop function e_da_equipe(uuid); delete from migracoes where versao >= 9`);
  const ler = () => Promise.all(['perfis', 'notas', 'pedidos', 'pedido_itens'].map((t) => sql(`select * from ${t} order by id`)));
  const antes = await ler();
  const client = createClient(config);
  await client.connect();
  try {
    expect((await migrar(client, MIGRATIONS.slice(0, 9))).aplicadas).toEqual([9]);
    expect(await ler()).toEqual(antes);
    await migrar(client, MIGRATIONS);
  } finally {
    await client.end();
  }
  const [perfis, notas, ...outras] = antes;
  expect(await ler()).toEqual([perfis.map((perfil) => ({ ...perfil, fornecedor_id: null })), notas.map((nota) => ({ ...nota, repetida_no_dia: false, endereco_entregue: nota.status === 'entregue' ? expect.any(String) : null })), ...outras]);
  expect((await criarExemplo(config)).notasCriadas).toBe(0);
});

test('responde certo para cada papel, também do desativado, e o cliente continua sem ler o perfil da equipe', async () => {
  await sql(`
    insert into clientes (nome, telefone) values ('Mercado', '1');
    insert into perfis (nome, telefone, papel) values ('Tio', '2', 'admin'), ('Ana', '3', 'funcionario');
    insert into perfis (nome, telefone, papel, cliente_id) select 'Bia', '4', 'cliente', id from clientes;
    insert into perfis (nome, telefone, papel, cliente_id) select 'Caio', '5', 'cliente', id from clientes;
    update perfis set ativo = false where nome in ('Ana', 'Caio')`);
  const ids = Object.fromEntries((await sql('select id, nome from perfis')).map((p) => [p.nome, p.id]));
  const lido = await lerComo(banco.pool, ids.Bia, async (db) => ({
    perfis: (await db.query('select nome from perfis')).rows,
    daEquipe: (await db.query('select n as nome, e_da_equipe(id) as sim from unnest($1::text[], $2::uuid[]) t(n, id) order by n', [Object.keys(ids), Object.values(ids)])).rows,
  }));
  expect(lido.perfis).toEqual([{ nome: 'Bia' }]);
  expect(lido.daEquipe).toEqual([{ nome: 'Ana', sim: true }, { nome: 'Bia', sim: false }, { nome: 'Caio', sim: false }, { nome: 'Tio', sim: true }]);
});

test('só app_leitura executa, com search_path fixo', async () => {
  expect(
    await sql(`select has_function_privilege('app_leitura', p.oid, 'execute') as leitura, p.proconfig as config,
                      (select bool_or(a.grantee = 0) from aclexplode(p.proacl) a) as todos
               from pg_proc p where p.proname = 'e_da_equipe'`)
  ).toEqual([{ leitura: true, config: ['search_path=""'], todos: false }]);
});
