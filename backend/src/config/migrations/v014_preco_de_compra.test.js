// A v014 sobre a v013 com dados: nada muda em `coletas`, nenhum lançamento antigo ganha preço, e rodar de novo não faz nada (critério 17 da 1.11a).
const env = require('../env');
const { createClient } = require('../database');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V014, criarBanco } = require('../../../tests/bancoTemporario');

test('nada muda no que já existe, e a tabela começa vazia, com RLS e só para o admin', async () => {
  const banco = await criarBanco();
  const client = createClient({ ...env.db, database: banco.nome });
  try {
    await client.connect();
    const sql = async (texto) => (await client.query(texto)).rows;
    await sql(`${DESFAZER_V014} delete from migracoes where versao >= 14`);
    await sql(`
      insert into perfis (nome, telefone, papel) values ('Tio', '1', 'admin');
      insert into fornecedores (nome) values ('João');
      insert into coletas (unidade_digitada_id, nome, unidade, quantidade, fornecedor_id, lancado_por)
        select u.id, 'Jiló ' || g, u.nome, g + 0.125, f.id, p.id from generate_series(1, 5) g, fornecedores f, perfis p, unidades u where u.nome = 'Kg';
      insert into encomendas (id, fornecedor_id, unidade_digitada_id, nome, unidade, quantidade, encomendado_por)
        select gen_random_uuid(), k.fornecedor_id, k.unidade_digitada_id, k.nome, k.unidade, k.quantidade, k.lancado_por from coletas k;
      insert into encomenda_coletas (encomenda_id, coleta_id, quantidade) select e.id, k.id, k.quantidade from encomendas e join coletas k on k.nome = e.nome;
      insert into encomenda_precos (encomenda_id, preco_unitario, definido_por) select id, 38, encomendado_por from encomendas`);
    const retrato = async () => {
      const partes = [];
      for (const tabela of ['coletas', 'encomendas', 'encomenda_coletas', 'encomenda_precos']) partes.push(await sql(`select * from ${tabela} order by 1, 2`));
      partes.push(
        await sql("select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name <> 'coleta_precos' order by 1, ordinal_position"),
        await sql("select tablename, policyname, cmd, qual from pg_policies where tablename <> 'coleta_precos' order by 1, 2")
      );
      return partes;
    };
    const antes = await retrato();
    expect(antes[0]).toHaveLength(5);
    expect((await migrar(client, MIGRATIONS.slice(0, 14))).aplicadas).toEqual([14]);
    expect((await migrar(client, MIGRATIONS.slice(0, 14))).aplicadas).toEqual([]);
    expect(await retrato()).toEqual(antes);
    expect(await sql('select count(*)::int as n from coleta_precos')).toEqual([{ n: 0 }]);
    expect(await sql("select relrowsecurity as rls from pg_class where oid = 'coleta_precos'::regclass")).toEqual([{ rls: true }]);
    expect(await sql("select cmd, qual from pg_policies where tablename = 'coleta_precos'")).toEqual([{ cmd: 'SELECT', qual: expect.stringContaining("'admin'") }]);
  } finally {
    await client.end();
    await banco.apagar();
  }
});
