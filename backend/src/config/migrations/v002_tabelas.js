// Seção 7 do PROJETO.md. Coluna nova em `notas` exige recriar `notas_resumo`: `n.*` congela as colunas.
const sql = `
create type papel as enum ('cliente', 'funcionario', 'admin');
create type status_nota as enum ('aberta', 'confirmada', 'em_rota', 'entregue', 'cancelada');
create type status_pedido as enum ('enviado', 'cancelado');
create type situacao_item as enum ('ok', 'aguardando', 'recusado');
create type metodo_pagamento as enum ('pix', 'dinheiro', 'cartao');

create table clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  documento text,
  telefone text not null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table perfis (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  telefone text not null unique,
  papel papel not null,
  cliente_id uuid references clientes(id),
  ativo boolean not null default true,
  check ((papel = 'cliente') = (cliente_id is not null))
);

-- separadas de perfis para nunca aparecerem em consultas comuns
create table credenciais (
  perfil_id uuid primary key references perfis(id),
  senha_hash text not null,
  atualizada_em timestamptz not null default now()
);

create table sessoes (
  id uuid primary key default gen_random_uuid(),
  perfil_id uuid not null references perfis(id),
  token_hash text not null unique,
  criada_em timestamptz not null default now(),
  expira_em timestamptz not null,
  revogada_em timestamptz
);

create table convites (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  nome text not null,
  telefone text not null,
  papel papel not null,
  cliente_id uuid references clientes(id),
  criado_por uuid not null references perfis(id),
  expira_em timestamptz not null,
  usado_em timestamptz
);

create table enderecos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id),
  descricao text not null,
  referencia text,
  ativo boolean not null default true,
  unique (id, cliente_id)
);

create table unidades (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  ativo boolean not null default true
);

create table produtos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  categoria text,
  foto_path text,
  disponivel boolean not null default true,
  ativo boolean not null default true
);

create table produto_unidades (
  id uuid primary key default gen_random_uuid(),
  produto_id uuid not null references produtos(id),
  unidade_id uuid not null references unidades(id),
  conteudo text,
  principal boolean not null default false,
  ativo boolean not null default true,
  unique (produto_id, unidade_id)
);
create unique index uma_unidade_principal on produto_unidades (produto_id) where principal;

create table precos (
  id uuid primary key default gen_random_uuid(),
  produto_unidade_id uuid not null references produto_unidades(id),
  cliente_id uuid references clientes(id),
  valor numeric(12,2) not null check (valor >= 0),
  valido_desde timestamptz not null default now(),
  definido_por uuid not null references perfis(id)
);
create index precos_vigentes on precos (produto_unidade_id, cliente_id, valido_desde desc);

create table notas (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  cliente_id uuid not null references clientes(id),
  endereco_id uuid not null,
  data_entrega date not null,
  status status_nota not null default 'aberta',
  observacao text,
  confirmada_por uuid references perfis(id),
  confirmada_em timestamptz,
  entregue_por uuid references perfis(id),
  entregue_em timestamptz,
  motivo_cancelamento text,
  criada_em timestamptz not null default now(),
  foreign key (endereco_id, cliente_id) references enderecos(id, cliente_id),
  check (status <> 'entregue' or (entregue_por is not null and entregue_em is not null)),
  check (status <> 'cancelada' or motivo_cancelamento is not null)
);
-- garante uma única nota ativa por cliente, endereço e dia
create unique index nota_unica_do_dia
  on notas (cliente_id, endereco_id, data_entrega)
  where status in ('aberta', 'confirmada');
create index notas_por_data on notas (data_entrega, status);

create table pedidos (
  id uuid primary key default gen_random_uuid(),
  nota_id uuid not null references notas(id),
  status status_pedido not null default 'enviado',
  observacao text,
  criado_por uuid not null references perfis(id),
  criado_em timestamptz not null default now()
);
create index pedidos_por_nota on pedidos (nota_id);

create table pedido_itens (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references pedidos(id),
  produto_unidade_id uuid references produto_unidades(id),
  nome_digitado text,
  unidade_digitada_id uuid references unidades(id),
  observacao text,
  situacao situacao_item not null default 'ok',
  qtd_pedida numeric(10,3) not null check (qtd_pedida > 0),
  qtd_entregue numeric(10,3) not null check (qtd_entregue >= 0),
  preco_unitario numeric(12,2) check (preco_unitario >= 0),
  check (
    produto_unidade_id is not null
    or (nome_digitado is not null and unidade_digitada_id is not null)
  ),
  check (situacao <> 'recusado' or qtd_entregue = 0)
);
create index itens_por_pedido on pedido_itens (pedido_id);

-- como o pedido estava antes de cada alteração do cliente ou do admin
create table pedido_versoes (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references pedidos(id),
  conteudo jsonb not null, -- observação e itens, com nome, unidade, quantidade e preço
  alterado_por uuid not null references perfis(id),
  alterado_em timestamptz not null default now()
);
create index versoes_por_pedido on pedido_versoes (pedido_id, alterado_em);

create table nota_edicoes (
  id uuid primary key default gen_random_uuid(),
  nota_id uuid not null references notas(id),
  pedido_item_id uuid not null references pedido_itens(id),
  qtd_antes numeric(10,3) not null,
  qtd_depois numeric(10,3) not null,
  preco_antes numeric(12,2),
  preco_depois numeric(12,2),
  motivo text not null check (length(trim(motivo)) > 0),
  editado_por uuid not null references perfis(id),
  editado_em timestamptz not null default now()
);

create table nota_historico (
  id uuid primary key default gen_random_uuid(),
  nota_id uuid not null references notas(id),
  pedido_id uuid references pedidos(id), -- preenchido só no cancelamento de pedido
  status_antes status_nota, -- vazio na criação da nota
  status_depois status_nota not null,
  motivo text,
  automatico boolean not null default false,
  feito_por uuid not null references perfis(id),
  feito_em timestamptz not null default now()
);
create index historico_por_nota on nota_historico (nota_id, feito_em);

create table nota_fotos (
  id uuid primary key,
  nota_id uuid not null references notas(id),
  foto_path text not null,
  enviada_por uuid not null references perfis(id),
  tirada_em timestamptz not null,
  recebida_em timestamptz not null default now()
);

create table pagamentos (
  id uuid primary key,
  cliente_id uuid not null references clientes(id),
  valor numeric(12,2) not null check (valor > 0),
  metodo metodo_pagamento not null,
  recebido_por uuid not null references perfis(id),
  recebido_em timestamptz not null default now(),
  estornado_por uuid references perfis(id),
  estornado_em timestamptz,
  motivo_estorno text,
  check (estornado_em is null or (estornado_por is not null and motivo_estorno is not null))
);

-- aplicação nunca é apagada nem tem o valor alterado: desfaz-se e cria-se outra
create table pagamento_notas (
  id uuid primary key default gen_random_uuid(),
  pagamento_id uuid not null references pagamentos(id),
  nota_id uuid not null references notas(id),
  valor_aplicado numeric(12,2) not null check (valor_aplicado > 0),
  aplicado_por uuid not null references perfis(id),
  aplicado_em timestamptz not null default now(),
  desfeita_por uuid references perfis(id),
  desfeita_em timestamptz,
  motivo_desfeita text,
  check (desfeita_em is null or (desfeita_por is not null and motivo_desfeita is not null))
);
create unique index aplicacao_ativa on pagamento_notas (pagamento_id, nota_id) where desfeita_em is null;
create index aplicacoes_por_nota on pagamento_notas (nota_id) where desfeita_em is null;

create type tipo_lancamento as enum ('despesa', 'receita_avulsa', 'retirada');

create table categorias_financeiras (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo tipo_lancamento not null,
  ativo boolean not null default true,
  unique (nome, tipo),
  unique (id, tipo)
);

create table lancamentos (
  id uuid primary key,
  tipo tipo_lancamento not null,
  categoria_id uuid not null,
  descricao text,
  valor numeric(12,2) not null check (valor > 0),
  data date not null,
  pago_em date,
  metodo metodo_pagamento,
  socio_id uuid references perfis(id),
  comprovante_path text,
  criado_por uuid not null references perfis(id),
  criado_em timestamptz not null default now(),
  anulado_por uuid references perfis(id),
  anulado_em timestamptz,
  motivo_anulacao text,
  foreign key (categoria_id, tipo) references categorias_financeiras(id, tipo),
  check (tipo = 'despesa' or pago_em is not null),
  check ((tipo = 'retirada') = (socio_id is not null)),
  check (anulado_em is null or (anulado_por is not null and motivo_anulacao is not null))
);
create index lancamentos_por_data on lancamentos (data);
create index lancamentos_por_pagamento on lancamentos (pago_em);

create table vendas_pedra (
  id uuid primary key,
  data date not null,
  valor_pix numeric(12,2) not null default 0 check (valor_pix >= 0),
  valor_dinheiro numeric(12,2) not null default 0 check (valor_dinheiro >= 0),
  valor_cartao numeric(12,2) not null default 0 check (valor_cartao >= 0),
  valor_total numeric(12,2) generated always as (valor_pix + valor_dinheiro + valor_cartao) stored,
  observacao text,
  vendido_por uuid not null references perfis(id),
  criado_em timestamptz not null default now(),
  anulada_por uuid references perfis(id),
  anulada_em timestamptz,
  motivo_anulacao text,
  check (valor_pix + valor_dinheiro + valor_cartao > 0),
  check (anulada_em is null or (anulada_por is not null and motivo_anulacao is not null))
);
create index vendas_pedra_por_data on vendas_pedra (data);

create table venda_pedra_itens (
  id uuid primary key default gen_random_uuid(),
  venda_id uuid not null references vendas_pedra(id),
  produto_unidade_id uuid references produto_unidades(id),
  nome_digitado text,
  unidade_digitada_id uuid references unidades(id),
  quantidade numeric(10,3) not null check (quantidade > 0),
  preco_unitario numeric(12,2) not null check (preco_unitario >= 0),
  check (
    produto_unidade_id is not null
    or (nome_digitado is not null and unidade_digitada_id is not null)
  )
);
create index itens_por_venda_pedra on venda_pedra_itens (venda_id);

-- produto do catálogo é somado por dia; item aceito "só desta vez" é marcado um a um
create table coletas (
  id uuid primary key default gen_random_uuid(),
  data_entrega date not null,
  produto_unidade_id uuid references produto_unidades(id),
  pedido_item_id uuid references pedido_itens(id),
  qtd_coletada numeric(10,3) not null check (qtd_coletada >= 0),
  atualizado_por uuid not null references perfis(id),
  atualizado_em timestamptz not null default now(),
  check (num_nonnulls(produto_unidade_id, pedido_item_id) = 1),
  unique (data_entrega, produto_unidade_id),
  unique (pedido_item_id)
);

create table configuracoes (
  id boolean primary key default true check (id),
  limite_dias_antes int not null default 1 check (limite_dias_antes >= 0),
  limite_hora time not null default '18:00'
);

insert into configuracoes default values;
insert into unidades (nome)
values ('Molho'), ('Caixa'), ('Kg'), ('Saco'), ('Unidade'), ('Dúzia'), ('Bandeja');
insert into categorias_financeiras (nome, tipo) values
  ('Compra de mercadoria', 'despesa'), ('Combustível', 'despesa'),
  ('Manutenção do veículo', 'despesa'), ('Funcionários', 'despesa'),
  ('Taxas do Ceasa', 'despesa'), ('Embalagens e caixas', 'despesa'),
  ('Outras despesas', 'despesa'),
  ('Outras receitas', 'receita_avulsa'), ('Retirada de sócio', 'retirada');

-- total, saldo e situação de pagamento sempre calculados
-- situacao_pagamento fica vazia em nota cancelada ou sem nenhum item valendo
create view notas_resumo with (security_invoker = true) as
select n.*,
       t.total, g.pago, t.total - g.pago as saldo, t.pendencias,
       case
         when n.status = 'cancelada' or t.itens_valendo = 0 then null
         when t.pendencias > 0 then 'a_confirmar'
         when g.pago >= t.total then 'pago'
         when g.pago > 0 then 'parcial'
         else 'pendente'
       end as situacao_pagamento
from notas n
cross join lateral (
  select coalesce(sum(round(i.qtd_entregue * i.preco_unitario, 2)), 0) as total,
         count(*) filter (
           where i.situacao = 'aguardando'
              or (i.qtd_entregue > 0 and i.preco_unitario is null)
         ) as pendencias,
         count(*) filter (where i.situacao = 'aguardando' or i.qtd_entregue > 0) as itens_valendo
  from pedidos p
  join pedido_itens i on i.pedido_id = p.id
  where p.nota_id = n.id and p.status = 'enviado'
) t
cross join lateral (
  select coalesce(sum(pn.valor_aplicado), 0) as pago
  from pagamento_notas pn
  where pn.nota_id = n.id and pn.desfeita_em is null -- estorno também desfaz as aplicações
) g;
`;

module.exports = { version: 2, name: 'tabelas', sql };
