// O estoque (RN64). Tudo aqui é só do admin. Só a contagem é gravada: o resto é calculado, em numeric.
const { CHAVE_DO_NOME, ENCOMENDADO } = require('./coletaModel');
const { mapRow, paraData } = require('./modelHelpers');

// Toda fonte usa a mesma `chave`: o produto e unidade do catálogo ou, no escrito à mão, a unidade e o nome.
const CHAVE = `coalesce(produto_unidade_id::text, unidade_digitada_id::text || ' ' || ${CHAVE_DO_NOME})`;
// O item escrito à mão e depois ligado ao catálogo guarda as duas: vale a do catálogo, para somar na mesma linha.
const PRODUTO = `${CHAVE} as chave, produto_unidade_id, case when produto_unidade_id is null then unidade_digitada_id end as unidade_digitada_id, nome`;

// O que vale na nota: pedido enviado e item aceito, com a quantidade de agora.
const itensDa = (nota) => `pedidos p join pedido_itens i on i.pedido_id = p.id where p.nota_id = ${nota} and p.status = 'enviado' and i.situacao = 'ok' and i.qtd_entregue > 0`;

// `no_galpao`: a última contagem de cada produto e o que entrou e saiu depois dela. Sem contagem, vale o que veio depois da primeira de todas.
// A nota move o galpão pelo histórico: sai ao ir para a rota e volta se deixa a rota sem ser entregue. Entregar não muda nada.
// Os movimentos já saem somados por nome: escolher o mais recente ordena poucas linhas, e não o ano todo.
// O cancelamento de um pedido (`h.pedido_id`) e a marcação antiga da coleta (`pedido_item_id`) não contam.
const NO_GALPAO = `
  inicio as (
    select min(contado_em) as em from contagens
  ), ultimas as (
    select distinct on (chave) * from (select ${PRODUTO}, quantidade, contado_em, id from contagens) c order by chave, contado_em desc, id
  ), movimentos as (
    select * from (
      select ${PRODUTO}, lancado_em as em, quantidade from coletas where anulado_em is null and pedido_item_id is null
      union all
      select ${PRODUTO}, lancado_em, -quantidade from perdas where anulado_em is null
      union all
      select ${PRODUTO}, v.vendida_em, -i.quantidade from vendas_pedra v join venda_pedra_itens i on i.venda_id = v.id where v.anulada_em is null
      union all
      select x.chave, x.produto_unidade_id, x.unidade_digitada_id, x.nome, h.feito_em, case when h.status_depois = 'em_rota' then -x.quantidade else x.quantidade end
      from nota_historico h
      cross join lateral (select ${PRODUTO}, i.qtd_entregue as quantidade from ${itensDa('h.nota_id')}) x
      where h.pedido_id is null
        and ((h.status_depois = 'em_rota' and h.status_antes is distinct from 'em_rota') or (h.status_antes = 'em_rota' and h.status_depois not in ('em_rota', 'entregue')))
    ) m where em > (select em from inicio)
  ), no_galpao as (
    select chave, produto_unidade_id, unidade_digitada_id, nome, contado_em as em, quantidade, contado_em from ultimas
    union all
    select m.chave, m.produto_unidade_id, m.unidade_digitada_id, m.nome, max(m.em), sum(m.quantidade), null
    from movimentos m left join ultimas u on u.chave = m.chave
    where u.chave is null or m.em > u.contado_em
    group by m.chave, m.produto_unidade_id, m.unidade_digitada_id, m.nome
  )`;

const A_CHEGAR = `a_chegar as (
    select coalesce(produto_unidade_id::text, unidade_digitada_id::text || ' ' || chave) as chave, produto_unidade_id, unidade_digitada_id, nome, em, falta as quantidade
    from (${ENCOMENDADO}) e
  )`;

// O nome do catálogo é o atual; o do escrito à mão, o mais recente.
const MAIS_RECENTE = '(array_agg(nome order by em desc, nome))[1]';
const CADASTRO = `
  left join produto_unidades v on v.id = x.produto_unidade_id
  left join produtos d on d.id = v.produto_id
  join unidades u on u.id = coalesce(v.unidade_id, x.unidade_digitada_id)`;

