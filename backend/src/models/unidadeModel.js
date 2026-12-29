const { mapRow } = require('./modelHelpers');

const COLUNAS = 'id, nome, ativo, aceita_fracao';

async function listar(db) {
  const { rows } = await db.query(`select ${COLUNAS} from unidades`);
  return rows.map((row) => mapRow(row));
}

// Espera quem estiver salvando um produto com esta unidade.
async function travar(db, id) {
  const { rows } = await db.query(`select ${COLUNAS} from unidades where id = $1 for update`, [id]);
  return mapRow(rows[0]);
}

// Impede que sejam desativadas até o fim da transação. Em ordem, para duas transações não esperarem uma pela outra.
async function travarParaUso(db, ids) {
  const { rows } = await db.query(`select ${COLUNAS} from unidades where id = any($1::uuid[]) order by id for share`, [ids]);
  return rows.map((row) => mapRow(row));
}

// Sem travar.
async function buscarVarias(db, ids) {
  const { rows } = await db.query(`select ${COLUNAS} from unidades where id = any($1::uuid[])`, [ids]);
  return rows.map((row) => mapRow(row));
}

// Outra unidade com o mesmo nome, sem diferenciar maiúscula, acento e espaço.
async function buscarPorNome(db, { nome, menosId = null }) {
  const { rows } = await db.query(
    `select ${COLUNAS} from unidades where chave_do_nome(nome) = chave_do_nome($1) and id is distinct from $2::uuid`,
    [nome, menosId]
  );
  return mapRow(rows[0]);
}

async function criar(db, { nome }) {
  const { rows } = await db.query(`insert into unidades (nome) values ($1) returning ${COLUNAS}`, [nome]);
  return mapRow(rows[0]);
}

async function alterar(db, { id, nome, ativo }) {
  const { rows } = await db.query(`update unidades set nome = $2, ativo = $3 where id = $1 returning ${COLUNAS}`, [id, nome, ativo]);
  return mapRow(rows[0]);
}

module.exports = { listar, travar, travarParaUso, buscarVarias, buscarPorNome, criar, alterar };
