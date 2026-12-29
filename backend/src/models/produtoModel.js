const { mapRow } = require('./modelHelpers');

// Em uma consulta só, para o produto e as unidades dele serem do mesmo instante. Unidade retirada não aparece.
const PRODUTO = `
  select p.id, p.nome, p.categoria, p.foto_path, p.disponivel, p.ativo, p.versao,
         coalesce((
           select json_agg(json_build_object(
             'unidadeId', u.id, 'nome', u.nome, 'conteudo', v.conteudo, 'principal', v.principal, 'ativa', u.ativo))
           from produto_unidades v join unidades u on u.id = v.unidade_id
           where v.produto_id = p.id and v.ativo
         ), '[]') as unidades
  from produtos p`;

async function listar(db) {
  const { rows } = await db.query(PRODUTO);
  return rows.map((row) => mapRow(row));
}

async function buscar(db, id) {
  const { rows } = await db.query(`${PRODUTO} where p.id = $1`, [id]);
  return mapRow(rows[0]);
}

// Um de cada vez mexe no mesmo produto.
async function travar(db, id) {
  const { rows } = await db.query('select id, nome, foto_path, disponivel, ativo, versao from produtos where id = $1 for update', [id]);
  return mapRow(rows[0]);
}

// Outro produto com o mesmo nome, sem diferenciar maiúscula, acento e espaço.
async function buscarPorNome(db, { nome, menosId = null }) {
  const { rows } = await db.query(
    'select id, ativo from produtos where chave_do_nome(nome) = chave_do_nome($1) and id is distinct from $2::uuid',
    [nome, menosId]
  );
  return mapRow(rows[0]);
}

// Como a mesma categoria está escrita em outro produto, ou undefined.
async function buscarCategoria(db, { categoria, menosId = null }) {
  const { rows } = await db.query(
    `select categoria from produtos
     where chave_do_nome(categoria) = chave_do_nome($1) and id is distinct from $2::uuid
     order by categoria = $1 desc, categoria
     limit 1`,
    [categoria, menosId]
  );
  return rows[0]?.categoria;
}

async function listarNomesPorUnidade(db, unidadeId) {
  const { rows } = await db.query(
    `select p.nome from produtos p join produto_unidades v on v.produto_id = p.id
     where v.unidade_id = $1 and v.ativo and p.ativo`,
    [unidadeId]
  );
  return rows.map(({ nome }) => nome);
}

async function listarUnidadeIds(db, id) {
  const { rows } = await db.query('select unidade_id from produto_unidades where produto_id = $1 and ativo', [id]);
  return rows.map((row) => row.unidade_id);
}

// O id do produto naquela unidade, ou undefined se ele não é vendido nela.
async function buscarVinculo(db, { produtoId, unidadeId }) {
  const { rows } = await db.query('select id from produto_unidades where produto_id = $1 and unidade_id = $2 and ativo', [produtoId, unidadeId]);
  return rows[0]?.id;
}

async function criar(db, { nome, categoria, disponivel }) {
  const { rows } = await db.query('insert into produtos (nome, categoria, disponivel) values ($1, $2, $3) returning id', [
    nome,
    categoria,
    disponivel,
  ]);
  return rows[0].id;
}

async function alterar(db, { id, nome, categoria, disponivel }) {
  await db.query('update produtos set nome = $2, categoria = $3, disponivel = $4, versao = versao + 1 where id = $1', [
    id,
    nome,
    categoria,
    disponivel,
  ]);
}

// Nada é apagado: a unidade retirada fica inativa e volta com o mesmo id, os mesmos preços e pedidos.
// Tira a principal de todas antes de marcar a nova, por causa do índice `uma_unidade_principal`.
async function trocarUnidades(db, id, unidades) {
  await db.query('update produto_unidades set principal = false, ativo = false where produto_id = $1', [id]);
  await db.query(
    `insert into produto_unidades (produto_id, unidade_id, conteudo, principal)
     select $1, nova.* from unnest($2::uuid[], $3::text[], $4::boolean[]) as nova
     on conflict (produto_id, unidade_id)
     do update set conteudo = excluded.conteudo, principal = excluded.principal, ativo = true`,
    [id, unidades.map((u) => u.unidadeId), unidades.map((u) => u.conteudo), unidades.map((u) => u.principal)]
  );
}

async function mudarAtivo(db, id, ativo) {
  await db.query('update produtos set ativo = $2 where id = $1', [id, ativo]);
}

async function mudarFoto(db, id, fotoPath) {
  await db.query('update produtos set foto_path = $2 where id = $1', [id, fotoPath]);
}

module.exports = {
  listar, buscar, travar, buscarPorNome, buscarCategoria, listarNomesPorUnidade, listarUnidadeIds, buscarVinculo,
  criar, alterar, trocarUnidades, mudarAtivo, mudarFoto,
};
