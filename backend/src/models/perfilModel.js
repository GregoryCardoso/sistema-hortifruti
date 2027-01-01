const { mapRow } = require('./modelHelpers');

// Quem pode entrar, em um só lugar: pessoa ativa e, se for de um cliente ou de um fornecedor, cadastro ativo (RN52 e RN65).
// Se mudar, mudar também `meu_papel()` e `meu_cliente()`, por migração.
const PODE_ENTRAR = `(p.ativo and not exists (select 1 from clientes c where c.id = p.cliente_id and not c.ativo)
  and not exists (select 1 from fornecedores f where f.id = p.fornecedor_id and not f.ativo))`;

// Quaisquer números servem, desde que nunca mudem.
const CLASSE_DA_TRAVA = 20261228;
const TRAVA_DO_ADMIN = 20261229;

const ACESSO = `
  select p.id, p.nome, p.telefone, p.papel, p.cliente_id, p.fornecedor_id, ${PODE_ENTRAR} as pode_entrar, c.senha_hash
  from perfis p
  left join credenciais c on c.perfil_id = p.id`;
const PESSOA = 'select id, nome, telefone, papel, cliente_id, fornecedor_id, ativo, versao from perfis';

// Entrar, gerar link e criar senha do mesmo telefone acontecem um de cada vez. Solta no fim da transação.
async function travarTelefone(db, telefone) {
  await db.query('select pg_advisory_xact_lock($1, hashtext($2))', [CLASSE_DA_TRAVA, telefone]);
}

// Vem antes da trava do telefone. Serve ao comando que cria o primeiro admin e a quem cadastra, edita, desativa ou gera link:
// dois admins se desativando ao mesmo tempo deixariam o sistema sem nenhum.
async function travarAdmins(db) {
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

// O papel de quem ainda pode entrar, ou nada. A linha fica travada: quem muda a pessoa espera, e outras escritas dela, não.
async function travarPapel(db, id) {
  const { rows } = await db.query(`select p.papel from perfis p where p.id = $1 and ${PODE_ENTRAR} for share of p`, [id]);
  return rows[0]?.papel;
}

// Sem senha nem hash: é o que a tela pode ver.
async function listarEquipe(db) {
  const { rows } = await db.query(`${PESSOA} where papel in ('admin', 'funcionario')`);
  return rows.map((row) => mapRow(row));
}

async function listarDoCliente(db, clienteId) {
  const { rows } = await db.query(`${PESSOA} where cliente_id = $1`, [clienteId]);
  return rows.map((row) => mapRow(row));
}

async function listarDoFornecedor(db, fornecedorId) {
  const { rows } = await db.query(`${PESSOA} where fornecedor_id = $1`, [fornecedorId]);
  return rows.map((row) => mapRow(row));
}

async function buscar(db, id) {
  const { rows } = await db.query(`${PESSOA} where id = $1`, [id]);
  return mapRow(rows[0]);
}

// Se tem senha e até quando vale o link aberto, sem mostrar nenhum dos dois. Só o papel dono lê essas tabelas.
async function buscarSituacoes(db, { ids, agora }) {
  const { rows } = await db.query(
    `select p.id,
            exists (select 1 from credenciais c where c.perfil_id = p.id) as tem_senha,
            (select max(v.expira_em) from convites v
             where v.telefone = p.telefone and v.usado_em is null and v.expira_em > $2) as link_ate
     from perfis p where p.id = any($1::uuid[])`,
    [ids, agora]
  );
  return rows.map((row) => mapRow(row));
}

// De quem é o telefone, para o aviso de telefone repetido. Vale também para pessoa desativada.
async function buscarDono(db, telefone) {
  const { rows } = await db.query(
    `select p.id, p.nome, p.ativo, c.nome as cliente_nome, f.nome as fornecedor_nome
     from perfis p left join clientes c on c.id = p.cliente_id left join fornecedores f on f.id = p.fornecedor_id
     where p.telefone = $1`,
    [telefone]
  );
  return mapRow(rows[0]);
}

async function alterar(db, { id, nome, telefone, papel }) {
  await db.query('update perfis set nome = $2, telefone = $3, papel = $4, versao = versao + 1 where id = $1', [id, nome, telefone, papel]);
}

async function mudarAtivo(db, id, ativo) {
  await db.query('update perfis set ativo = $2 where id = $1', [id, ativo]);
}

async function existeAdmin(db) {
  const { rows } = await db.query("select exists (select 1 from perfis where papel = 'admin') as existe");
  return rows[0].existe;
}

async function criar(db, { nome, telefone, papel, clienteId, fornecedorId = null }) {
  const { rows } = await db.query(
    `insert into perfis (nome, telefone, papel, cliente_id, fornecedor_id) values ($1, $2, $3, $4, $5)
     returning id, nome, telefone, papel, cliente_id, fornecedor_id`,
    [nome, telefone, papel, clienteId, fornecedorId]
  );
  return mapRow(rows[0]);
}

module.exports = {
  PODE_ENTRAR,
  alterar,
  buscar,
  buscarAcessoPorId,
  buscarAcessoPorTelefone,
  buscarDono,
  buscarSituacoes,
  criar,
  existeAdmin,
  listarDoCliente,
  listarDoFornecedor,
  listarEquipe,
  mudarAtivo,
  travarAdmins,
  travarPapel,
  travarTelefone,
};
