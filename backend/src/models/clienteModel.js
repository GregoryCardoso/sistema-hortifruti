const { mapRow } = require('./modelHelpers');

async function buscar(db, id) {
  const { rows } = await db.query('select id, ativo from clientes where id = $1', [id]);
  return mapRow(rows[0]);
}

module.exports = { buscar };
