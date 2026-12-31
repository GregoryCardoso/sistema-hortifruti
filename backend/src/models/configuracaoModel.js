const { mapRow } = require('./modelHelpers');

const COLUNAS = 'limite_dias_antes, limite_hora, versao';

// A tabela tem sempre uma linha só.
async function buscar(db) {
  const { rows } = await db.query(`select ${COLUNAS} from configuracoes`);
  return mapRow(rows[0]);
}

// Um de cada vez muda as configurações.
async function travar(db) {
  const { rows } = await db.query(`select ${COLUNAS} from configuracoes for update`);
  return mapRow(rows[0]);
}

async function alterar(db, { limiteDiasAntes, limiteHora }) {
  await db.query('update configuracoes set limite_dias_antes = $1, limite_hora = $2, versao = versao + 1', [limiteDiasAntes, limiteHora]);
}

module.exports = { alterar, buscar, travar };
