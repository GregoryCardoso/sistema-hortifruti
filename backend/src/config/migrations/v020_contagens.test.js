// A v020 sobre a v019 com dados: nada muda no que existe, e rodar de novo não faz nada (critério 12 da 2.7).
const env = require('../env');
const { createClient } = require('../database');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V020, criarBanco } = require('../../../tests/bancoTemporario');

test('nada muda no que já existe, e a tabela começa vazia, com RLS e só para o admin', async () => {
  const banco = await criarBanco();
  const client = createClient({ ...env.db, database: banco.nome });
  try {
    await client.connect();
    const sql = async (texto) => (await client.query(texto)).rows;
    await sql(`${DESFAZER_V020} delete from migracoes where versao >= 20`);
    await sql(`
      insert into perfis (nome, telefone, papel) values ('Tio', '1', 'admin');
      insert into fornecedores (nome) values ('João');
      insert into coletas (unidade_digitada_id, nome, unidade, quantidade, fornecedor_id, lancado_por)
        select u.id, 'Jiló', u.nome, 2.5, f.id, p.id from fornecedores f, perfis p, unidades u where u.nome = 'Kg';
      insert into perdas (id, unidade_digitada_id, nome, unidade, quantidade, lancado_por) select gen_random_uuid(), u.id, 'Jiló', u.nome, 1, p.id from perfis p, unidades u where u.nome = 'Kg';
      insert into vendas_pedra (id, data, valor_pix, vendido_por) select gen_random_uuid(), '2026-12-28', 10, id from perfis;
      insert into venda_pedra_itens (venda_id, unidade_digitada_id, nome, unidade, quantidade, preco_unitario) select s.id, u.id, 'Jiló', u.nome, 1, 10 from vendas_pedra s, unidades u where u.nome = 'Kg'`);
    const retrato = async () => [
      await sql('select * from coletas'),
      await sql('select * from perdas'),
      await sql('select * from vendas_pedra'),
      await sql('select * from venda_pedra_itens'),
      await sql("select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name <> 'contagens' order by 1, ordinal_position"),
      await sql("select tablename, policyname, cmd, qual from pg_policies where tablename <> 'contagens' order by 1, 2"),
    ];
    const antes = await retrato();
    expect(antes.slice(0, 4).map((linhas) => linhas.length)).toEqual([1, 1, 1, 1]);
    expect((await migrar(client, MIGRATIONS.slice(0, 20))).aplicadas).toEqual([20]);
    expect((await migrar(client, MIGRATIONS.slice(0, 20))).aplicadas).toEqual([]);
    expect(await retrato()).toEqual(antes);
    expect(await sql('select count(*)::int as n from contagens')).toEqual([{ n: 0 }]);
    expect(await sql("select relrowsecurity as rls from pg_class where oid = 'contagens'::regclass")).toEqual([{ rls: true }]);
    expect(await sql("select cmd, qual from pg_policies where tablename = 'contagens'")).toEqual([{ cmd: 'SELECT', qual: expect.stringContaining("'admin'") }]);
  } finally {
    await client.end();
    await banco.apagar();
  }
});
