const path = require('path');

const SHUTDOWN_LIMIT_MS = 2000;

function loadEnvOrExit() {
  try {
    return require('./src/config/env');
  } catch (err) {
    console.error(`Não foi possível iniciar o sistema. ${err.message}`);
    return process.exit(1);
  }
}

const env = loadEnvOrExit();
const { createPool } = require('./src/config/database');
const { AVISO_PENDENTES, migracoesPendentes } = require('./src/config/migrar');
const { createApp } = require('./src/app');
const { criarFotosLocais } = require('./src/lib/fotosLocais');
const { checkHealth } = require('./src/services/healthService');

const pool = createPool(env.db);
// Uma pasta por banco: os testes de tela nunca mexem nas fotos do desenvolvimento.
const fotos = criarFotosLocais(path.join(__dirname, '..', 'dados', 'fotos', env.db.database));
const app = createApp({ pool, fotos });

const server = app.listen(env.port, env.host, (err) => {
  if (err) {
    console.error(
      err.code === 'EADDRINUSE'
        ? `A porta ${env.port} já está em uso. Feche o outro programa ou mude PORT no arquivo .env.`
        : `Não foi possível iniciar o sistema: ${err.message}`
    );
    process.exit(1);
  }
  console.log(`Sistema no ar em http://localhost:${env.port}`);
  checkDatabase();
});

// Só avisa. Banco fora do ar não impede o início: o /api/health avisa e a conexão volta sozinha.
// Migrar é sempre por comando: ligar o servidor nunca altera o banco.
async function checkDatabase() {
  try {
    await checkHealth(pool, { now: () => new Date() });
  } catch (err) {
    console.warn(`Aviso: o banco não respondeu (${err.cause.code || err.cause.message}). Para ligar, rode "npm run banco".`);
    return;
  }
  try {
    if ((await migracoesPendentes(pool)).length > 0) console.warn(`Aviso: ${AVISO_PENDENTES}`);
  } catch (err) {
    console.warn(`Aviso: não foi possível conferir as migrações (${err.code || err.message}).`);
  }
}

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  setTimeout(() => process.exit(0), SHUTDOWN_LIMIT_MS).unref();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
