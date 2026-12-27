const { mapRow } = require('./modelHelpers');
const { PODE_ENTRAR } = require('./perfilModel');

async function criar(db, { perfilId, tokenHash, agora, expiraEm }) {
  await db.query('insert into sessoes (perfil_id, token_hash, criada_em, expira_em) values ($1, $2, $3, $4)', [
    perfilId,
    tokenHash,
    agora,
    expiraEm,
  ]);
}

// Só a sessão que vale agora, de quem ainda pode entrar.
async function buscarValida(db, { tokenHash, agora }) {
  const { rows } = await db.query(
    `select s.id as sessao_id, s.expira_em, p.id, p.nome, p.papel, p.cliente_id
     from sessoes s
     join perfis p on p.id = s.perfil_id
     where s.token_hash = $1 and s.revogada_em is null and s.expira_em > $2 and ${PODE_ENTRAR}`,
    [tokenHash, agora]
  );
  return mapRow(rows[0]);
}

// Vale também para sessão encerrada ou vencida: só diz se ela já foi deste telefone.
async function foiDoTelefone(db, { tokenHash, telefone }) {
  const { rowCount } = await db.query(
    'select 1 from sessoes s join perfis p on p.id = s.perfil_id where s.token_hash = $1 and p.telefone = $2',
    [tokenHash, telefone]
  );
  return rowCount > 0;
}

// Devolve se renovou: duas consultas juntas renovam uma vez só.
async function renovar(db, { sessaoId, expiraEm, seVenceAntesDe }) {
  const { rowCount } = await db.query(
    'update sessoes set expira_em = $2 where id = $1 and revogada_em is null and expira_em < $3',
    [sessaoId, expiraEm, seVenceAntesDe]
  );
  return rowCount > 0;
}

// Encerra as sessões da pessoa e a do token, o que for informado. `menosId` é a única que continua.
// Trava em ordem, para duas trocas de conta cruzadas não ficarem esperando uma pela outra.
async function revogar(db, { perfilId = null, tokenHash = null, menosId = null, agora }) {
  await db.query(
    `update sessoes set revogada_em = $3
     where id in (
       select id from sessoes
       where revogada_em is null and (perfil_id = $1 or token_hash = $2) and id is distinct from $4
       order by id
       for update
     )`,
    [perfilId, tokenHash, agora, menosId]
  );
}

module.exports = { criar, buscarValida, foiDoTelefone, renovar, revogar };
