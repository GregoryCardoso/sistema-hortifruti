// RN63: a mercadoria que estragou, caiu ou sumiu. Nada que já existe muda. Só o admin lê.
const sql = String.raw`
create table perdas (
  id uuid primary key, -- criado no aparelho
  produto_unidade_id uuid references produto_unidades(id),
  unidade_digitada_id uuid references unidades(id), -- produto escrito à mão
  nome text not null, -- nome, unidade e conteúdo da época
  unidade text not null,
  conteudo text,
  quantidade numeric(10,3) not null check (quantidade > 0),
  motivo text, -- opcional
  lancado_por uuid not null references perfis(id),
  lancado_em timestamptz not null default now(),
  anulado_por uuid references perfis(id),
  anulado_em timestamptz,
  motivo_anulacao text,
  check (num_nonnulls(produto_unidade_id, unidade_digitada_id) = 1),
  check (anulado_em is null or (anulado_por is not null and motivo_anulacao is not null))
);
create index perdas_por_hora on perdas (lancado_em);
alter table perdas enable row level security;
create policy ler on perdas for select using ((select meu_papel()) = 'admin');
grant select on perdas to app_leitura;
`;

module.exports = { version: 16, name: 'perdas', sql };
