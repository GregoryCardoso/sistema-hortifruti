const env = require('./env');
const { createClient } = require('./database');
const { MIGRATIONS } = require('./migrations');
const { migrar, migracoesPendentes } = require('./migrar');
const { criarBanco } = require('../../tests/bancoTemporario');

const M1 = { version: 1, name: 'um', sql: 'create table um (id int)' };
const M2 = { version: 2, name: 'dois', sql: 'create table dois (id int)' };
const COM_ERRO = { version: 2, name: 'erro', sql: 'create table dois (id int); select 1/0;' };

let banco;
const clientes = [];
async function conectar() {
  const client = createClient({ ...env.db, database: banco.nome });
  await client.connect();
  clientes.push(client);
  return client;
}

beforeEach(async () => {
  banco = await criarBanco({ migrar: false });
});
afterEach(async () => {
  await Promise.all(clientes.splice(0).map((c) => c.end()));
  await banco.apagar();
});

test('aplica todas uma vez, e rodar de novo não faz nada', async () => {
  const client = await conectar();
  const versoes = MIGRATIONS.map((m) => m.version);
  expect(await migracoesPendentes(banco.pool)).toEqual(versoes);
  expect(await migrar(client)).toEqual({ de: 0, para: versoes.length, aplicadas: versoes });
  expect(await migrar(client)).toEqual({ de: versoes.length, para: versoes.length, aplicadas: [] });
  expect(await migracoesPendentes(banco.pool)).toEqual([]);
});

test('duas ao mesmo tempo: uma aplica e a outra encontra pronto', async () => {
  const resultados = await Promise.all([migrar(await conectar()), migrar(await conectar())]);
  expect(resultados.map((r) => r.aplicadas.length).sort()).toEqual([0, MIGRATIONS.length]);
});

test('erro no meio desfaz só a migração com erro, cita o número e solta a trava', async () => {
  await expect(migrar(await conectar(), [M1, COM_ERRO])).rejects.toThrow('migração 2 (erro)');
  const { rows } = await banco.pool.query("select to_regclass('um') as um, to_regclass('dois') as dois");
  expect(rows).toEqual([{ um: 'um', dois: null }]);
  // Outra conexão: só passa se a trava foi solta.
  expect((await migrar(await conectar(), [M1, M2])).aplicadas).toEqual([2]);
});

test('recusa migração alterada, lista com falha e banco mais novo', async () => {
  const client = await conectar();
  await migrar(client, [M1, M2]);
  await expect(migrar(client, [{ ...M1, sql: 'select 1' }, M2])).rejects.toThrow('migração 1 mudou');
  await expect(migrar(client, [M1, { ...M2, version: 3 }])).rejects.toThrow('posição 2');
  await expect(migrar(client, [M1])).rejects.toThrow('mais nova');
});
