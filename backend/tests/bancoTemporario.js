const { randomBytes } = require('crypto');
const env = require('../src/config/env');
const { createClient, createPool } = require('../src/config/database');
const { migrarBanco } = require('../src/config/migrar');

const NOME = /^pedidos_teste_tmp_(\d+)_[0-9a-f]+$/;
const UMA_HORA_MS = 60 * 60 * 1000;

// Criar e apagar banco exige estar conectado em outro: usa o pedidos_teste.
async function comoAdmin(fn) {
  const client = createClient(env.db);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function apagarBanco(client, nome) {
  if (!NOME.test(nome)) throw new Error(`Só apago banco temporário de teste, e não ${nome}.`);
  await client.query(`drop database if exists "${nome}" with (force)`);
}

// Um banco só deste arquivo de teste. Chame `apagar` no afterAll.
async function criarBanco({ migrar = true } = {}) {
  const nome = `pedidos_teste_tmp_${Date.now()}_${randomBytes(4).toString('hex')}`;
  const config = { ...env.db, database: nome };
  await comoAdmin((client) => client.query(`create database "${nome}" template template0`));
  const pool = createPool(config);
  const apagar = async () => {
    if (!pool.ending) await pool.end();
    await comoAdmin((client) => apagarBanco(client, nome));
  };
  try {
    if (migrar) await migrarBanco(config);
  } catch (err) {
    await apagar();
    throw err;
  }
  return { pool, nome, apagar };
}

// O RLS de `notas` usa o relógio do banco, que nenhum teste controla. Troca só o `now()` dele por um instante fixo: o resto da regra continua o da migração.
async function pararRelogioDoRls(pool, instante) {
  const { rows } = await pool.query("select qual from pg_policies where schemaname = 'public' and tablename = 'notas' and policyname = 'ler'");
  const RELOGIO = /now\(\)|'[^']+'::timestamp with time zone/g;
  if (!RELOGIO.test(rows[0].qual)) throw new Error('A política de notas não usa mais now().');
  await pool.query(`alter policy ler on notas using (${rows[0].qual.replace(RELOGIO, `'${new Date(instante).toISOString()}'::timestamptz`)})`);
}

// Para os testes das migrações anteriores, que voltam o banco à mão. Cada um desfaz também as migrações de depois dele.
const DESFAZER_V011 = 'drop function fornecedores_da_coleta(); drop table fornecedores;';
const DESFAZER_V010 = `${DESFAZER_V011}
  drop index nota_unica_do_dia; alter table notas drop column repetida_no_dia; alter table nota_historico drop column data_antes, drop column data_depois;
  create unique index nota_unica_do_dia on notas (cliente_id, endereco_id, data_entrega) where status in ('aberta', 'confirmada');`;

// Sobras de execução interrompida. Os recentes podem ser de outra execução em andamento.
async function apagarEsquecidos() {
  await comoAdmin(async (client) => {
    const { rows } = await client.query('select datname from pg_database');
    for (const { datname } of rows) {
      const criadoEm = NOME.exec(datname)?.[1];
      if (criadoEm && Date.now() - Number(criadoEm) > UMA_HORA_MS) await apagarBanco(client, datname);
    }
  });
}

module.exports = { DESFAZER_V010, DESFAZER_V011, criarBanco, apagarBanco, apagarEsquecidos, pararRelogioDoRls };
