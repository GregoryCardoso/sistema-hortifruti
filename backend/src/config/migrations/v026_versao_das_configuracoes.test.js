// A v026 sobre a v025: o horário limite gravado continua, ganha a versão 1, e app_leitura continua só lendo.
const env = require('../env');
const { createClient } = require('../database');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V026, criarBanco } = require('../../../tests/bancoTemporario');

const ATE_V026 = MIGRATIONS.slice(0, 26);

test('só acrescenta a versão', async () => {
  const banco = await criarBanco();
  const client = createClient({ ...env.db, database: banco.nome });
  try {
    await client.connect();
    const sql = async (texto) => (await client.query(texto)).rows;
    await sql(`${DESFAZER_V026} delete from migracoes where versao >= 26; update configuracoes set limite_dias_antes = 2, limite_hora = '07:30'`);
    const politicas = () => sql("select policyname, cmd, qual from pg_policies where tablename = 'configuracoes'");
    const antes = await politicas();
    expect((await migrar(client, ATE_V026)).aplicadas).toEqual([26]);
    expect((await migrar(client, ATE_V026)).aplicadas).toEqual([]);
    expect(await sql('select limite_dias_antes, limite_hora, versao from configuracoes')).toEqual([{ limite_dias_antes: 2, limite_hora: '07:30:00', versao: 1 }]);
    expect(await politicas()).toEqual(antes);
    const [{ le, escreve }] = await sql(
      "select has_table_privilege('app_leitura', 'configuracoes', 'select') as le, has_table_privilege('app_leitura', 'configuracoes', 'insert, update, delete') as escreve"
    );
    expect([le, escreve]).toEqual([true, false]);
  } finally {
    await client.end();
    await banco.apagar();
  }
});
