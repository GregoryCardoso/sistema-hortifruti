// As linhas de cada arquivo do mês. `inicio` e `fim` são o primeiro e o último dia, em São Paulo.
// Os filtros são os mesmos de `resumo_financeiro`: os arquivos precisam somar igual a ela.
const { mapRow, paraCentavos } = require('./modelHelpers');

const noPeriodo = (coluna) => `(${coluna} >= $1::date::timestamp at time zone 'America/Sao_Paulo' and ${coluna} < ($2::date + 1)::timestamp at time zone 'America/Sao_Paulo')`;

// Entregue e corrigida para zero, a visão deixa a situação vazia: nas telas ela é paga, e aqui também.
async function listarNotas(db, { inicio, fim }) {
  const { rows } = await db.query(
    `select n.numero, n.data_entrega, c.nome as cliente, n.total, n.pago, n.saldo, coalesce(n.situacao_pagamento, 'pago') as situacao_pagamento
     from notas_resumo n join clientes c on c.id = n.cliente_id
     where n.status = 'entregue' and n.data_entrega between $1 and $2
     order by n.data_entrega, n.numero`,
    [inicio, fim]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['total', 'pago', 'saldo'], inteiro: ['numero'] }));
}

// Os recebidos ou estornados no período. `notas` são os números em que o dinheiro entrou, também os já desfeitos pelo estorno.
async function listarPagamentos(db, { inicio, fim }) {
  const { rows } = await db.query(
    `select p.id, c.nome as cliente, p.valor, p.metodo::text as metodo, p.recebido_em, a.nome as recebido_por, p.estornado_em, p.motivo_estorno,
            array(select distinct n.numero from pagamento_notas x join notas n on n.id = x.nota_id where x.pagamento_id = p.id order by n.numero)::text[] as notas
     from pagamentos p join clientes c on c.id = p.cliente_id join perfis a on a.id = p.recebido_por
     where ${noPeriodo('p.recebido_em')} or ${noPeriodo('p.estornado_em')}
     order by p.recebido_em, p.id`,
    [inicio, fim]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['valor'] }));
}

async function listarVendasPedra(db, { inicio, fim }) {
  const { rows } = await db.query(
    `select v.data, v.vendida_em, v.valor_pix as pix, v.valor_dinheiro as dinheiro, v.valor_cartao as cartao, v.valor_total as total, a.nome as vendido_por,
            (select json_agg(json_build_object('nome', i.nome, 'unidade', i.unidade, 'quantidade', i.quantidade::text, 'preco', i.preco_unitario::text) order by i.id)
             from venda_pedra_itens i where i.venda_id = v.id) as itens
     from vendas_pedra v join perfis a on a.id = v.vendido_por
     where v.anulada_em is null and v.data between $1 and $2
     order by v.data, v.vendida_em, v.id`,
    [inicio, fim]
  );
  return rows.map((row) => {
    const venda = mapRow(row, { dinheiro: ['pix', 'dinheiro', 'cartao', 'total'] });
    return { ...venda, itens: (venda.itens ?? []).map(({ quantidade, preco, ...item }) => ({ ...item, quantidade: Number(quantidade), precoCentavos: paraCentavos(preco) })) };
  });
}

// Os que aconteceram ou foram pagos no período.
async function listarLancamentos(db, { inicio, fim }) {
  const { rows } = await db.query(
    `select l.tipo::text as tipo, c.nome as categoria, l.descricao, s.nome as socio, l.data, l.pago_em, l.metodo::text as metodo, l.valor
     from lancamentos l join categorias_financeiras c on c.id = l.categoria_id left join perfis s on s.id = l.socio_id
     where l.anulado_em is null and (l.data between $1 and $2 or l.pago_em between $1 and $2)
     order by l.tipo, l.data, l.criado_em, l.id`,
    [inicio, fim]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['valor'] }));
}

// As compras com preço, com o total arredondado em cada uma. As sem preço ficam fora.
async function listarCompras(db, { inicio, fim }) {
  const { rows } = await db.query(
    `select k.nome, k.unidade, k.quantidade, f.nome as fornecedor, k.lancado_em, round(k.quantidade * x.preco_unitario, 2) as valor
     from coletas k join coleta_precos x on x.coleta_id = k.id and x.trocado_em is null join fornecedores f on f.id = k.fornecedor_id
     where k.anulado_em is null and ${noPeriodo('k.lancado_em')}
     order by k.lancado_em, k.id`,
    [inicio, fim]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['valor'], quantidade: ['quantidade'] }));
}

// Os pagos ou estornados no período.
async function listarPagamentosAoFornecedor(db, { inicio, fim }) {
  const { rows } = await db.query(
    `select f.nome as fornecedor, g.valor, g.metodo::text as metodo, g.pago_em, g.estornado_em
     from pagamentos_fornecedor g join fornecedores f on f.id = g.fornecedor_id
     where g.pago_em between $1 and $2 or ${noPeriodo('g.estornado_em')}
     order by g.pago_em, g.lancado_em, g.id`,
    [inicio, fim]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['valor'] }));
}

module.exports = { listarCompras, listarLancamentos, listarNotas, listarPagamentos, listarPagamentosAoFornecedor, listarVendasPedra };
