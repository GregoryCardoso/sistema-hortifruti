async function main() {
  const env = require('../src/config/env');
  const { migrarBanco } = require('../src/config/migrar');
  const { para, aplicadas } = await migrarBanco(env.db);
  const feito = aplicadas.length > 0 ? `migrações aplicadas: ${aplicadas.join(', ')}` : 'nada a migrar';
  console.log(`Banco ${env.db.database}: ${feito}. Versão atual: ${para}.`);
}

main().catch((err) => {
  console.error(`Não foi possível migrar. ${err.message}`);
  process.exitCode = 1;
});
