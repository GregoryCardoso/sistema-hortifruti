// A v024 sobre a v023: nenhuma tabela, política ou função que existe muda, as quatro novas são só de app_leitura, e rodar de novo não faz nada.
const env = require('../env');
const { createClient } = require('../database');
const { criarExemplo } = require('../exemplo');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V024, criarBanco } = require('../../../tests/bancoTemporario');

const ATE_V024 = MIGRATIONS.slice(0, 24);
const NOVAS = ['meu_fornecedor', 'meus_recebimentos', 'minha_conta', 'minhas_entregas'];

test('só acrescenta as quatro funções', async () => {
  const banco = await criarBanco();
  const config = { ...env.db, database: banco.nome };
  const client = createClient(config);
  try {
    await client.connect();
    const sql = async (texto, valores) => (await client.query(texto, valores)).rows;
    await criarExemplo(config);
    await sql(`${DESFAZER_V024} delete from migracoes where versao >= 24`);
    const retrato = async () => [
      await sql('select * from perfis order by id'),
      await sql('select * from coletas order by id'),
      await sql("select table_name, column_name, data_type from information_schema.columns where table_schema = 'public' order by 1, ordinal_position"),
      await sql('select tablename, policyname, qual from pg_policies order by 1, 2'),
      await sql("select proname, prosrc, proacl::text from pg_proc where pronamespace = 'public'::regnamespace and proname <> all($1) order by 1", [NOVAS]),
    ];
    const antes = await retrato();
    expect((await migrar(client, ATE_V024)).aplicadas).toEqual([24]);
    expect((await migrar(client, ATE_V024)).aplicadas).toEqual([]);
    expect(await retrato()).toEqual(antes);
    expect(
      await sql(
        `select p.proname as nome, has_function_privilege('app_leitura', p.oid, 'execute') as leitura, (select bool_or(a.grantee = 0) from aclexplode(p.proacl) a) as todos
         from pg_proc p where p.proname = any($1) order by 1`,
        [NOVAS]
      )
    ).toEqual(NOVAS.map((nome) => ({ nome, leitura: true, todos: false })));
  } finally {
    await client.end();
    await banco.apagar();
  }
});
