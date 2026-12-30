// RN61: quanto o dono pagou por unidade em cada lançamento da coleta. `coletas` não muda.
// Tabela separada, só do admin: o RLS limita linhas, não colunas, e o funcionário lê `coletas`. O anterior fica guardado.
const sql = String.raw`
-- uma linha por preço posto. Vale a que não foi trocada
create table coleta_precos (
  id uuid primary key default gen_random_uuid(),
  coleta_id uuid not null references coletas(id),
  preco_unitario numeric(12,2) not null check (preco_unitario >= 0),
  da_encomenda boolean not null default false, -- herdado (RN67)
  definido_por uuid not null references perfis(id),
  definido_em timestamptz not null default now(),
  trocado_em timestamptz
);
create unique index preco_da_coleta on coleta_precos (coleta_id) where trocado_em is null;
create index precos_por_coleta on coleta_precos (coleta_id, definido_em);
alter table coleta_precos enable row level security;
create policy ler on coleta_precos for select using ((select meu_papel()) = 'admin');
grant select on coleta_precos to app_leitura;
`;

module.exports = { version: 14, name: 'preco_de_compra', sql };
