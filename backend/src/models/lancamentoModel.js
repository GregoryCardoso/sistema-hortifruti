// Despesa, outra receita e retirada, lançadas à mão (RN34). Tudo aqui é só do admin.
const { mapRow, paraNumeric } = require('./modelHelpers');

const DO_LANCAMENTO = `l.id, l.tipo::text as tipo, c.nome as categoria, l.descricao, l.valor, l.data, l.pago_em, l.metodo::text as metodo, socio.nome as socio,
  l.comprovante_path is not null as tem_comprovante, l.criado_por as autor_id, autor.nome as criado_por, l.criado_em, pagou.nome as pago_por,
  quem.nome as anulado_por, l.anulado_em, l.motivo_anulacao
  from lancamentos l
  join categorias_financeiras c on c.id = l.categoria_id
  join perfis autor on autor.id = l.criado_por
  left join perfis socio on socio.id = l.socio_id
  left join perfis pagou on pagou.id = l.pago_por
  left join perfis quem on quem.id = l.anulado_por`;
const mapLancamento = (row) => mapRow(row, { dinheiro: ['valor'] });

async function listarCategorias(db) {
  const { rows } = await db.query('select id, nome, tipo::text as tipo from categorias_financeiras where ativo');
  return rows.map((row) => mapRow(row));
}

async function listarSocios(db) {
  const { rows } = await db.query("select id, nome from perfis where papel = 'admin' and ativo");
  return rows.map((row) => mapRow(row));
}

async function categoriaVale(db, { categoriaId, tipo }) {
  return (await db.query('select 1 from categorias_financeiras where id = $1 and tipo = $2 and ativo', [categoriaId, tipo])).rowCount > 0;
}

async function socioVale(db, socioId) {
  return (await db.query("select 1 from perfis where id = $1 and papel = 'admin' and ativo", [socioId])).rowCount > 0;
}

// Os meses, AAAA-MM, que têm algum lançamento, também anulado.
async function listarMeses(db) {
  const { rows } = await db.query("select distinct to_char(data, 'YYYY-MM') as mes from lancamentos");
  return rows.map(({ mes }) => mes);
}

// `inicio` é o primeiro dia do mês. Vale o mês em que aconteceu, e não o do pagamento.
async function listar(db, inicio) {
  const { rows } = await db.query(
    `select ${DO_LANCAMENTO} where l.data >= $1::date and l.data < $1::date + interval '1 month' order by l.data desc, l.criado_em desc, l.id`,
    [inicio]
  );
  return rows.map(mapLancamento);
}

// RN39: a despesa sem data de pagamento, de todos os meses, da mais antiga para a mais nova.
async function listarAPagar(db) {
  const { rows } = await db.query(`select ${DO_LANCAMENTO} where l.tipo = 'despesa' and l.pago_em is null and l.anulado_em is null order by l.data, l.criado_em, l.id`);
  return rows.map(mapLancamento);
}

// RN41: se alguma despesa aconteceu no período, paga ou não.
async function temDespesa(db, { inicio, fim }) {
  return (await db.query("select 1 from lancamentos where tipo = 'despesa' and anulado_em is null and data between $1 and $2 limit 1", [inicio, fim])).rowCount > 0;
}

// Quanto cada sócio retirou, pela data em que o dinheiro saiu.
async function somarRetiradas(db, { inicio, fim }) {
  const { rows } = await db.query(
    `select s.id, s.nome, sum(l.valor) as valor from lancamentos l join perfis s on s.id = l.socio_id
     where l.tipo = 'retirada' and l.anulado_em is null and l.pago_em between $1 and $2 group by s.id order by s.id`,
    [inicio, fim]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['valor'] }));
}

async function buscar(db, id) {
  const { rows } = await db.query(`select ${DO_LANCAMENTO} where l.id = $1`, [id]);
  return mapLancamento(rows[0]);
}

async function travar(db, id) {
  await db.query('select 1 from lancamentos where id = $1 for update', [id]);
}

// `false` se o `id` já existe: quem chegou junto grava uma vez só.
async function criar(db, { id, tipo, categoriaId, descricao, valorCentavos, data, pagoEm, metodo, socioId, usuarioId, agora }) {
  const { rowCount } = await db.query(
    `insert into lancamentos (id, tipo, categoria_id, descricao, valor, data, pago_em, metodo, socio_id, criado_por, criado_em)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict (id) do nothing`,
    [id, tipo, categoriaId, descricao, paraNumeric(valorCentavos), data, pagoEm, metodo, socioId, usuarioId, agora]
  );
  return rowCount === 1;
}

// Vale o primeiro pagamento.
async function pagar(db, { id, pagoEm, metodo, usuarioId }) {
  await db.query("update lancamentos set pago_em = $2, metodo = $3, pago_por = $4 where id = $1 and tipo = 'despesa' and pago_em is null and anulado_em is null", [id, pagoEm, metodo, usuarioId]);
}

// Vale a primeira anulação. O lançamento continua guardado.
async function anular(db, { id, motivo, usuarioId, agora }) {
  await db.query('update lancamentos set anulado_por = $2, anulado_em = $3, motivo_anulacao = $4 where id = $1 and anulado_em is null', [id, usuarioId, agora, motivo]);
}

// O caminho do arquivo só serve ao service, e nunca sai na API.
async function buscarComprovante(db, id) {
  return (await db.query('select comprovante_path from lancamentos where id = $1', [id])).rows[0]?.comprovante_path ?? null;
}

// Um comprovante só, e nunca em lançamento anulado.
async function guardarComprovante(db, id, caminho) {
  await db.query('update lancamentos set comprovante_path = $2 where id = $1 and comprovante_path is null and anulado_em is null', [id, caminho]);
}

module.exports = {
  anular, buscar, buscarComprovante, categoriaVale, criar, guardarComprovante, listar, listarAPagar, listarCategorias, listarMeses, listarSocios, pagar, socioVale, somarRetiradas, temDespesa, travar,
};
