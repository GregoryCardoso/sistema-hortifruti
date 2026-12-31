// RN65: a pessoa do fornecedor. Esta migração só fecha: o papel novo não lê nenhuma tabela, menos o próprio perfil.
// `create or replace` mantém dono e permissões.
const sql = String.raw`
-- junto com a regra de cliente_id, cada pessoa é de um cliente, de um fornecedor ou da equipe, nunca de dois
alter table perfis add column fornecedor_id uuid references fornecedores(id),
  add constraint perfis_do_fornecedor check ((papel = 'fornecedor') = (fornecedor_id is not null));
alter table convites add column fornecedor_id uuid references fornecedores(id),
  add constraint convites_do_fornecedor check ((papel = 'fornecedor') = (fornecedor_id is not null));

-- desativar o fornecedor corta as leituras de todas as pessoas dele. O mesmo critério está em PODE_ENTRAR, no perfilModel
create or replace function meu_papel() returns papel
language sql stable security definer set search_path = '' as
$$ select p.papel from public.perfis p
   left join public.clientes c on c.id = p.cliente_id
   left join public.fornecedores f on f.id = p.fornecedor_id
   where p.id = public.usuario_atual() and p.ativo and coalesce(c.ativo, true) and coalesce(f.ativo, true) $$;

-- eram "qualquer um logado"
alter policy ler on unidades using ((select meu_papel()) in ('admin', 'funcionario', 'cliente'));
alter policy ler on produtos using ((select meu_papel()) in ('admin', 'funcionario', 'cliente'));
alter policy ler on produto_unidades using ((select meu_papel()) in ('admin', 'funcionario', 'cliente'));
alter policy ler on configuracoes using ((select meu_papel()) in ('admin', 'funcionario', 'cliente'));

-- era "não é cliente"
create or replace function e_da_equipe(perfil uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select p.papel in ('admin', 'funcionario') from public.perfis p where p.id = perfil $$;
`;

module.exports = { version: 23, name: 'acesso_do_fornecedor', sql };
