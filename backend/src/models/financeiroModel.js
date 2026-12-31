// As contas do Financeiro (RN36 a RN41, RN48). Só leitura e só do admin. As somas são do banco, em numeric.
const { CHAVE_DO_PRODUTO } = require('./chaveDoNome');
const { mapRow } = require('./modelHelpers');

const NUMEROS = ['vendido_notas', 'vendido_pedra', 'receitas_avulsas', 'compras', 'despesas', 'resultado', 'entrou', 'saiu', 'movimento_caixa'];

// `null` para quem não é admin: a função devolve zero linhas.
async function resumir(db, { inicio, fim }) {
  const { rows } = await db.query('select * from resumo_financeiro($1, $2)', [inicio, fim]);
  return mapRow(rows[0], { dinheiro: NUMEROS });
}

// Os lançamentos da coleta que o resumo deixou de fora por não terem preço.
async function contarComprasSemPreco(db, { inicio, fim }) {
  const { rows } = await db.query(
    `select count(*) as quantos from coletas k
     where k.fornecedor_id is not null and k.anulado_em is null
       and k.lancado_em >= $1::date::timestamp at time zone 'America/Sao_Paulo' and k.lancado_em < ($2::date + 1)::timestamp at time zone 'America/Sao_Paulo'
       and not exists (select 1 from coleta_precos x where x.coleta_id = k.id and x.trocado_em is null)`,
    [inicio, fim]
  );
  return mapRow(rows[0], { inteiro: ['quantos'] }).quantos;
}

// As notas entregues que faltam receber, de todos os meses, da mais antiga para a mais nova. Também do cliente desativado (RN52).
async function listarNotasAReceber(db) {
  const { rows } = await db.query(
    `select r.id, r.numero, r.data_entrega, r.saldo, r.cliente_id, c.nome as cliente, c.ativo
     from notas_resumo r join clientes c on c.id = r.cliente_id
     where r.status = 'entregue' and r.saldo > 0
     order by r.data_entrega, r.numero`
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['saldo'], inteiro: ['numero'] }));
}

// A soma dos saldos de `listarNotasAReceber`, sem refazer a conta nota por nota: só o Resumo usa.
async function somarAReceber(db) {
  const { rows } = await db.query(
    `with t as (
       select p.nota_id, sum(round(i.qtd_entregue * i.preco_unitario, 2)) as total
       from pedidos p join pedido_itens i on i.pedido_id = p.id where p.status = 'enviado' group by p.nota_id
     ), g as (
       select nota_id, sum(valor_aplicado) as pago from pagamento_notas where desfeita_em is null group by nota_id
     )
     select coalesce(sum(t.total - coalesce(g.pago, 0)), 0) as total
     from notas n join t on t.nota_id = n.id left join g on g.nota_id = n.id
     where n.status = 'entregue' and t.total > coalesce(g.pago, 0)`
  );
  return mapRow(rows[0], { dinheiro: ['total'] }).totalCentavos;
}

// O que cada pessoa recebeu das notas e da pedra, e o que foi estornado do que ela recebeu, em cada forma. Uma linha por pessoa e fonte.
// Vale o pagamento inteiro, também a sobra, e usar crédito não é receber. O estorno conta no dia dele (RN38).
async function somarRecebidoPorPessoa(db, { inicio, fim }) {
  const { rows } = await db.query(
    `with dias as (
       select $1::date::timestamp at time zone 'America/Sao_Paulo' as desde, ($2::date + 1)::timestamp at time zone 'America/Sao_Paulo' as ate
     ), valores as (
       select 'notas' as fonte, p.recebido_por as pessoa, p.metodo, p.valor from pagamentos p, dias where p.recebido_em >= dias.desde and p.recebido_em < dias.ate
       union all
       select 'estornado', p.recebido_por, p.metodo, p.valor from pagamentos p, dias where p.estornado_em >= dias.desde and p.estornado_em < dias.ate
       union all
       select 'pedra', v.vendido_por, f.metodo, f.valor
       from vendas_pedra v cross join lateral (values ('pix'::metodo_pagamento, v.valor_pix), ('dinheiro', v.valor_dinheiro), ('cartao', v.valor_cartao)) f(metodo, valor)
       where v.anulada_em is null and v.data between $1 and $2
     )
     select x.fonte, a.id, a.nome,
            coalesce(sum(x.valor) filter (where x.metodo = 'pix'), 0) as pix, coalesce(sum(x.valor) filter (where x.metodo = 'dinheiro'), 0) as dinheiro,
            coalesce(sum(x.valor) filter (where x.metodo = 'cartao'), 0) as cartao, sum(x.valor) as total
     from valores x join perfis a on a.id = x.pessoa
     group by x.fonte, a.id order by a.id`,
    [inicio, fim]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['pix', 'dinheiro', 'cartao', 'total'] }));
}

// Por produto e unidade, com o mesmo recorte de `vendido_notas` e `vendido_pedra`. `origem`: 'todas', 'notas' ou 'pedra'.
// Do catálogo, o nome de agora; do escrito à mão, o mais novo.
async function somarVendidos(db, { inicio, fim, origem }) {
  const { rows } = await db.query(
    `with itens as (
       select i.id, i.produto_unidade_id, i.unidade_digitada_id, i.nome, i.qtd_entregue as quantidade, i.preco_unitario as preco, p.criado_em as em
       from notas n join pedidos p on p.nota_id = n.id join pedido_itens i on i.pedido_id = p.id
       where $3 in ('todas', 'notas') and n.status = 'entregue' and n.data_entrega between $1 and $2 and p.status = 'enviado' and i.qtd_entregue > 0
       union all
       select i.id, i.produto_unidade_id, i.unidade_digitada_id, i.nome, i.quantidade, i.preco_unitario, v.vendida_em
       from vendas_pedra v join venda_pedra_itens i on i.venda_id = v.id
       where $3 in ('todas', 'pedra') and v.anulada_em is null and v.data between $1 and $2
     ), somados as (
       select ${CHAVE_DO_PRODUTO} as chave, produto_unidade_id, case when produto_unidade_id is null then unidade_digitada_id end as unidade_id,
              (array_agg(nome order by em desc, id) filter (where produto_unidade_id is null))[1] as escrito,
              sum(quantidade) as quantidade, coalesce(sum(round(quantidade * preco, 2)), 0) as valor
       from itens group by 1, 2, 3
     )
     select s.chave, coalesce(d.nome, s.escrito) as nome, u.nome as unidade, v.conteudo, s.quantidade, s.valor
     from somados s
     left join produto_unidades v on v.id = s.produto_unidade_id
     left join produtos d on d.id = v.produto_id
     join unidades u on u.id = coalesce(v.unidade_id, s.unidade_id)
     order by s.chave`,
    [inicio, fim, origem]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['valor'], quantidade: ['quantidade'] }));
}

// RN48: a venda na pedra sem itens entra no resumo, mas não em Mais vendidos.
async function somarSoComTotal(db, { inicio, fim }) {
  const { rows } = await db.query(
    `select coalesce(sum(v.valor_total), 0) as total from vendas_pedra v
     where v.anulada_em is null and v.data between $1 and $2 and not exists (select 1 from venda_pedra_itens i where i.venda_id = v.id)`,
    [inicio, fim]
  );
  return mapRow(rows[0], { dinheiro: ['total'] }).totalCentavos;
}

module.exports = { contarComprasSemPreco, listarNotasAReceber, resumir, somarAReceber, somarRecebidoPorPessoa, somarSoComTotal, somarVendidos };
