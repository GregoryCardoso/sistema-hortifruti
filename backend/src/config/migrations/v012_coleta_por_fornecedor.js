// RN58 e RN59: `coletas` vira a tabela de lançamentos. Nada é copiado nem apagado, e a política não muda.
// A marcação de antes fica com autor, hora e `data_entrega`, sem fornecedor. A zerada também fica, e não aparece:
// por isso o banco aceita zero e fornecedor vazio, e o service não.
const sql = String.raw`
alter table coletas rename column qtd_coletada to quantidade;
alter table coletas rename column atualizado_por to lancado_por;
alter table coletas rename column atualizado_em to lancado_em;
alter table coletas
  drop constraint coletas_data_entrega_produto_unidade_id_key,
  drop constraint coletas_pedido_item_id_key,
  drop constraint coletas_check,
  alter column data_entrega drop not null, -- só nas marcações de antes da 1.10
  add column unidade_digitada_id uuid references unidades(id), -- produto escrito à mão
  add column nome text, -- RN58: nome, unidade e conteúdo da época
  add column unidade text,
  add column conteudo text,
  add column fornecedor_id uuid references fornecedores(id),
  add column recebido_em timestamptz, -- quando chegou ao servidor
  add column anulado_por uuid references perfis(id),
  add column anulado_em timestamptz,
  add column motivo_anulacao text,
  add check (num_nonnulls(produto_unidade_id, pedido_item_id, unidade_digitada_id) = 1), -- pedido_item_id: só nas antigas
  add check (anulado_em is null or (anulado_por is not null and motivo_anulacao is not null));
update coletas k set nome = p.nome, unidade = u.nome, conteudo = v.conteudo
  from produto_unidades v join produtos p on p.id = v.produto_id join unidades u on u.id = v.unidade_id
  where v.id = k.produto_unidade_id;
update coletas k set nome = i.nome, unidade = i.unidade from pedido_itens i where i.id = k.pedido_item_id;
update coletas set recebido_em = lancado_em;
alter table coletas
  alter column nome set not null, alter column unidade set not null,
  alter column recebido_em set default now(), alter column recebido_em set not null;
create index coletas_por_dia on coletas (lancado_em);
create index coletas_por_item on coletas (pedido_item_id);
create index coletas_por_fornecedor on coletas (fornecedor_id, lancado_em);
`;

module.exports = { version: 12, name: 'coleta_por_fornecedor', sql };
