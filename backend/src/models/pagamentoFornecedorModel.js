// O pagamento ao fornecedor e a conta dele (RN62). Tudo aqui é só do admin: nenhuma consulta da Coleta passa por aqui.
const { mapRow, paraNumeric } = require('./modelHelpers');

const DO_PAGAMENTO = `g.id, g.fornecedor_id, g.valor, g.metodo::text as metodo, g.pago_em, g.lancado_por as autor_id, autor.nome as lancado_por, g.lancado_em,
  quem.nome as estornado_por, g.estornado_em, g.motivo_estorno
  from pagamentos_fornecedor g join perfis autor on autor.id = g.lancado_por left join perfis quem on quem.id = g.estornado_por`;
const mapPagamento = (row) => mapRow(row, { dinheiro: ['valor'] });

// Os totais, de todo o histórico, na mesma conta da lista de fornecedores.
async function buscarResumo(db, fornecedorId) {
  const { rows } = await db.query('select comprado, pago, falta_pagar, sem_preco from fornecedores_resumo where id = $1', [fornecedorId]);
  return mapRow(rows[0], { dinheiro: ['comprado', 'pago', 'falta_pagar'], inteiro: ['sem_preco'] });
}

// Os meses, AAAA-MM, em que há coleta, em São Paulo, ou pagamento. Também os anulados e os estornados, que continuam nas listas.
async function listarMeses(db, fornecedorId) {
  const { rows } = await db.query(
    `select to_char(lancado_em at time zone 'America/Sao_Paulo', 'YYYY-MM') as mes from coletas where fornecedor_id = $1
     union select to_char(pago_em, 'YYYY-MM') from pagamentos_fornecedor where fornecedor_id = $1`,
    [fornecedorId]
  );
  return rows.map(({ mes }) => mes);
}

// `inicio` é o primeiro dia do mês. O mês do lançamento é o do dia da coleta, em São Paulo. O total é arredondado em cada um, como na visão.
async function listarLancamentos(db, { fornecedorId, inicio }) {
  const { rows } = await db.query(
    `select k.id, k.nome, k.unidade, k.conteudo, k.quantidade, k.lancado_em, autor.nome as lancado_por, v.preco_unitario as preco, round(k.quantidade * v.preco_unitario, 2) as total,
            quem.nome as anulado_por, k.anulado_em, k.motivo_anulacao
     from coletas k
     join perfis autor on autor.id = k.lancado_por
     left join perfis quem on quem.id = k.anulado_por
     left join coleta_precos v on v.coleta_id = k.id and v.trocado_em is null
     where k.fornecedor_id = $1
       and k.lancado_em >= $2::date::timestamp at time zone 'America/Sao_Paulo' and k.lancado_em < ($2::date + interval '1 month') at time zone 'America/Sao_Paulo'
     order by k.lancado_em desc, k.anulado_em desc, k.id`,
    [fornecedorId, inicio]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['preco', 'total'], quantidade: ['quantidade'] }));
}

async function listarPagamentos(db, { fornecedorId, inicio }) {
  const { rows } = await db.query(
    `select ${DO_PAGAMENTO}
     where g.fornecedor_id = $1 and g.pago_em >= $2::date and g.pago_em < $2::date + interval '1 month'
     order by g.pago_em desc, g.lancado_em desc, g.id`,
    [fornecedorId, inicio]
  );
  return rows.map(mapPagamento);
}

async function buscar(db, id) {
  const { rows } = await db.query(`select ${DO_PAGAMENTO} where g.id = $1`, [id]);
  return mapPagamento(rows[0]);
}

// `false` se o `id` já existe: quem chegou junto grava uma vez só.
async function criar(db, { id, fornecedorId, valorCentavos, metodo, pagoEm, usuarioId, agora }) {
  const { rowCount } = await db.query(
    `insert into pagamentos_fornecedor (id, fornecedor_id, valor, metodo, pago_em, lancado_por, lancado_em)
     values ($1, $2, $3, $4, $5, $6, $7) on conflict (id) do nothing`,
    [id, fornecedorId, paraNumeric(valorCentavos), metodo, pagoEm, usuarioId, agora]
  );
  return rowCount === 1;
}

// Vale o primeiro estorno. O pagamento continua guardado.
async function estornar(db, { id, motivo, usuarioId, agora }) {
  await db.query('update pagamentos_fornecedor set estornado_por = $2, estornado_em = $3, motivo_estorno = $4 where id = $1 and estornado_em is null', [id, usuarioId, agora, motivo]);
}

module.exports = { buscar, buscarResumo, criar, estornar, listarLancamentos, listarMeses, listarPagamentos };
