const { mapRow } = require('./modelHelpers');

// A tabela tem sempre uma linha só.
async function buscar(db) {
  const { rows } = await db.query('select limite_dias_antes, limite_hora from configuracoes');
  return mapRow(rows[0]);
}

module.exports = { buscar };
