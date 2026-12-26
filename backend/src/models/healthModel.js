// Menor que o limite geral de 10 s, para a tela saber logo que o banco não responde.
const PING_TIMEOUT_MS = 1500;

async function ping(db) {
  await db.query({ text: 'select 1', query_timeout: PING_TIMEOUT_MS });
}

module.exports = { ping };
