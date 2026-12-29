const { mapRow } = require('./modelHelpers');

async function buscar(db, id) {
  const { rows } = await db.query('select id, nome, ativo from clientes where id = $1', [id]);
  return mapRow(rows[0]);
}

// Sem o documento: ele só aparece na tela do cliente.
async function listar(db) {
  const { rows } = await db.query(
    `select c.id, c.nome, c.telefone, c.ativo,
            (select count(*)::int from enderecos e where e.cliente_id = c.id and e.ativo) as enderecos_ativos
     from clientes c`
  );
  return rows.map((row) => mapRow(row));
}

// Para escolher de quem é o pedido: só o nome.
async function listarAtivos(db) {
  const { rows } = await db.query('select id, nome from clientes where ativo');
  return rows.map((row) => mapRow(row));
}

// Em uma consulta só, para o cliente e os endereços dele serem do mesmo instante.
async function buscarComEnderecos(db, id) {
  const { rows } = await db.query(
    `select c.id, c.nome, c.telefone, c.documento, c.ativo, c.versao,
            coalesce((
              select json_agg(json_build_object(
                'id', e.id, 'descricao', e.descricao, 'referencia', e.referencia, 'ativo', e.ativo, 'versao', e.versao))
              from enderecos e where e.cliente_id = c.id
            ), '[]') as enderecos
     from clientes c where c.id = $1`,
    [id]
  );
  return mapRow(rows[0]);
}

// Um de cada vez mexe no mesmo cliente.
async function travar(db, id) {
  const { rows } = await db.query('select id, versao from clientes where id = $1 for update', [id]);
  return mapRow(rows[0]);
}

// Outro cliente com o mesmo nome, sem diferenciar maiúscula, acento e espaço.
async function buscarPorNome(db, { nome, menosId = null }) {
  const { rows } = await db.query(
    'select id, ativo from clientes where chave_do_nome(nome) = chave_do_nome($1) and id is distinct from $2::uuid',
    [nome, menosId]
  );
  return mapRow(rows[0]);
}

async function criar(db, { nome, telefone, documento }) {
  const { rows } = await db.query('insert into clientes (nome, telefone, documento) values ($1, $2, $3) returning id', [
    nome,
    telefone,
    documento,
  ]);
  return rows[0].id;
}

async function alterar(db, { id, nome, telefone, documento }) {
  await db.query('update clientes set nome = $2, telefone = $3, documento = $4, versao = versao + 1 where id = $1', [
    id,
    nome,
    telefone,
    documento,
  ]);
}

async function mudarAtivo(db, id, ativo) {
  await db.query('update clientes set ativo = $2 where id = $1', [id, ativo]);
}

module.exports = { alterar, buscar, buscarComEnderecos, buscarPorNome, criar, listar, listarAtivos, mudarAtivo, travar };
