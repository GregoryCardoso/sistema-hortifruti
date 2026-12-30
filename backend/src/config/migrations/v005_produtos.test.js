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

async function comCliente(fn) {
  const client = createClient({ ...env.db, database: banco.nome });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}
// Desfaz a v011 e da v009 à v005, para chegar a um banco na v004 com os dados de exemplo.
const voltarParaV004 = () =>
  banco.pool.query(`${DESFAZER_V011}
    drop function e_da_equipe(uuid); drop index edicoes_por_item; alter table unidades drop column aceita_fracao; alter table pedido_itens drop column nome, drop column unidade, drop column conteudo; alter table pedidos drop column versao;
    drop index clientes_nome_unico, enderecos_descricao_unica, unidades_nome_unico, produtos_nome_unico; drop function chave_do_nome(text);
    alter table clientes drop column versao; alter table enderecos drop column versao; alter table perfis drop column versao;
    alter table produtos drop column versao; delete from migracoes where versao >= 5`);

test('entra sobre a v004 com os dados de exemplo e não dá a função a ninguém', async () => {
  await criarExemplo({ ...env.db, database: banco.nome });
  await voltarParaV004();
  const antes = (await banco.pool.query('select * from produtos order by id')).rows;
  expect((await comCliente((client) => migrar(client, MIGRATIONS.slice(0, 5)))).aplicadas).toEqual([5]);
  expect((await banco.pool.query('select * from produtos order by id')).rows).toEqual(antes.map((p) => ({ ...p, versao: 1 })));

  const { rows } = await banco.pool.query(`
    select has_function_privilege('app_leitura', p.oid, 'execute') as leitura,
           (select bool_or(a.grantee = 0) from aclexplode(p.proacl) a) as todos
    from pg_proc p where p.proname = 'chave_do_nome'`);
  expect(rows).toEqual([{ leitura: false, todos: false }]);
  const admin = (await banco.pool.query("select id from perfis where papel = 'admin'")).rows[0].id;
  expect((await lerComo(banco.pool, admin, (db) => db.query('select nome, versao from produtos'))).rowCount).toBe(5);
});

test('com nome repetido, falha e não muda nada', async () => {
  await voltarParaV004();
  await banco.pool.query("insert into produtos (nome) values ('Rúcula'), ('RUCULA ')");
  await expect(comCliente((client) => migrar(client))).rejects.toThrow('A migração 5 (produtos) falhou e foi desfeita');
  const { rows } = await banco.pool.query("select to_regproc('chave_do_nome') as f, (select max(versao) from migracoes) as versao, (select count(*)::int from produtos) as n");
  expect(rows).toEqual([{ f: null, versao: 4, n: 2 }]);
});

test.each(['unidades', 'produtos'])('%s: o banco barra o mesmo nome com outra escrita', async (tabela) => {
  const inserir = (nome) => banco.pool.query(`insert into ${tabela} (nome) values ($1)`, [nome]);
  await inserir('Pé de Moça');
  for (const nome of ['pé de moça', 'PE DE MOCA', 'Pe\u0301 de Moc\u0327a', '  Pé  de\tMoça ']) {
    await expect(inserir(nome)).rejects.toMatchObject({ code: '23505' });
  }
  await inserir('Pé de Moço');
});
