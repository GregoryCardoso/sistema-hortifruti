// A v015 sobre a v014 com dados: nada muda no que existe, a conta já sai certa, e rodar de novo não faz nada (critério 17 da 1.11b).
const env = require('../env');
const { createClient } = require('../database');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V015, criarBanco } = require('../../../tests/bancoTemporario');

test('nada muda no que já existe, a tabela começa vazia, com RLS e só para o admin, e a conta é calculada', async () => {
  const banco = await criarBanco();
  const client = createClient({ ...env.db, database: banco.nome });
  try {
    await client.connect();
    const sql = async (texto) => (await client.query(texto)).rows;
    await sql(`${DESFAZER_V015} delete from migracoes where versao >= 15`);
    await sql(`
      insert into perfis (nome, telefone, papel) values ('Tio', '1', 'admin');
      insert into fornecedores (nome) values ('João');
      insert into coletas (unidade_digitada_id, nome, unidade, quantidade, fornecedor_id, lancado_por)
        select u.id, 'Jiló ' || g, u.nome, g + 0.125, f.id, p.id from generate_series(1, 5) g, fornecedores f, perfis p, unidades u where u.nome = 'Kg';
      insert into encomendas (id, fornecedor_id, unidade_digitada_id, nome, unidade, quantidade, encomendado_por)
        select gen_random_uuid(), k.fornecedor_id, k.unidade_digitada_id, k.nome, k.unidade, k.quantidade, k.lancado_por from coletas k;
      insert into encomenda_coletas (encomenda_id, coleta_id, quantidade) select e.id, k.id, k.quantidade from encomendas e join coletas k on k.nome = e.nome;
      insert into encomenda_precos (encomenda_id, preco_unitario, definido_por) select id, 38, encomendado_por from encomendas;
      insert into coleta_precos (coleta_id, preco_unitario, definido_por, trocado_em) select id, 99, lancado_por, now() from coletas;
      insert into coleta_precos (coleta_id, preco_unitario, definido_por) select id, 40, lancado_por from coletas where nome <> 'Jiló 5'`);
    const retrato = async () => {
      const partes = [];
      for (const tabela of ['coletas', 'encomendas', 'encomenda_coletas', 'encomenda_precos', 'coleta_precos', 'fornecedores']) partes.push(await sql(`select * from ${tabela} order by 1, 2`));
      partes.push(
        await sql("select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name not in ('pagamentos_fornecedor', 'fornecedores_resumo') order by 1, ordinal_position"),
        await sql("select tablename, policyname, cmd, qual from pg_policies where tablename <> 'pagamentos_fornecedor' order by 1, 2")
      );
      return partes;
    };
    const antes = await retrato();
    expect(antes[0]).toHaveLength(5);
    expect((await migrar(client, MIGRATIONS.slice(0, 15))).aplicadas).toEqual([15]);
    expect((await migrar(client, MIGRATIONS.slice(0, 15))).aplicadas).toEqual([]);
    expect(await retrato()).toEqual(antes);
    expect(await sql('select count(*)::int as n from pagamentos_fornecedor')).toEqual([{ n: 0 }]);
    expect(await sql("select relrowsecurity as rls from pg_class where oid = 'pagamentos_fornecedor'::regclass")).toEqual([{ rls: true }]);
    expect(await sql("select cmd, qual from pg_policies where tablename = 'pagamentos_fornecedor'")).toEqual([{ cmd: 'SELECT', qual: expect.stringContaining("'admin'") }]);
    // 4: nenhuma tabela guarda saldo, comprado ou pago. Só a visão os calcula. 1,125 + 2,125 + 3,125 + 4,125 a R$ 40.
    const guardadas = "select table_name as t from information_schema.columns join information_schema.tables using (table_schema, table_name) where table_schema = 'public' and table_type = 'BASE TABLE' and column_name ~ 'saldo|comprado|falta|^pago$'";
    expect(await sql(guardadas)).toEqual([]);
    expect(await sql('select comprado, pago, falta_pagar, sem_preco from fornecedores_resumo')).toEqual([{ comprado: '420.00', pago: '0', falta_pagar: '420.00', sem_preco: '1' }]);
  } finally {
    await client.end();
    await banco.apagar();
  }
});
