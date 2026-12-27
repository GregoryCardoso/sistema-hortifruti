// RN49: não há dois clientes com o mesmo nome nem dois endereços iguais no mesmo cliente (RN01: seriam duas notas).
// `versao` barra a edição feita sobre dados antigos. Falha sem mudar nada se o banco já tiver nomes repetidos.
const sql = String.raw`
-- corta as pontas só depois de trocar tabulação e quebra de linha por espaço
create or replace function chave_do_nome(nome text) returns text
language sql immutable strict set search_path = '' as
$$ select trim(lower(regexp_replace(regexp_replace(normalize(nome, NFD), '[\u0300-\u036f]', '', 'g'), '\s+', ' ', 'g'))) $$;
-- os índices guardam o resultado da função antiga
reindex index unidades_nome_unico;
reindex index produtos_nome_unico;

alter table clientes add column versao int not null default 1;
alter table enderecos add column versao int not null default 1;
alter table perfis add column versao int not null default 1;

create unique index clientes_nome_unico on clientes (chave_do_nome(nome));
create unique index enderecos_descricao_unica on enderecos (cliente_id, chave_do_nome(descricao));
`;

module.exports = { version: 6, name: 'clientes_e_pessoas', sql };
