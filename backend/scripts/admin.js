const USO = 'Use assim: npm run admin <telefone com DDD> "<nome>". Para gerar um novo link para um administrador, basta o telefone.';

async function main() {
  const [telefone, nome, ...sobra] = process.argv.slice(2);
  if (!telefone || sobra.length > 0) throw new Error(USO);

  const env = require('../src/config/env');
  const { createPool } = require('../src/config/database');
  const { AVISO_PENDENTES, migracoesPendentes } = require('../src/config/migrar');
  const { AVISO_DO_LINK, montarLink } = require('../src/config/link');
  const { gerarLinkDoAdmin } = require('../src/services/conviteService');

  const pool = createPool(env.db);
  try {
    let pendentes;
    try {
      pendentes = await migracoesPendentes(pool);
    } catch (err) {
      throw new Error(`O banco não respondeu (${err.code || err.message}). Para ligar, rode "npm run banco".`, { cause: err });
    }
    if (pendentes.length > 0) throw new Error(AVISO_PENDENTES);
    const convite = await gerarLinkDoAdmin({ pool, now: () => new Date() }, { telefone, nome });
    console.log(`Banco ${env.db.database}. Link para ${convite.nome} criar a senha, válido por 7 dias e para um uso só:`);
    console.log(montarLink(env.port, convite.caminho));
    console.log(AVISO_DO_LINK);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(`Não foi possível gerar o link. ${err.message}`);
  process.exitCode = 1;
});
