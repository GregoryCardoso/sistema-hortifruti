const { mapRow } = require('./modelHelpers');

// Sem o documento: ele só aparece no cadastro aberto. Só o admin tem linhas: quem coleta recebe os nomes por `coletaModel.listarFornecedores`.
async function listar(db) {
  const { rows } = await db.query('select f.id, f.nome, f.telefone, f.ativo, r.falta_pagar, r.sem_preco from fornecedores f join fornecedores_resumo r on r.id = f.id');
  return rows.map((row) => mapRow(row, { dinheiro: ['falta_pagar'], inteiro: ['sem_preco'] }));
}

async function buscar(db, id) {
  const { rows } = await db.query('select id, nome, telefone, documento, ativo, versao from fornecedores where id = $1', [id]);
  return mapRow(rows[0]);
}

// Um de cada vez mexe no mesmo fornecedor.
async function travar(db, id) {
  const { rows } = await db.query('select id, versao from fornecedores where id = $1 for update', [id]);
  return mapRow(rows[0]);
}

// Outro fornecedor com o mesmo nome, sem diferenciar maiúscula, acento e espaço.
async function buscarPorNome(db, { nome, menosId = null }) {
  const { rows } = await db.query(
    'select id, ativo from fornecedores where chave_do_nome(nome) = chave_do_nome($1) and id is distinct from $2::uuid',
    [nome, menosId]
  );
  return mapRow(rows[0]);
}

async function criar(db, { nome, telefone, documento }) {
  const { rows } = await db.query('insert into fornecedores (nome, telefone, documento) values ($1, $2, $3) returning id', [
    nome,
    telefone,
    documento,
  ]);
  return rows[0].id;
}

async function alterar(db, { id, nome, telefone, documento }) {
  await db.query('update fornecedores set nome = $2, telefone = $3, documento = $4, versao = versao + 1 where id = $1', [
    id,
    nome,
    telefone,
    documento,
  ]);
}

async function mudarAtivo(db, id, ativo) {
  await db.query('update fornecedores set ativo = $2 where id = $1', [id, ativo]);
}

module.exports = { alterar, buscar, buscarPorNome, criar, listar, mudarAtivo, travar };
