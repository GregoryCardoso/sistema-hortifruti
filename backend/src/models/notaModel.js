const { mapRow } = require('./modelHelpers');

// Todas as não canceladas daquele lugar e dia, travadas. Quem esperou recebe o status de agora, e não o de antes da espera.
async function travarDoDia(db, { clienteId, enderecoId, dataEntrega }) {
  const { rows } = await db.query(
    `select id, status from notas
     where cliente_id = $1 and endereco_id = $2 and data_entrega = $3 and status <> 'cancelada'
     order by numero
     for update`,
    [clienteId, enderecoId, dataEntrega]
  );
  return rows.map((row) => mapRow(row));
}

// Devolve o id, ou undefined se já há nota aberta ou confirmada daquele lugar e dia.
async function criar(db, { clienteId, enderecoId, dataEntrega, agora }) {
  const { rows } = await db.query(
    `insert into notas (cliente_id, endereco_id, data_entrega, criada_em) values ($1, $2, $3, $4)
     on conflict do nothing
     returning id`,
    [clienteId, enderecoId, dataEntrega, agora]
  );
  return rows[0]?.id;
}

async function registrarStatus(db, { notaId, antes = null, depois, feitoPor, agora }) {
  await db.query('insert into nota_historico (nota_id, status_antes, status_depois, feito_por, feito_em) values ($1, $2, $3, $4, $5)', [
    notaId,
    antes,
    depois,
    feitoPor,
    agora,
  ]);
}

module.exports = { criar, registrarStatus, travarDoDia };
