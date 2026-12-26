const { mapRow } = require('./modelHelpers');

// Quem pode entrar, em um só lugar: pessoa ativa e, se for de um cliente, cliente ativo (RN52).
// Se mudar, mudar também `meu_papel()` e `meu_cliente()`, por migração.
const PODE_ENTRAR = '(p.ativo and not exists (select 1 from clientes c where c.id = p.cliente_id and not c.ativo))';

// Quaisquer números servem, desde que nunca mudem.
const CLASSE_DA_TRAVA = 20261228;
const TRAVA_DO_ADMIN = 20261229;

const ACESSO = `
  select p.id, p.nome, p.telefone, p.papel, p.cliente_id, ${PODE_ENTRAR} as pode_entrar, c.senha_hash
  from perfis p
  left join credenciais c on c.perfil_id = p.id`;

// Entrar, gerar link e criar senha do mesmo telefone acontecem um de cada vez. Solta no fim da transação.
async function travarTelefone(db, telefone) {
  await db.query('select pg_advisory_xact_lock($1, hashtext($2))', [CLASSE_DA_TRAVA, telefone]);
}

// Dois comandos ao mesmo tempo não podem criar dois primeiros admins.
async function travarPrimeiroAdmin(db) {
  await db.query('select pg_advisory_xact_lock($1)', [TRAVA_DO_ADMIN]);
}

async function buscarAcessoPorTelefone(db, telefone) {
  const { rows } = await db.query(`${ACESSO} where p.telefone = $1`, [telefone]);
  return mapRow(rows[0]);
}

async function buscarAcessoPorId(db, id) {
  const { rows } = await db.query(`${ACESSO} where p.id = $1`, [id]);
  return mapRow(rows[0]);
}

async function existeAdmin(db) {
  const { rows } = await db.query("select exists (select 1 from perfis where papel = 'admin') as existe");
  return rows[0].existe;
}

async function criar(db, { nome, telefone, papel, clienteId }) {
  const { rows } = await db.query(
    'insert into perfis (nome, telefone, papel, cliente_id) values ($1, $2, $3, $4) returning id, nome, telefone, papel, cliente_id',
    [nome, telefone, papel, clienteId]
  );
  return mapRow(rows[0]);
}

module.exports = { PODE_ENTRAR, travarTelefone, travarPrimeiroAdmin, buscarAcessoPorTelefone, buscarAcessoPorId, existeAdmin, criar };
