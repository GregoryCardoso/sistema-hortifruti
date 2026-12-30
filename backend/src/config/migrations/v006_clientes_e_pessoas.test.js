const env = require('../env');
const { createClient } = require('../database');
const { criarExemplo } = require('../exemplo');
const { migrar } = require('../migrar');
const { lerComo } = require('../transacao');
const { MIGRATIONS } = require('.');
const { DESFAZER_V010, criarBanco } = require('../../../tests/bancoTemporario');

const ATE_V005 = MIGRATIONS.slice(0, 5);
const ATE_V006 = MIGRATIONS.slice(0, 6);

let banco;
beforeEach(async () => {
  banco = await criarBanco();
});
afterEach(() => banco.apagar());
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

async function migrarAte(migrations) {
  const client = createClient({ ...env.db, database: banco.nome });
  await client.connect();
  try {
    return (await migrar(client, migrations)).aplicadas;
  } finally {
    await client.end();
  }
}
// Desfaz a v011, a v010, a v009, a v008, a v007 e a v006 e refaz a v005, com a função antiga e os dados que já estão no banco.
async function voltarParaV005() {
  await sql(`${DESFAZER_V010}
    drop function e_da_equipe(uuid); drop index edicoes_por_item; alter table unidades drop column aceita_fracao; alter table pedido_itens drop column nome, drop column unidade, drop column conteudo; alter table pedidos drop column versao;
    drop index clientes_nome_unico, enderecos_descricao_unica, unidades_nome_unico, produtos_nome_unico; drop function chave_do_nome(text);
    alter table clientes drop column versao; alter table enderecos drop column versao; alter table perfis drop column versao;
    alter table produtos drop column versao; delete from migracoes where versao >= 5`);
  expect(await migrarAte(ATE_V005)).toEqual([5]);
}

test('entra sobre a v005 com os dados de exemplo, que continuam iguais, e não dá a função a ninguém', async () => {
  const config = { ...env.db, database: banco.nome };
  await criarExemplo(config);
  await voltarParaV005();
  const TABELAS = ['clientes', 'enderecos', 'perfis'];
  const ler = async () => Object.fromEntries(await Promise.all(TABELAS.map(async (t) => [t, await sql(`select * from ${t} order by id`)])));
  const antes = await ler();
  expect(await migrarAte(ATE_V006)).toEqual([6]);
  const depois = await ler();
  for (const tabela of TABELAS) expect(depois[tabela]).toEqual(antes[tabela].map((linha) => ({ ...linha, versao: 1 })));

  // `create or replace` não pode devolver a permissão a todos.
  expect(
    await sql(`select has_function_privilege('app_leitura', p.oid, 'execute') as leitura,
                      (select bool_or(a.grantee = 0) from aclexplode(p.proacl) a) as todos
               from pg_proc p where p.proname = 'chave_do_nome'`)
  ).toEqual([{ leitura: false, todos: false }]);
  const admin = antes.perfis.find((p) => p.papel === 'admin').id;
  expect((await lerComo(banco.pool, admin, (db) => db.query('select versao from clientes'))).rowCount).toBe(2);
  await migrarAte(MIGRATIONS);
  expect((await criarExemplo(config)).notasCriadas).toBe(0);
});

test.each([
  ['unidades', "insert into unidades (nome) values ('Fardo'), (E'\\tFARDO\\n')"],
  ['clientes', "insert into clientes (nome, telefone) values ('Mercado do João', '1'), ('mercado  do joao ', '2')"],
  ['enderecos', "with c as (insert into clientes (nome, telefone) values ('A', '1') returning id) insert into enderecos (cliente_id, descricao) select id, d from c, unnest(array['Rua A, 1', 'RUA A,  1']) d"],
])('com %s repetidos, falha e não muda nada', async (tabela, inserir) => {
  await voltarParaV005();
  await sql(inserir);
  const estado = () => sql(`
    select (select prosrc from pg_proc where proname = 'chave_do_nome') as funcao, (select max(versao) from migracoes) as versao,
           (select count(*)::int from ${tabela}) as linhas,
           (select count(*)::int from information_schema.columns where table_schema = 'public' and column_name = 'versao') as colunas,
           (select array_agg(indexname::text order by indexname) from pg_indexes where schemaname = 'public') as indices`);
  const antes = await estado();
  expect(antes[0].versao).toBe(5);
  await expect(migrarAte(ATE_V006)).rejects.toMatchObject({
    message: expect.stringContaining('A migração 6 (clientes_e_pessoas) falhou e foi desfeita'),
    cause: { code: '23505' },
  });
  expect(await estado()).toEqual(antes);
});

test('tabulação e quebra de linha nas pontas não criam outro nome, nem contra linha anterior à v006', async () => {
  await voltarParaV005();
  await sql("insert into unidades (nome) values (E'\\tPé de Moça\\n'); insert into produtos (nome) values (E'Pé de Moça\\t')");
  await migrarAte(ATE_V006);
  await sql("insert into clientes (nome, telefone) values (E'\\nPé de Moça', '1')");
  for (const nome of ['Pé de Moça', 'PE DE MOCA', '\tpé  de moça\n', 'Pe\u0301 de\nMoc\u0327a']) {
    for (const inserir of ['unidades (nome) values ($1)', 'produtos (nome) values ($1)', "clientes (nome, telefone) values ($1, '2')"]) {
      await expect(sql(`insert into ${inserir}`, [nome])).rejects.toMatchObject({ code: '23505' });
    }
  }
});

test('endereço igual é barrado só no mesmo cliente', async () => {
  const [a, b] = await sql("insert into clientes (nome, telefone) values ('A', '1'), ('B', '1') returning id");
  const inserir = (cliente, descricao) => sql('insert into enderecos (cliente_id, descricao) values ($1, $2)', [cliente.id, descricao]);
  await inserir(a, 'Rua São João, 10');
  await expect(inserir(a, ' rua sao  joao, 10\t')).rejects.toMatchObject({ code: '23505', constraint: 'enderecos_descricao_unica' });
  await inserir(b, 'Rua São João, 10');
  await inserir(a, 'Rua São João, 100');
});
