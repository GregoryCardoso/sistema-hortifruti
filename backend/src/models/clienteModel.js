async function existe(db, id) {
  return (await db.query('select 1 from clientes where id = $1', [id])).rowCount > 0;
}

module.exports = { existe };
