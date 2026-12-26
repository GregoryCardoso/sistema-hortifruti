require('./setup');
const env = require('../src/config/env');
const { createPool } = require('../src/config/database');
const { apagarEsquecidos } = require('./bancoTemporario');

module.exports = async function globalSetup() {
  const pool = createPool(env.db);
  try {
    await pool.query('select 1');
  } catch (err) {
    throw new Error(`Não foi possível conectar ao banco de testes (${err.code || err.message}). Rode "npm run banco".`, { cause: err });
  } finally {
    await pool.end();
  }
  await apagarEsquecidos();
};
