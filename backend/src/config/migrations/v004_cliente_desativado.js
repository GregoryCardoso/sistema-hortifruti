// RN52: desativar o cliente corta o acesso de todas as pessoas dele, também nas leituras.
// O mesmo critério está em PODE_ENTRAR, no perfilModel. `create or replace` mantém dono e permissões.
const sql = `
create or replace function meu_papel() returns papel
language sql stable security definer set search_path = '' as
$$ select p.papel from public.perfis p left join public.clientes c on c.id = p.cliente_id
   where p.id = public.usuario_atual() and p.ativo and coalesce(c.ativo, true) $$;

create or replace function meu_cliente() returns uuid
language sql stable security definer set search_path = '' as
$$ select p.cliente_id from public.perfis p join public.clientes c on c.id = p.cliente_id
   where p.id = public.usuario_atual() and p.ativo and c.ativo $$;

-- a política da v003 olhava só perfis.ativo
alter policy ler on perfis
  using ((id = (select usuario_atual()) and (select meu_papel()) is not null) or (select meu_papel()) = 'admin');
`;

module.exports = { version: 4, name: 'cliente_desativado', sql };
