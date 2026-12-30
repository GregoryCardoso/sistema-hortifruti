// A v013 sobre a v012 com dados: nada muda em `coletas`, e rodar de novo não faz nada (critério 17 da 1.10d).
const env = require('../env');
const { createClient } = require('../database');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V013, criarBanco } = require('../../../tests/bancoTemporario');

test('nada muda em `coletas`, nem as regras nem a política dela, e as três tabelas começam vazias e com RLS', async () => {
  const banco = await criarBanco();
  const client = createClient({ ...env.db, database: banco.nome });
  try {
    await client.connect();
    const sql = async (texto) => (await client.query(texto)).rows;
    await sql(`${DESFAZER_V013} delete from migracoes where versao >= 13`);
    await sql(`
      insert into perfis (nome, telefone, papel) values ('Tio', '1', 'admin');
      insert into fornecedores (nome) values ('João');
      insert into coletas (unidade_digitada_id, nome, unidade, quantidade, fornecedor_id, lancado_por)
        select u.id, 'Jiló ' || g, u.nome, g + 0.125, f.id, p.id from generate_series(1, 5) g, fornecedores f, perfis p, unidades u where u.nome = 'Kg'`);
    const daColeta = async () => [
      await sql('select * from coletas order by id'),
      await sql("select column_name, data_type, is_nullable, column_default from information_schema.columns where table_name = 'coletas' order by ordinal_position"),
      await sql("select policyname, cmd, qual from pg_policies where tablename = 'coletas' order by 1"),
      await sql("select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'coletas'::regclass order by 1"),
    ];
    const antes = await daColeta();
    expect(antes[0]).toHaveLength(5);
    expect((await migrar(client, MIGRATIONS.slice(0, 13))).aplicadas).toEqual([13]);
    expect((await migrar(client, MIGRATIONS.slice(0, 13))).aplicadas).toEqual([]);
    expect(await daColeta()).toEqual(antes);
    for (const tabela of ['encomendas', 'encomenda_coletas', 'encomenda_precos']) {
      expect(await sql(`select count(*)::int as n from ${tabela}`)).toEqual([{ n: 0 }]);
      expect(await sql(`select relrowsecurity as rls from pg_class where oid = '${tabela}'::regclass`)).toEqual([{ rls: true }]);
    }
  } finally {
    await client.end();
    await banco.apagar();
  }
});
