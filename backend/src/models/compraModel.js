// O preço de compra de cada lançamento da coleta. `coleta_precos` é só do admin: nenhuma consulta da Coleta passa por aqui.
const { mapRow, paraNumeric } = require('./modelHelpers');

// Número só desta trava, diferente dos outros `pg_advisory` do sistema.
const TRAVA_DAS_COMPRAS = 20270101;

// As duas vêm sempre logo depois da conferência de quem escreve e antes de qualquer outra trava. Quem anula segura o próprio lançamento e ainda
// mexe em outros, que recebem a sobra: sem esta trava, poderia se cruzar com quem põe preço em vários. Uma anulação não espera a outra.
// Corrigir usa a de pôr preços, que é exclusiva: mexe nas encomendas de dois produtos, e duas correções cruzadas se esperariam para sempre.
async function travarParaPorPrecos(db) {
  await db.query('select pg_advisory_xact_lock($1)', [TRAVA_DAS_COMPRAS]);
}

async function travarParaAnular(db) {
  await db.query('select pg_advisory_xact_lock_shared($1)', [TRAVA_DAS_COMPRAS]);
}

// O preço que vale. Por subconsulta, como em `encomendaModel`.
const PRECO = '(select y.preco_unitario from coleta_precos y where y.coleta_id = k.id and y.trocado_em is null)';
const SEM_PRECO = 'not exists (select 1 from coleta_precos y where y.coleta_id = k.id and y.trocado_em is null)';
// O que entra na conta de alguém: a marcação antiga não tem fornecedor, e o anulado não conta.
const CONTA = 'k.fornecedor_id is not null and k.anulado_em is null';

// Quantos estão sem preço, de todos os dias, e os `limite` mais novos. Juntos: cada um sozinho leria a tabela inteira de novo.
async function buscarSemPreco(db, limite) {
  const { rows } = await db.query(
    `with sem as materialized (select k.id, k.lancado_em from coletas k where ${CONTA} and ${SEM_PRECO})
     select (select count(*)::int from sem) as quantos, array(select id from sem order by lancado_em desc, id limit $1) as ids`,
    [limite]
  );
  return rows[0];
}

// Os lançamentos de um dia, em São Paulo, ou os destes `ids` que ainda estão sem preço.
// O total é arredondado em cada lançamento, em numeric, como na nota.
async function listar(db, { data, ids }) {
  const quais = ids
    ? `k.id = any($1::uuid[]) and ${SEM_PRECO}`
    : "k.lancado_em >= $1::date::timestamp at time zone 'America/Sao_Paulo' and k.lancado_em < ($1::date + 1)::timestamp at time zone 'America/Sao_Paulo'";
  const { rows } = await db.query(
    `select x.*, round(x.quantidade * x.preco, 2) as total
     from (
       select k.id, k.nome, k.unidade, k.conteudo, k.quantidade, k.lancado_em, autor.nome as lancado_por, f.id as fornecedor_id, f.nome as fornecedor,
              ${PRECO} as preco,
              coalesce((select y.da_encomenda from coleta_precos y where y.coleta_id = k.id and y.trocado_em is null), false) as da_encomenda,
              (select y.preco_unitario from coleta_precos y where y.coleta_id = k.id and y.trocado_em is not null order by y.trocado_em desc, y.definido_em desc limit 1) as anterior
       from coletas k
       join fornecedores f on f.id = k.fornecedor_id
       join perfis autor on autor.id = k.lancado_por
       where ${CONTA} and ${quais}
     ) x
     order by x.lancado_em, x.id`,
    [ids ?? data]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['preco', 'anterior', 'total'], quantidade: ['quantidade'] }));
}

// Em ordem de `id`: dois que mexem nos mesmos nunca se cruzam. O preço é lido depois, em outra consulta: nesta, quem esperou veria o de antes da espera.
async function travarLancamentos(db, ids) {
  const { rows } = await db.query(
    `select k.id, k.nome, f.nome as fornecedor, k.anulado_em
     from coletas k join fornecedores f on f.id = k.fornecedor_id
     where k.id = any($1::uuid[])
     order by k.id
     for update of k`,
    [ids]
  );
  return rows.map((row) => mapRow(row));
}

