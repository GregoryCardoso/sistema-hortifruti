// RN60: o cadastro do fornecedor é só do admin.
// O RLS limita linhas, não colunas: se o funcionário lesse a tabela, leria também telefone e documento.
// Por isso ele recebe só o nome, pela função.
const sql = String.raw`
create table fornecedores (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  telefone text,
  documento text, -- CPF ou CNPJ, opcional (RN49)
  ativo boolean not null default true,
  versao int not null default 1, -- edição com versão antiga é recusada
  criado_em timestamptz not null default now()
);
create unique index fornecedores_nome_unico on fornecedores (chave_do_nome(nome));
alter table fornecedores enable row level security;
create policy ler on fornecedores for select using ((select meu_papel()) = 'admin');
grant select on fornecedores to app_leitura;

-- o que o funcionário pode saber: só o nome
create function fornecedores_da_coleta() returns table (id uuid, nome text, ativo boolean)
language sql stable security definer set search_path = '' as
$$ select f.id, f.nome, f.ativo from public.fornecedores f
   where (select public.meu_papel()) in ('admin', 'funcionario') $$;
revoke execute on function fornecedores_da_coleta() from public;
grant execute on function fornecedores_da_coleta() to app_leitura;
`;

module.exports = { version: 11, name: 'fornecedores', sql };
