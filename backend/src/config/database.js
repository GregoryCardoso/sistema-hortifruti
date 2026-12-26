const { Client, Pool, types } = require('pg');

const CONNECTION_TIMEOUT_MS = 3000;
const QUERY_TIMEOUT_MS = 10000;
const LOCK_TIMEOUT_MS = 60000;

// `date` fica como texto AAAA-MM-DD. Por padrão vira um Date no fuso do computador, e o dia pode mudar.
types.setTypeParser(types.builtins.DATE, (texto) => texto);

// Sem este tratamento, reiniciar o banco derruba o processo inteiro.
function logConnectionLost(err) {
  console.error('Conexão com o banco perdida:', err.message);
}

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
  pool.on('error', logConnectionLost);
  return pool;
}

// Conexão única, para migrar: a consulta pode demorar, mas a espera por uma trava tem limite.
function createClient({ host, port, user, password, database }) {
  const client = new Client({
    host,
    port,
    user,
    password,
    database,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    lock_timeout: LOCK_TIMEOUT_MS,
  });
  client.on('error', logConnectionLost);
  return client;
}

module.exports = { createPool, createClient };
