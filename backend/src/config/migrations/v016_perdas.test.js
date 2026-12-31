// A v016 sobre a v015 com dados: nada muda no que existe, e rodar de novo não faz nada (critério 9 da 1.12).
const env = require('../env');
const { createClient } = require('../database');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V016, criarBanco } = require('../../../tests/bancoTemporario');

test('nada muda no que já existe, e a tabela começa vazia, com RLS e só para o admin', async () => {
  const banco = await criarBanco();
  const client = createClient({ ...env.db, database: banco.nome });
  try {
    await client.connect();
    const sql = async (texto) => (await client.query(texto)).rows;
    await sql(`${DESFAZER_V016} delete from migracoes where versao >= 16`);
    await sql(`
      insert into perfis (nome, telefone, papel) values ('Tio', '1', 'admin');
      insert into fornecedores (nome) values ('João');
      insert into coletas (unidade_digitada_id, nome, unidade, quantidade, fornecedor_id, lancado_por)
        select u.id, 'Jiló', u.nome, 2.5, f.id, p.id from fornecedores f, perfis p, unidades u where u.nome = 'Kg';
      insert into pagamentos_fornecedor (id, fornecedor_id, valor, metodo, pago_em, lancado_por) select gen_random_uuid(), f.id, 10, 'pix', '2026-12-28', p.id from fornecedores f, perfis p`);
    const retrato = async () => [
      await sql('select * from coletas'),
      await sql('select * from pagamentos_fornecedor'),
      await sql('select * from fornecedores_resumo'),
      await sql("select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name <> 'perdas' order by 1, ordinal_position"),
      await sql("select tablename, policyname, cmd, qual from pg_policies where tablename <> 'perdas' order by 1, 2"),
    ];
    const antes = await retrato();
    expect(antes[0]).toHaveLength(1);
    expect((await migrar(client, MIGRATIONS.slice(0, 16))).aplicadas).toEqual([16]);
    expect((await migrar(client, MIGRATIONS.slice(0, 16))).aplicadas).toEqual([]);
    expect(await retrato()).toEqual(antes);
    expect(await sql('select count(*)::int as n from perdas')).toEqual([{ n: 0 }]);
    expect(await sql("select relrowsecurity as rls from pg_class where oid = 'perdas'::regclass")).toEqual([{ rls: true }]);
    expect(await sql("select cmd, qual from pg_policies where tablename = 'perdas'")).toEqual([{ cmd: 'SELECT', qual: expect.stringContaining("'admin'") }]);
  } finally {
    await client.end();
    await banco.apagar();
  }
});
