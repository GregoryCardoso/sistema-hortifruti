// RN65: o que a pessoa do fornecedor pode saber. Nenhuma política muda: ela continua sem ler as tabelas, porque o RLS não esconde coluna.
// Só estas colunas saem: nunca autor, motivo, encomenda, pedido, documento ou preço anterior. Nenhuma função recebe o fornecedor: não há id para trocar.
const sql = String.raw`
create function meu_fornecedor() returns uuid
language sql stable security definer set search_path = '' as
$$ select p.fornecedor_id from public.perfis p join public.fornecedores f on f.id = p.fornecedor_id
   where p.id = public.usuario_atual() and p.ativo and f.ativo $$;

-- a mesma conta que o dono vê, na mesma visão: não há segunda soma para divergir
create function minha_conta() returns table (nome text, comprado numeric, pago numeric, falta_pagar numeric, sem_preco bigint)
language sql stable security definer set search_path = '' as $$
  select f.nome, r.comprado, r.pago, r.falta_pagar, r.sem_preco
  from public.fornecedores_resumo r join public.fornecedores f on f.id = r.id
  where r.id = (select public.meu_fornecedor())
$$;

create function minhas_entregas() returns table (
  id uuid, lancado_em timestamptz, nome text, unidade text, conteudo text, quantidade numeric, preco numeric, total numeric, anulada boolean
)
language sql stable security definer set search_path = '' as $$
  select k.id, k.lancado_em, k.nome, k.unidade, k.conteudo, k.quantidade,
         case when k.anulado_em is null then v.preco_unitario end,
         case when k.anulado_em is null then round(k.quantidade * v.preco_unitario, 2) end,
         k.anulado_em is not null
  from public.coletas k
  left join public.coleta_precos v on v.coleta_id = k.id and v.trocado_em is null
  where k.fornecedor_id = (select public.meu_fornecedor())
$$;

create function meus_recebimentos() returns table (id uuid, pago_em date, valor numeric, metodo public.metodo_ao_fornecedor, estornado boolean)
language sql stable security definer set search_path = '' as $$
  select g.id, g.pago_em, g.valor, g.metodo, g.estornado_em is not null
  from public.pagamentos_fornecedor g
  where g.fornecedor_id = (select public.meu_fornecedor())
$$;

revoke execute on function meu_fornecedor(), minha_conta(), minhas_entregas(), meus_recebimentos() from public;
grant execute on function meu_fornecedor(), minha_conta(), minhas_entregas(), meus_recebimentos() to app_leitura;
`;

module.exports = { version: 24, name: 'minhas_entregas', sql };
