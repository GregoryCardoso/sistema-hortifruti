// RN62: o que o dono pagou a cada fornecedor e a única conta do que falta pagar. Nada que já existe muda.
// Tabela separada de `pagamentos`: lá é dinheiro que entra, aqui é dinheiro que sai. Só o admin lê.
const sql = String.raw`
create type metodo_ao_fornecedor as enum ('pix', 'dinheiro', 'cartao', 'cheque');
create table pagamentos_fornecedor (
  id uuid primary key, -- criado no aparelho
  fornecedor_id uuid not null references fornecedores(id),
  valor numeric(12,2) not null check (valor > 0),
  metodo metodo_ao_fornecedor not null, -- tipo próprio: cheque só aqui
  pago_em date not null,
  lancado_por uuid not null references perfis(id),
  lancado_em timestamptz not null default now(),
  estornado_por uuid references perfis(id),
  estornado_em timestamptz,
  motivo_estorno text,
  check (estornado_em is null or (estornado_por is not null and motivo_estorno is not null))
);
create index pagamentos_por_fornecedor on pagamentos_fornecedor (fornecedor_id, pago_em);
alter table pagamentos_fornecedor enable row level security;
create policy ler on pagamentos_fornecedor for select using ((select meu_papel()) = 'admin');
grant select on pagamentos_fornecedor to app_leitura;

-- Só o admin tem linhas, pelo RLS de fornecedores: sem security_invoker, a visão o ignoraria
create view fornecedores_resumo with (security_invoker = true) as
select f.id, c.comprado, p.pago, c.comprado - p.pago as falta_pagar, c.sem_preco
from fornecedores f
cross join lateral (
  select coalesce(sum(round(k.quantidade * v.preco_unitario, 2)), 0) as comprado,
         count(*) filter (where v.id is null) as sem_preco
  from coletas k
  left join coleta_precos v on v.coleta_id = k.id and v.trocado_em is null
  where k.fornecedor_id = f.id and k.anulado_em is null
) c
cross join lateral (
  select coalesce(sum(g.valor), 0) as pago
  from pagamentos_fornecedor g
  where g.fornecedor_id = f.id and g.estornado_em is null
) p;
grant select on fornecedores_resumo to app_leitura;
`;

module.exports = { version: 15, name: 'pagamento_ao_fornecedor', sql };
