const { mapRow } = require('./modelHelpers');

const COLUNAS = 'id, descricao, referencia, ativo, versao';

// Sempre pelos dois ids: o endereço de outro cliente não é encontrado. Um de cada vez mexe no mesmo endereço.
async function travar(db, { id, clienteId }) {
  const { rows } = await db.query(`select ${COLUNAS} from enderecos where id = $1 and cliente_id = $2 for update`, [id, clienteId]);
  return mapRow(rows[0]);
}

// Outro endereço igual do mesmo cliente, sem diferenciar maiúscula, acento e espaço.
async function buscarPorDescricao(db, { clienteId, descricao, menosId = null }) {
  const { rows } = await db.query(
    `select id, ativo from enderecos
     where cliente_id = $1 and chave_do_nome(descricao) = chave_do_nome($2) and id is distinct from $3::uuid`,
    [clienteId, descricao, menosId]
  );
  return mapRow(rows[0]);
}

async function criar(db, { clienteId, descricao, referencia }) {
  const { rows } = await db.query(
    `insert into enderecos (cliente_id, descricao, referencia) values ($1, $2, $3) returning ${COLUNAS}`,
    [clienteId, descricao, referencia]
  );
  return mapRow(rows[0]);
}

async function alterar(db, { id, clienteId, descricao, referencia }) {
  const { rows } = await db.query(
    `update enderecos set descricao = $3, referencia = $4, versao = versao + 1 where id = $1 and cliente_id = $2 returning ${COLUNAS}`,
    [id, clienteId, descricao, referencia]
  );
  return mapRow(rows[0]);
}

async function mudarAtivo(db, { id, clienteId, ativo }) {
  const { rows } = await db.query(`update enderecos set ativo = $3 where id = $1 and cliente_id = $2 returning ${COLUNAS}`, [
    id,
    clienteId,
    ativo,
  ]);
  return mapRow(rows[0]);
}

module.exports = { alterar, buscarPorDescricao, criar, mudarAtivo, travar };
