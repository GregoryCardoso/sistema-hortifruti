// As perdas (RN63). Tudo aqui é só do admin.
const { mapRow } = require('./modelHelpers');

const DA_PERDA = `p.id, p.nome, p.unidade, p.conteudo, p.quantidade, p.motivo, p.lancado_em, p.lancado_por as autor_id, autor.nome as lancado_por,
  quem.nome as anulado_por, p.anulado_em, p.motivo_anulacao
  from perdas p join perfis autor on autor.id = p.lancado_por left join perfis quem on quem.id = p.anulado_por`;
const mapPerda = (row) => mapRow(row, { quantidade: ['quantidade'] });

async function listar(db, limite) {
  const { rows } = await db.query(`select ${DA_PERDA} order by p.lancado_em desc, p.id limit $1`, [limite]);
  return rows.map(mapPerda);
}

async function buscar(db, id) {
  const { rows } = await db.query(`select ${DA_PERDA} where p.id = $1`, [id]);
  return mapPerda(rows[0]);
}

// `false` se o `id` já existe: quem chegou junto grava uma vez só.
async function criar(db, { id, produtoUnidadeId = null, unidadeDigitadaId = null, nome, unidade, conteudo = null, quantidade, motivo, usuarioId, agora }) {
  const { rowCount } = await db.query(
    `insert into perdas (id, produto_unidade_id, unidade_digitada_id, nome, unidade, conteudo, quantidade, motivo, lancado_por, lancado_em)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) on conflict (id) do nothing`,
    [id, produtoUnidadeId, unidadeDigitadaId, nome, unidade, conteudo, quantidade, motivo, usuarioId, agora]
  );
  return rowCount === 1;
}

// Vale a primeira anulação. A perda continua guardada.
async function anular(db, { id, motivo, usuarioId, agora }) {
  await db.query('update perdas set anulado_por = $2, anulado_em = $3, motivo_anulacao = $4 where id = $1 and anulado_em is null', [id, usuarioId, agora, motivo]);
}

module.exports = { anular, buscar, criar, listar };
