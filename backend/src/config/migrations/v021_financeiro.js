// RN36 a RN38: a compra da Coleta entra no resultado, e o pagamento ao fornecedor, no caixa. As duas contas saem do que já está gravado: nenhuma linha muda.
// O retorno ganha `compras`, por isso a função é recriada. O resto é igual ao da v003.
const sql = String.raw`
alter table lancamentos add column pago_por uuid references perfis(id); -- quem marcou como paga depois

drop function resumo_financeiro(date, date);
create function resumo_financeiro(inicio date, fim date)
returns table (
  vendido_notas numeric, vendido_pedra numeric, receitas_avulsas numeric, compras numeric, despesas numeric, resultado numeric,
  entrou numeric, saiu numeric, movimento_caixa numeric
)
language sql stable security invoker set search_path = public, pg_temp as $$
  with v as (
    select coalesce(sum(total), 0) as vendido
    from notas_resumo
    where status = 'entregue' and data_entrega between inicio and fim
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
revoke execute on function resumo_financeiro(date, date) from public;
grant execute on function resumo_financeiro(date, date) to app_leitura;
`;

module.exports = { version: 21, name: 'financeiro', sql };
