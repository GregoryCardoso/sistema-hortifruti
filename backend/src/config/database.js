const { Pool } = require('pg');

const CONNECTION_TIMEOUT_MS = 3000;
const QUERY_TIMEOUT_MS = 10000;

// `config` é o `db` do env.js: { host, port, user, password, database }.
function createPool({ host, port, user, password, database }) {
  const pool = new Pool({
    host,
    port,
    user,
    password,
    database,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
    // O servidor também desiste da consulta, para ela não continuar rodando sozinha.
    statement_timeout: QUERY_TIMEOUT_MS,
  });

  // Sem este tratamento, reiniciar o banco derruba o processo inteiro.
  pool.on('error', (err) => {
    console.error('Conexão com o banco perdida:', err.message);
  });

  return pool;
}

module.exports = { createPool };
