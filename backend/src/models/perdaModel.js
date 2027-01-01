// As perdas (RN63). Tudo aqui é só do admin.
const { mapRow } = require('./modelHelpers');

const DA_PERDA = `p.id, p.nome, p.unidade, p.conteudo, p.quantidade, p.motivo, p.lancado_em, p.lancado_por as autor_id, autor.nome as lancado_por,
  p.produto_unidade_id, p.unidade_digitada_id, coalesce(u.aceita_fracao, false) as aceita_fracao,
  quem.nome as anulado_por, p.anulado_em, p.motivo_anulacao
  from perdas p join perfis autor on autor.id = p.lancado_por left join perfis quem on quem.id = p.anulado_por
  left join produto_unidades v on v.id = p.produto_unidade_id left join unidades u on u.id = coalesce(v.unidade_id, p.unidade_digitada_id)`;
const mapPerda = (row) => mapRow(row, { quantidade: ['quantidade'] });

// Com a mesma hora, a que vale vem antes das erradas que ela corrige (RN68).
async function listar(db, limite) {
  const { rows } = await db.query(`select ${DA_PERDA} order by p.lancado_em desc, p.anulado_em desc, p.id limit $1`, [limite]);
  return rows.map(mapPerda);
}

async function buscar(db, id) {
  const { rows } = await db.query(`select ${DA_PERDA} where p.id = $1`, [id]);
  return mapPerda(rows[0]);
}

// Se este `id` é de uma correção, qual lançamento ela corrige e quem corrigiu (RN68).
async function buscarCorrecao(db, id) {
  const { rows } = await db.query('select n.corrige_id, e.anulado_por as corrigido_por_id from perdas n left join perdas e on e.id = n.corrige_id where n.id = $1', [id]);
  return mapRow(rows[0]);
}

// `false` se o `id` já existe: quem chegou junto grava uma vez só.
async function criar(db, { id, produtoUnidadeId = null, unidadeDigitadaId = null, nome, unidade, conteudo = null, quantidade, motivo, usuarioId, lancadoEm, corrigeId = null }) {
  const { rowCount } = await db.query(
    `insert into perdas (id, produto_unidade_id, unidade_digitada_id, nome, unidade, conteudo, quantidade, motivo, lancado_por, lancado_em, corrige_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict (id) do nothing`,
    [id, produtoUnidadeId, unidadeDigitadaId, nome, unidade, conteudo, quantidade, motivo, usuarioId, lancadoEm, corrigeId]
  );
  return rowCount === 1;
}

// Diz se anulou. Vale a primeira anulação. A perda continua guardada.
async function anular(db, { id, motivo, usuarioId, agora }) {
  const { rowCount } = await db.query('update perdas set anulado_por = $2, anulado_em = $3, motivo_anulacao = $4 where id = $1 and anulado_em is null', [id, usuarioId, agora, motivo]);
  return rowCount === 1;
}

module.exports = { anular, buscar, buscarCorrecao, criar, listar };
