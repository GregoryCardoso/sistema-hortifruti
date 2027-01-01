// A v027 sobre a v026: nenhuma linha, política ou permissão muda, e cada tabela recusa corrigir a si mesmo ou o mesmo lançamento duas vezes.
const { randomUUID } = require('crypto');
const env = require('../env');
const { createClient } = require('../database');
const { criarExemplo } = require('../exemplo');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V027, criarBanco } = require('../../../tests/bancoTemporario');

const ATE_V027 = MIGRATIONS.slice(0, 27);
const INSERIR = {
  coletas: "insert into coletas (id, produto_unidade_id, nome, unidade, quantidade, lancado_por, corrige_id) select $1, (select id from produto_unidades limit 1), 'T', 'Caixa', 1, (select id from perfis limit 1), $2::uuid",
  perdas: "insert into perdas (id, produto_unidade_id, nome, unidade, quantidade, lancado_por, corrige_id) select $1, (select id from produto_unidades limit 1), 'T', 'Caixa', 1, (select id from perfis limit 1), $2::uuid",
  vendas_pedra: "insert into vendas_pedra (id, data, valor_pix, vendido_por, corrige_id) select $1, '2026-12-28', 1, (select id from perfis limit 1), $2::uuid",
};

test('só acrescenta a ligação com o errado', async () => {
  const banco = await criarBanco();
  const config = { ...env.db, database: banco.nome };
  const client = createClient(config);
  try {
    await client.connect();
    const sql = async (texto, valores) => (await client.query(texto, valores)).rows;
    await criarExemplo(config);
    await sql(`${DESFAZER_V027} delete from migracoes where versao >= 27`);
    const linhas = (tabela) => sql(`select to_jsonb(t) - 'corrige_id' as linha from ${tabela} t order by id`);
    const retrato = async () => [
      await linhas('coletas'),
      await linhas('perdas'),
      await linhas('vendas_pedra'),
      await sql('select tablename, policyname, cmd, qual from pg_policies order by 1, 2'),
      await sql("select relname, relacl::text, relrowsecurity from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace order by 1"),
    ];
    const antes = await retrato();
    expect((await migrar(client, ATE_V027)).aplicadas).toEqual([27]);
    expect((await migrar(client, ATE_V027)).aplicadas).toEqual([]);
    expect(await retrato()).toEqual(antes);
    for (const [tabela, inserir] of Object.entries(INSERIR)) {
      const [errado, si] = [randomUUID(), randomUUID()];
      await sql(inserir, [errado, null]);
      await sql(inserir, [randomUUID(), null]);
      await expect(sql(inserir, [si, si])).rejects.toMatchObject({ code: '23514', table: tabela });
      await expect(sql(inserir, [randomUUID(), randomUUID()])).rejects.toMatchObject({ code: '23503', table: tabela });
      await sql(inserir, [randomUUID(), errado]);
      await expect(sql(inserir, [randomUUID(), errado])).rejects.toMatchObject({ code: '23505', table: tabela });
    }
  } finally {
    await client.end();
    await banco.apagar();
  }
});
