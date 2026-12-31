const { mapRow } = require('./modelHelpers');

const COLUNAS = 'id, nome, telefone, papel, cliente_id, fornecedor_id, expira_em, usado_em';

async function criar(db, { tokenHash, nome, telefone, papel, clienteId, fornecedorId = null, criadoPor, expiraEm }) {
  await db.query(
    `insert into convites (token_hash, nome, telefone, papel, cliente_id, fornecedor_id, criado_por, expira_em)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [tokenHash, nome, telefone, papel, clienteId, fornecedorId, criadoPor, expiraEm]
  );
}

// `cadastroAtivo` é do cliente ou do fornecedor da pessoa. É verdadeiro também para convite da equipe, que não tem nenhum dos dois.
async function buscarPorToken(db, tokenHash) {
  const { rows } = await db.query(
    `select ${COLUNAS}, not exists (select 1 from clientes c where c.id = convites.cliente_id and not c.ativo)
            and not exists (select 1 from fornecedores f where f.id = convites.fornecedor_id and not f.ativo) as cadastro_ativo
     from convites where token_hash = $1`,
    [tokenHash]
  );
  return mapRow(rows[0]);
}

async function expirarAbertos(db, { telefone, agora }) {
  await db.query('update convites set expira_em = $2 where telefone = $1 and usado_em is null and expira_em > $2', [telefone, agora]);
}

// De dois usos ao mesmo tempo, só um recebe a linha.
async function marcarUsado(db, { tokenHash, agora }) {
  const { rows } = await db.query(
    `update convites set usado_em = $2 where token_hash = $1 and usado_em is null and expira_em > $2 returning ${COLUNAS}`,
    [tokenHash, agora]
  );
  return mapRow(rows[0]);
}

module.exports = { criar, buscarPorToken, expirarAbertos, marcarUsado };
