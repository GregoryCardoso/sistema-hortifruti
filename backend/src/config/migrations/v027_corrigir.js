// RN68: o lançamento certo aponta para o errado que ele corrige. O índice único impede corrigir o mesmo duas vezes. O RLS e quem lê não mudam.
const sql = String.raw`
alter table coletas add column corrige_id uuid references coletas(id) check (corrige_id <> id);
alter table vendas_pedra add column corrige_id uuid references vendas_pedra(id) check (corrige_id <> id);
alter table perdas add column corrige_id uuid references perdas(id) check (corrige_id <> id);
create unique index correcao_da_coleta on coletas (corrige_id) where corrige_id is not null;
create unique index correcao_da_venda_pedra on vendas_pedra (corrige_id) where corrige_id is not null;
create unique index correcao_da_perda on perdas (corrige_id) where corrige_id is not null;
`;

module.exports = { version: 27, name: 'corrigir', sql };
