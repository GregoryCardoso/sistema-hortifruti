// RN60 no banco: a v011 sobre a v010, quem lê a tabela e o que a função entrega.
const env = require('../env');
const { createClient } = require('../database');
const { criarExemplo } = require('../exemplo');
const { migrar } = require('../migrar');
const { lerComo } = require('../transacao');
const { MIGRATIONS } = require('.');
const { DESFAZER_V011, criarBanco } = require('../../../tests/bancoTemporario');

let banco;
beforeEach(async () => {
  banco = await criarBanco();
});
afterEach(() => banco.apagar());
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

test('sobre a v010 com os dados de exemplo: cria a tabela vazia e não muda mais nada', async () => {
  const config = { ...env.db, database: banco.nome };
  await criarExemplo(config);
  await sql(`${DESFAZER_V011} delete from migracoes where versao >= 11`);
  const ler = () => Promise.all(['clientes', 'perfis', 'notas', 'pedidos', 'pedido_itens', 'coletas'].map((t) => sql(`select * from ${t} order by id`)));
  const antes = await ler();
  const client = createClient(config);
  await client.connect();
  try {
    expect((await migrar(client, MIGRATIONS.slice(0, 11))).aplicadas).toEqual([11]);
    expect(await ler()).toEqual(antes);
    expect(await sql('select * from fornecedores')).toEqual([]);
    await migrar(client, MIGRATIONS);
  } finally {
    await client.end();
  }
  expect((await criarExemplo(config)).notasCriadas).toBe(0);
});

test('só o admin lê a tabela; a função dá ao funcionário id, nome e ativo, e nada ao cliente nem a quem foi desativado', async () => {
  await sql(`
    insert into clientes (nome, telefone) values ('Mercado', '1');
    insert into perfis (nome, telefone, papel, ativo) values ('Tio', '2', 'admin', true), ('Ana', '3', 'funcionario', true), ('Saiu', '4', 'funcionario', false);
    insert into perfis (nome, telefone, papel, cliente_id) select 'Bia', '5', 'cliente', id from clientes;
    insert into fornecedores (nome, telefone, documento, ativo) values ('Seu João', '10900000001', '529.982.247-25', true), ('Maria', null, null, false)`);
  const pessoas = Object.fromEntries((await sql('select id, nome from perfis')).map((p) => [p.nome, p.id]));
  const nomes = await sql('select id, nome, ativo from fornecedores order by nome');
  const ler = async (nome) =>
    lerComo(banco.pool, pessoas[nome], async (db) => [
      (await db.query('select nome, documento from fornecedores order by nome')).rows,
      (await db.query('select * from fornecedores_da_coleta() order by nome')).rows,
    ]);
  expect(await ler('Tio')).toEqual([[{ nome: 'Maria', documento: null }, { nome: 'Seu João', documento: '529.982.247-25' }], nomes]);
  expect(await ler('Ana')).toEqual([[], nomes]);
  for (const nome of ['Bia', 'Saiu']) expect([nome, await ler(nome)]).toEqual([nome, [[], []]]);
});

test('só app_leitura executa a função, com search_path fixo', async () => {
  expect(
    await sql(`select has_function_privilege('app_leitura', p.oid, 'execute') as leitura, p.proconfig as config,
                      (select bool_or(a.grantee = 0) from aclexplode(p.proacl) a) as todos
               from pg_proc p where p.proname = 'fornecedores_da_coleta'`)
  ).toEqual([{ leitura: true, config: ['search_path=""'], todos: false }]);
});
