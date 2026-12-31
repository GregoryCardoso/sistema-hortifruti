// RN26 a RN28: o que foi aplicado junto com o pagamento e o que veio do crédito, a conta da sobra e o que a equipe tem para receber.
const sql = String.raw`
-- vazio: aplicada junto com o pagamento. Preenchido: veio do crédito, e é o id daquele uso, criado no aparelho
alter table pagamento_notas add column uso_id uuid;
-- o mesmo pagamento pode voltar à nota que aumentou depois de paga (RN10), agora pelo crédito
drop index aplicacao_ativa;
create unique index aplicacao_ativa on pagamento_notas (pagamento_id, nota_id, uso_id) nulls not distinct where desfeita_em is null;
create index aplicacoes_por_pagamento on pagamento_notas (pagamento_id);
create index aplicacoes_por_uso on pagamento_notas (uso_id) where uso_id is not null;
create index pagamentos_por_cliente on pagamentos (cliente_id, recebido_em);

-- RN28: a única conta da sobra. Quem lê o pagamento lê todas as aplicações dele, e a sobra sai certa para todos
create view pagamentos_resumo with (security_invoker = true) as
select p.*, a.aplicado, case when p.estornado_em is null then p.valor - a.aplicado else 0 end as sobra
from pagamentos p
cross join lateral (
  select coalesce(sum(x.valor_aplicado), 0) as aplicado
  from pagamento_notas x where x.pagamento_id = p.id and x.desfeita_em is null
) a;
grant select on pagamentos_resumo to app_leitura;

-- seção 2: o que a equipe pode saber para receber, também de nota antiga. Sem data, endereço, telefone nem crédito
create function saldos_a_receber() returns table (cliente_id uuid, cliente text, nota_id uuid, numero bigint, saldo numeric, ordem bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  select r.cliente_id, c.nome, r.id, r.numero, r.saldo, row_number() over (partition by r.cliente_id order by r.data_entrega, r.numero)
  from notas_resumo r join clientes c on c.id = r.cliente_id
  where (select meu_papel()) in ('admin', 'funcionario') and r.status = 'entregue' and r.saldo > 0
$$;
revoke execute on function saldos_a_receber() from public;
grant execute on function saldos_a_receber() to app_leitura;
`;

module.exports = { version: 18, name: 'credito', sql };
