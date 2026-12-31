// RN64: o que o dono contou no galpão. O estoque é calculado a partir da última contagem, e nunca gravado. Nada que já existe muda. Só o admin lê.
const sql = String.raw`
create table contagens (
  id uuid primary key, -- criado no aparelho
  produto_unidade_id uuid references produto_unidades(id),
  unidade_digitada_id uuid references unidades(id), -- produto escrito à mão
  nome text not null, -- nome, unidade e conteúdo da época
  unidade text not null,
  conteudo text,
  quantidade numeric(10,3) not null check (quantidade >= 0),
  contado_por uuid not null references perfis(id),
  contado_em timestamptz not null default now(),
  check (num_nonnulls(produto_unidade_id, unidade_digitada_id) = 1)
);
alter table contagens enable row level security;
create policy ler on contagens for select using ((select meu_papel()) = 'admin');
grant select on contagens to app_leitura;
`;

module.exports = { version: 20, name: 'contagens', sql };
