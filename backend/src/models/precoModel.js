const { mapRow, paraNumeric } = require('./modelHelpers');

// Número só desta trava, diferente dos outros `pg_advisory` do sistema.
const TRAVA_DOS_PRECOS = 20261230;

// O preço que vale para o cliente em `agora`, ou nada: o dele vale mais que o geral, mesmo sendo mais antigo (RN14).
// Junta à consulta que tem `produto_unidades v`. O valor sai em `x.valor`, e desde quando, em `x.valido_desde`.
// `cliente` e `agora` são parâmetros, como '$1', ou colunas da consulta. Com `cliente` 'null', só o geral.
// Filtra por cliente mesmo com o RLS: quem grava o pedido é o papel dono, que vê o preço de todos.
const precoVigente = ({ cliente, agora }) => `
  left join lateral (
    select valor, valido_desde from precos
    where produto_unidade_id = v.id and (cliente_id is null or cliente_id = ${cliente}::uuid) and valido_desde <= ${agora}::timestamptz
    order by (cliente_id is not null) desc, valido_desde desc, id
    limit 1
  ) x on true`;

// As duas são sempre o primeiro comando da transação: quem a pedisse já segurando uma nota poderia travar com um lançamento.
// Quem lança preços fica sozinho. Quem lê preço para gravar um item não espera outro que também só lê.
async function travarParaLancar(db) {
  await db.query('select pg_advisory_xact_lock($1)', [TRAVA_DOS_PRECOS]);
}

async function travarParaLer(db) {
  await db.query('select pg_advisory_xact_lock_shared($1)', [TRAVA_DOS_PRECOS]);
}

// Um produto em uma unidade, com o preço geral vigente em $1.
const GERAIS = `
  select v.id as produto_unidade_id, p.nome, p.categoria, u.nome as unidade, v.conteudo, v.principal, p.disponivel,
         p.ativo and v.ativo and u.ativo as ativo, x.valor as preco, x.valido_desde as desde
  from produto_unidades v
  join produtos p on p.id = v.produto_id
  join unidades u on u.id = v.unidade_id
  ${precoVigente({ cliente: 'null', agora: '$1' })}`;
const paraGeral = (row) => mapRow(row, { dinheiro: ['preco'] });

// Os ativos, e também os de `ids`, mesmo desativados.
async function listarGerais(db, { ids, agora }) {
  const { rows } = await db.query(`${GERAIS} where (p.ativo and v.ativo and u.ativo) or v.id = any($2::uuid[])`, [agora, ids]);
  return rows.map(paraGeral);
}

async function buscarGerais(db, { ids, agora }) {
  const { rows } = await db.query(`${GERAIS} where v.id = any($2::uuid[])`, [agora, ids]);
  return rows.map(paraGeral);
}

// O último preço geral com hora depois de `agora`. Só existe se o relógio do servidor voltou.
async function listarAdiantados(db, { ids, agora }) {
  const { rows } = await db.query(
    `select distinct on (produto_unidade_id) produto_unidade_id, valor as preco, valido_desde as desde from precos
     where produto_unidade_id = any($1::uuid[]) and cliente_id is null and valido_desde > $2
     order by produto_unidade_id, valido_desde desc, id`,
    [ids, agora]
  );
  return rows.map(paraGeral);
}

// Preço novo é linha nova: o anterior continua guardado.
async function criarGerais(db, { precos, definidoPor }) {
  await db.query(
    `insert into precos (produto_unidade_id, valor, valido_desde, definido_por)
     select novo.id, novo.valor, novo.desde, $4 from unnest($1::uuid[], $2::numeric[], $3::timestamptz[]) as novo(id, valor, desde)`,
    [precos.map((preco) => preco.produtoUnidadeId), precos.map((preco) => paraNumeric(preco.valorCentavos)), precos.map((preco) => preco.desde), definidoPor]
  );
}

module.exports = { buscarGerais, criarGerais, listarAdiantados, listarGerais, precoVigente, travarParaLancar, travarParaLer };