// Em uma consulta só: tudo é do mesmo instante. `aguardando` é quantos itens ficaram de fora.
async function ver(db) {
  const { rows } = await db.query(
    `with ${NO_GALPAO}, ${A_CHEGAR}, pedidos_a_sair as (
       select x.* from notas n
       cross join lateral (select ${PRODUTO}, p.criado_em as em, i.qtd_entregue as quantidade from ${itensDa('n.id')}) x
       where n.status in ('aberta', 'confirmada')
     ), fontes as (
       select chave, produto_unidade_id, unidade_digitada_id, nome, em, quantidade as galpao, 0 as a_chegar, 0 as pedidos, contado_em from no_galpao
       union all
       select chave, produto_unidade_id, unidade_digitada_id, nome, em, 0, quantidade, 0, null from a_chegar
       union all
       select chave, produto_unidade_id, unidade_digitada_id, nome, em, 0, 0, quantidade, null from pedidos_a_sair
     ), somados as (
       select chave, produto_unidade_id, unidade_digitada_id, ${MAIS_RECENTE} as nome, sum(galpao) as galpao, sum(a_chegar) as a_chegar, sum(pedidos) as pedidos, max(contado_em) as contado_em
       from fontes group by chave, produto_unidade_id, unidade_digitada_id
     ), linhas as (
       select json_build_object(
         'tipo', case when x.produto_unidade_id is null then 'escrito' else 'produto' end, 'id', x.chave, 'nome', coalesce(d.nome, x.nome), 'unidade', u.nome, 'unidadeId', u.id, 'conteudo', v.conteudo,
         'galpao', x.galpao, 'aChegar', x.a_chegar, 'comAChegar', x.galpao + x.a_chegar, 'pedidos', x.pedidos, 'faltam', greatest(x.pedidos - x.galpao - x.a_chegar, 0), 'contadoEm', x.contado_em
       ) as linha
       from somados x ${CADASTRO}
       where x.contado_em is not null or x.galpao <> 0 or x.a_chegar <> 0 or x.pedidos <> 0
     )
     select (select em is not null from inicio) as ligado,
            (select count(*)::int from notas n join pedidos p on p.nota_id = n.id join pedido_itens i on i.pedido_id = p.id
             where n.status in ('aberta', 'confirmada') and p.status = 'enviado' and i.situacao = 'aguardando') as aguardando,
            (select coalesce(json_agg(linha), '[]') from linhas) as linhas`
  );
  const estoque = mapRow(rows[0]);
  return { ...estoque, linhas: estoque.linhas.map((linha) => ({ ...linha, contadoEm: paraData(linha.contadoEm) })) };
}

// O que falta no galpão para uma nota aberta, descontado o já emitido em outras que ainda não saíram. A chegar é só informação. Vazio se a nota não existe.
async function verFaltaNaNota(db, notaId) {
  const { rows } = await db.query(
    `with ${NO_GALPAO}, ${A_CHEGAR}, desta_nota as (
       select x.chave, x.produto_unidade_id, x.unidade_digitada_id, ${MAIS_RECENTE} as nome, sum(x.quantidade) as quantidade
       from notas n
       cross join lateral (select ${PRODUTO}, p.criado_em as em, i.qtd_entregue as quantidade from ${itensDa('n.id')}) x
       where n.id = $1 and n.status = 'aberta'
       group by x.chave, x.produto_unidade_id, x.unidade_digitada_id
     ), emitidos as (
       select x.chave, sum(x.quantidade) as quantidade
       from notas n
       cross join lateral (select ${PRODUTO}, i.qtd_entregue as quantidade from ${itensDa('n.id')}) x
       where n.status = 'confirmada' and n.id <> $1
       group by x.chave
     ), galpao as (
       select chave, sum(quantidade) as quantidade, max(contado_em) as contado_em from no_galpao group by chave
     ), chegando as (
       select chave, sum(quantidade) as quantidade from a_chegar group by chave
     ), contas as (
       select x.*, coalesce(g.quantidade, 0) as galpao, coalesce(e.quantidade, 0) as ja_emitido, coalesce(c.quantidade, 0) as a_chegar, g.contado_em is not null as contado,
              x.quantidade - greatest(coalesce(g.quantidade, 0) - coalesce(e.quantidade, 0), 0) as falta
       from desta_nota x
       left join galpao g on g.chave = x.chave
       left join emitidos e on e.chave = x.chave
       left join chegando c on c.chave = x.chave
     )
     select (select em is not null from inicio) as ligado,
            (select coalesce(json_agg(json_build_object(
               'chave', x.chave, 'nome', coalesce(d.nome, x.nome), 'unidade', u.nome, 'conteudo', v.conteudo,
               'nestaNota', x.quantidade, 'galpao', x.galpao, 'jaEmitido', x.ja_emitido, 'falta', x.falta, 'aChegar', x.a_chegar, 'contado', x.contado
             )), '[]') from contas x ${CADASTRO} where x.falta > 0) as faltas
     from notas where id = $1`,
    [notaId]
  );
  return mapRow(rows[0]);
}

async function buscarContagem(db, id) {
  const { rows } = await db.query('select id, nome, unidade, conteudo, quantidade, contado_em, contado_por as autor_id from contagens where id = $1', [id]);
  return mapRow(rows[0], { quantidade: ['quantidade'] });
}

// `false` se o `id` já existe: quem chegou junto grava uma vez só.
async function contar(db, { id, produtoUnidadeId = null, unidadeDigitadaId = null, nome, unidade, conteudo = null, quantidade, usuarioId, agora }) {
  const { rowCount } = await db.query(
    `insert into contagens (id, produto_unidade_id, unidade_digitada_id, nome, unidade, conteudo, quantidade, contado_por, contado_em)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (id) do nothing`,
    [id, produtoUnidadeId, unidadeDigitadaId, nome, unidade, conteudo, quantidade, usuarioId, agora]
  );
  return rowCount === 1;
}

module.exports = { buscarContagem, contar, ver, verFaltaNaNota };
