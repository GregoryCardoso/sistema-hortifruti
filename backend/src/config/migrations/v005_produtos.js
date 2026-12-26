// RN17: não há dois produtos nem duas unidades com o mesmo nome. `versao` barra a edição feita sobre dados antigos.
// Falha sem mudar nada se o banco já tiver nomes repetidos. `String.raw` mantém as barras das expressões.
const sql = String.raw`
-- nome sem maiúscula, acento e espaço a mais, para barrar repetidos
create function chave_do_nome(nome text) returns text
language sql immutable strict set search_path = '' as
$$ select lower(regexp_replace(regexp_replace(normalize(trim(nome), NFD), '[\u0300-\u036f]', '', 'g'), '\s+', ' ', 'g')) $$;
-- só as escritas usam: app_leitura também fica sem
revoke execute on function chave_do_nome(text) from public;

create unique index unidades_nome_unico on unidades (chave_do_nome(nome));
create unique index produtos_nome_unico on produtos (chave_do_nome(nome));

alter table produtos add column versao int not null default 1;
`;

module.exports = { version: 5, name: 'produtos', sql };
