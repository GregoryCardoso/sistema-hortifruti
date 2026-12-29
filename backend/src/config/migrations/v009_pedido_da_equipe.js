// O cliente não lê o perfil de mais ninguém. Para ele saber que o pedido foi feito pela equipe, sem o nome de quem fez,
// a função responde só sim ou não.
const sql = String.raw`
create function e_da_equipe(perfil uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select p.papel <> 'cliente' from public.perfis p where p.id = perfil $$;
revoke execute on function e_da_equipe(uuid) from public;
grant execute on function e_da_equipe(uuid) to app_leitura;
`;

module.exports = { version: 9, name: 'pedido_da_equipe', sql };