async function buscarPrecos(db, ids) {
  const { rows } = await db.query('select coleta_id as lancamento_id, preco_unitario as preco from coleta_precos where coleta_id = any($1::uuid[]) and trocado_em is null', [ids]);
  return rows.map((row) => mapRow(row, { dinheiro: ['preco'] }));
}

// O que o admin pôs. O anterior fica guardado. Chamar com os lançamentos travados ou acabados de gravar.
async function trocarPrecos(db, { precos, usuarioId, agora }) {
  const ids = precos.map((preco) => preco.lancamentoId);
  await db.query('update coleta_precos set trocado_em = $2 where coleta_id = any($1::uuid[]) and trocado_em is null', [ids, agora]);
  await db.query(
    `insert into coleta_precos (coleta_id, preco_unitario, definido_por, definido_em)
     select novo.id, novo.valor, $3, $4 from unnest($1::uuid[], $2::numeric[]) as novo(id, valor)`,
    [ids, precos.map((preco) => paraNumeric(preco.precoCentavos)), usuarioId, agora]
  );
}

// Se dois lançamentos são do mesmo fornecedor, produto e unidade. O escrito à mão casa por nome e unidade, como na encomenda.
async function saoDoMesmoProduto(db, umId, outroId) {
  const { rowCount } = await db.query(
    `select 1 from coletas k
     join coletas n on n.id = $2 and n.fornecedor_id = k.fornecedor_id
       and (n.produto_unidade_id = k.produto_unidade_id or (n.unidade_digitada_id = k.unidade_digitada_id and chave_do_nome(n.nome) = chave_do_nome(k.nome)))
     where k.id = $1`,
    [umId, outroId]
  );
  return rowCount > 0;
}

// A correção fica com o preço do errado (RN68).
async function copiarPreco(db, { de, para, agora }) {
  await db.query(
    `insert into coleta_precos (coleta_id, preco_unitario, da_encomenda, definido_por, definido_em)
     select $2, preco_unitario, da_encomenda, definido_por, $3 from coleta_precos where coleta_id = $1 and trocado_em is null`,
    [de, para, agora]
  );
}

// Cada encomenda que cada um destes lançamentos abateu, com o preço dela agora. Só dos lançamentos ainda sem preço.
async function listarAbatidasSemPreco(db, ids) {
  const { rows } = await db.query(
    `select k.id as lancamento_id, y.preco_unitario as preco, y.definido_por
     from coletas k
     join encomenda_coletas x on x.coleta_id = k.id
     join encomendas e on e.id = x.encomenda_id
     left join encomenda_precos y on y.encomenda_id = e.id and y.trocado_em is null
     where k.id = any($1::uuid[]) and ${SEM_PRECO}
     order by k.id, e.encomendado_em, e.id`,
    [ids]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['preco'] }));
}

// O herdado só entra onde não há preço: nunca troca nenhum. O índice único é a última barreira.
async function herdarPrecos(db, { precos, agora }) {
  await db.query(
    `insert into coleta_precos (coleta_id, preco_unitario, da_encomenda, definido_por, definido_em)
     select novo.id, novo.valor, true, novo.por, $4 from unnest($1::uuid[], $2::numeric[], $3::uuid[]) as novo(id, valor, por)
     on conflict (coleta_id) where trocado_em is null do nothing`,
    [precos.map((preco) => preco.lancamentoId), precos.map((preco) => paraNumeric(preco.precoCentavos)), precos.map((preco) => preco.definidoPor), agora]
  );
}

module.exports = { buscarPrecos, buscarSemPreco, copiarPreco, herdarPrecos, listar, listarAbatidasSemPreco, saoDoMesmoProduto, travarLancamentos, travarParaAnular, travarParaPorPrecos, trocarPrecos };
