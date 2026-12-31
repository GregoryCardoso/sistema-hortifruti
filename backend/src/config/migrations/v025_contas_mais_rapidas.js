// As mesmas contas da v015 e da v021, somadas de uma vez em vez de uma por linha: com 30 mil notas, metade do tempo. Nenhum valor muda.
const sql = String.raw`
create or replace view fornecedores_resumo with (security_invoker = true) as
select f.id, coalesce(c.comprado, 0) as comprado, coalesce(p.pago, 0) as pago,
       coalesce(c.comprado, 0) - coalesce(p.pago, 0) as falta_pagar, coalesce(c.sem_preco, 0) as sem_preco
from fornecedores f
left join (
  select k.fornecedor_id, sum(round(k.quantidade * v.preco_unitario, 2)) as comprado, count(*) filter (where v.id is null) as sem_preco
  from coletas k
  left join coleta_precos v on v.coleta_id = k.id and v.trocado_em is null
  where k.anulado_em is null
  group by k.fornecedor_id
) c on c.fornecedor_id = f.id
left join (
  select g.fornecedor_id, sum(g.valor) as pago
  from pagamentos_fornecedor g
  where g.estornado_em is null
  group by g.fornecedor_id
) p on p.fornecedor_id = f.id;

create or replace function resumo_financeiro(inicio date, fim date)
returns table (
  vendido_notas numeric, vendido_pedra numeric, receitas_avulsas numeric, compras numeric, despesas numeric, resultado numeric,
  entrou numeric, saiu numeric, movimento_caixa numeric
)
language sql stable security invoker set search_path = public, pg_temp as $$
  with v as (
    -- a mesma soma do total de notas_resumo, sem refazer a conta nota por nota
    select coalesce(sum(round(i.qtd_entregue * i.preco_unitario, 2)), 0) as vendido
    from notas n
    join pedidos o on o.nota_id = n.id and o.status = 'enviado'
    join pedido_itens i on i.pedido_id = o.id
    where n.status = 'entregue' and n.data_entrega between inicio and fim
  ), vp as (
    select coalesce(sum(valor_total), 0) as pedra
    from vendas_pedra
    where anulada_em is null and data between inicio and fim
  ), l as (
    select
      coalesce(sum(valor) filter (where tipo = 'receita_avulsa' and data between inicio and fim), 0) as avulsas,
      coalesce(sum(valor) filter (where tipo = 'despesa' and data between inicio and fim), 0) as despesas,
      coalesce(sum(valor) filter (where tipo = 'receita_avulsa' and pago_em between inicio and fim), 0) as avulsas_caixa,
      coalesce(sum(valor) filter (where tipo in ('despesa', 'retirada') and pago_em between inicio and fim), 0) as saidas
    from lancamentos
    where anulado_em is null
  ), p as (
    select
      coalesce(sum(valor) filter (
        where (recebido_em at time zone 'America/Sao_Paulo')::date between inicio and fim), 0) as recebido,
      coalesce(sum(valor) filter (
        where (estornado_em at time zone 'America/Sao_Paulo')::date between inicio and fim), 0) as estornado
    from pagamentos
  ), c as (
    -- a mesma conta de fornecedores_resumo, no dia da coleta
    select coalesce(sum(round(k.quantidade * x.preco_unitario, 2)), 0) as compras
    from coletas k
    join coleta_precos x on x.coleta_id = k.id and x.trocado_em is null
    where k.fornecedor_id is not null and k.anulado_em is null
      and k.lancado_em >= inicio::timestamp at time zone 'America/Sao_Paulo'
      and k.lancado_em < (fim + 1)::timestamp at time zone 'America/Sao_Paulo'
  ), f as (
    -- o estornado continua na saída do mês dele e volta na data do estorno (RN38)
    select
      coalesce(sum(valor) filter (where pago_em between inicio and fim), 0) as pago,
      coalesce(sum(valor) filter (
        where (estornado_em at time zone 'America/Sao_Paulo')::date between inicio and fim), 0) as devolvido
    from pagamentos_fornecedor
  )
  select v.vendido, vp.pedra, l.avulsas, c.compras, l.despesas,
         v.vendido + vp.pedra + l.avulsas - c.compras - l.despesas,
         p.recebido + vp.pedra + l.avulsas_caixa + f.devolvido,
         l.saidas + p.estornado + f.pago,
         p.recebido + vp.pedra + l.avulsas_caixa + f.devolvido - l.saidas - p.estornado - f.pago
  from v, vp, l, p, c, f
  where meu_papel() = 'admin'
$$;
`;

module.exports = { version: 25, name: 'contas_mais_rapidas', sql };
