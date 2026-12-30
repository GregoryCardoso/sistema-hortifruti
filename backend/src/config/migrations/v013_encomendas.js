// RN67: o que o dono combinou de receber de cada fornecedor, e qual lançamento da coleta abateu o quê. `coletas` não muda.
// As três tabelas são só do admin. O preço fica à parte, com o anterior guardado, e quem coleta recebe só a lista da função.
const sql = String.raw`
create table encomendas (
  id uuid primary key, -- criado no aparelho
  fornecedor_id uuid not null references fornecedores(id),
  produto_unidade_id uuid references produto_unidades(id),
  unidade_digitada_id uuid references unidades(id), -- produto escrito à mão
  nome text not null, -- nome, unidade e conteúdo da época
  unidade text not null,
  conteudo text,
  quantidade numeric(10,3) not null check (quantidade > 0),
  encomendado_por uuid not null references perfis(id),
  encomendado_em timestamptz not null default now(),
  cancelado_por uuid references perfis(id),
  cancelado_em timestamptz,
  motivo_cancelamento text,
  check (num_nonnulls(produto_unidade_id, unidade_digitada_id) = 1),
  check (cancelado_em is null or (cancelado_por is not null and motivo_cancelamento is not null))
);
create index encomendas_por_fornecedor on encomendas (fornecedor_id, encomendado_em);

-- qual lançamento abateu qual encomenda, e quanto. Nunca diminui nem sai: o lançamento anulado só deixa de contar.
-- só cresce quando a sobra de um lançamento passa para a encomenda, porque outro foi anulado
create table encomenda_coletas (
  id uuid primary key default gen_random_uuid(),
  encomenda_id uuid not null references encomendas(id),
  coleta_id uuid not null references coletas(id),
  quantidade numeric(10,3) not null check (quantidade > 0),
  unique (coleta_id, encomenda_id)
);
create index coletas_por_encomenda on encomenda_coletas (encomenda_id);

-- uma linha por preço combinado. Vale a que não foi trocada
create table encomenda_precos (
  id uuid primary key default gen_random_uuid(),
  encomenda_id uuid not null references encomendas(id),
  preco_unitario numeric(12,2) not null check (preco_unitario >= 0),
  definido_por uuid not null references perfis(id),
  definido_em timestamptz not null default now(),
  trocado_em timestamptz
);
create unique index preco_da_encomenda on encomenda_precos (encomenda_id) where trocado_em is null;
create index precos_por_encomenda on encomenda_precos (encomenda_id, definido_em);

alter table encomendas enable row level security;
alter table encomenda_coletas enable row level security;
alter table encomenda_precos enable row level security;
create policy ler on encomendas for select using ((select meu_papel()) = 'admin');
create policy ler on encomenda_coletas for select using ((select meu_papel()) = 'admin');
create policy ler on encomenda_precos for select using ((select meu_papel()) = 'admin');
grant select on encomendas, encomenda_coletas, encomenda_precos to app_leitura;

-- o que quem coleta pode saber: de quem, o quê e quanto falta. Sem preço, autor, data ou id da encomenda
create function encomendas_a_buscar() returns table (
  fornecedor text, produto_unidade_id uuid, unidade_digitada_id uuid, nome text, unidade text, conteudo text, falta numeric
)
language sql stable security definer set search_path = '' as $$
  select f.nome, e.produto_unidade_id, e.unidade_digitada_id,
         (array_agg(e.nome order by e.encomendado_em desc, e.id))[1],
         (array_agg(e.unidade order by e.encomendado_em desc, e.id))[1],
         (array_agg(e.conteudo order by e.encomendado_em desc, e.id))[1],
         sum(e.quantidade - a.abatido)
  from public.encomendas e
  join public.fornecedores f on f.id = e.fornecedor_id
  cross join lateral (
    select coalesce(sum(x.quantidade), 0) as abatido
    from public.encomenda_coletas x join public.coletas k on k.id = x.coleta_id
    where x.encomenda_id = e.id and k.anulado_em is null
  ) a
  where (select public.meu_papel()) in ('admin', 'funcionario')
    and e.cancelado_em is null and e.quantidade > a.abatido
  group by f.id, f.nome, e.produto_unidade_id, e.unidade_digitada_id,
           case when e.produto_unidade_id is null then public.chave_do_nome(e.nome) end
$$;
revoke execute on function encomendas_a_buscar() from public;
grant execute on function encomendas_a_buscar() to app_leitura;
`;

module.exports = { version: 13, name: 'encomendas', sql };
