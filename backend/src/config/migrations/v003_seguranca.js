// Seção 8 do PROJETO.md. Tabela nova precisa de RLS, política e grant; função nova, de revoke de public.
const sql = `
grant usage on schema public to app_leitura;

create function usuario_atual() returns uuid
language sql stable set search_path = '' as
$$ select nullif(current_setting('app.usuario_id', true), '')::uuid $$;

create function meu_papel() returns papel
language sql stable security definer set search_path = '' as
$$ select papel from public.perfis where id = public.usuario_atual() and ativo $$;

create function meu_cliente() returns uuid
language sql stable security definer set search_path = '' as
$$ select cliente_id from public.perfis where id = public.usuario_atual() and ativo $$;

alter table clientes enable row level security;
alter table perfis enable row level security;
alter table credenciais enable row level security;
alter table sessoes enable row level security;
alter table convites enable row level security;
alter table enderecos enable row level security;
alter table unidades enable row level security;
alter table produtos enable row level security;
alter table produto_unidades enable row level security;
alter table precos enable row level security;
alter table notas enable row level security;
alter table pedidos enable row level security;
alter table pedido_itens enable row level security;
alter table pedido_versoes enable row level security;
alter table nota_edicoes enable row level security;
alter table nota_historico enable row level security;
alter table nota_fotos enable row level security;
alter table pagamentos enable row level security;
alter table pagamento_notas enable row level security;
alter table coletas enable row level security;
alter table configuracoes enable row level security;

create policy ler on clientes for select
  using (id = (select meu_cliente()) or (select meu_papel()) in ('admin', 'funcionario'));
create policy ler on perfis for select
  using ((id = (select usuario_atual()) and ativo) or (select meu_papel()) = 'admin');
create policy ler on enderecos for select
  using (cliente_id = (select meu_cliente()) or (select meu_papel()) in ('admin', 'funcionario'));
create policy ler on unidades for select using ((select meu_papel()) is not null);
create policy ler on produtos for select using ((select meu_papel()) is not null);
create policy ler on produto_unidades for select using ((select meu_papel()) is not null);
create policy ler on configuracoes for select using ((select meu_papel()) is not null);
create policy ler on precos for select
  using (
    (select meu_papel()) in ('admin', 'funcionario')
    or ((select meu_papel()) = 'cliente' and (cliente_id is null or cliente_id = (select meu_cliente())))
  );
create policy ler on coletas for select
  using ((select meu_papel()) in ('admin', 'funcionario'));

create policy ler on notas for select using (
  cliente_id = (select meu_cliente())
  or (select meu_papel()) = 'admin'
  or (
    (select meu_papel()) = 'funcionario'
    and (
      data_entrega between (now() at time zone 'America/Sao_Paulo')::date
                       and (now() at time zone 'America/Sao_Paulo')::date + 1
      or (
        data_entrega < (now() at time zone 'America/Sao_Paulo')::date
        and status in ('confirmada', 'em_rota')
      )
    )
  )
);
-- as tabelas abaixo herdam a regra de quem pode ver a nota
create policy ler on pedidos for select
  using (nota_id in (select n.id from notas n));
create policy ler on pedido_itens for select
  using (pedido_id in (select p.id from pedidos p));
create policy ler on pedido_versoes for select
  using (pedido_id in (select p.id from pedidos p));
create policy ler on nota_edicoes for select
  using (nota_id in (select n.id from notas n));
create policy ler on nota_historico for select
  using (nota_id in (select n.id from notas n));
create policy ler on nota_fotos for select
  using (nota_id in (select n.id from notas n));
create policy ler on pagamentos for select using (
  cliente_id = (select meu_cliente())
  or (select meu_papel()) = 'admin'
  or ((select meu_papel()) = 'funcionario' and recebido_por = (select usuario_atual()))
);
-- quem vê a nota vê o que foi aplicado nela, para o saldo sair certo
create policy ler on pagamento_notas for select
  using (
    nota_id in (select n.id from notas n)
    or pagamento_id in (select p.id from pagamentos p)
  );

alter table categorias_financeiras enable row level security;
alter table lancamentos enable row level security;
create policy ler on categorias_financeiras for select using ((select meu_papel()) = 'admin');
create policy ler on lancamentos for select using ((select meu_papel()) = 'admin');

alter table vendas_pedra enable row level security;
alter table venda_pedra_itens enable row level security;
create policy ler on vendas_pedra for select using (
  (select meu_papel()) = 'admin'
  or (
    (select meu_papel()) = 'funcionario'
    and vendido_por = (select usuario_atual())
    and data = (now() at time zone 'America/Sao_Paulo')::date
  )
);
create policy ler on venda_pedra_itens for select
  using (venda_id in (select v.id from vendas_pedra v));

-- devolve zero linhas para quem não é admin
create function resumo_financeiro(inicio date, fim date)
returns table (
  vendido_notas numeric, vendido_pedra numeric, receitas_avulsas numeric, despesas numeric, resultado numeric,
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
  )
  select v.vendido, vp.pedra, l.avulsas, l.despesas,
         v.vendido + vp.pedra + l.avulsas - l.despesas,
         p.recebido + vp.pedra + l.avulsas_caixa, l.saidas + p.estornado,
         p.recebido + vp.pedra + l.avulsas_caixa - l.saidas - p.estornado
  from v, vp, l, p
  where meu_papel() = 'admin'
$$;

grant select on all tables in schema public to app_leitura;
revoke select on credenciais, sessoes, convites, migracoes from app_leitura;

revoke execute on function usuario_atual(), meu_papel(), meu_cliente(), resumo_financeiro(date, date) from public;
grant execute on function usuario_atual(), meu_papel(), meu_cliente(), resumo_financeiro(date, date) to app_leitura;
`;

module.exports = { version: 3, name: 'seguranca', sql };
