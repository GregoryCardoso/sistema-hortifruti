// RN43 e RN47: a hora em que a venda foi feita e, nos itens, o nome, a unidade e o conteúdo da época. Valor e quantidade não mudam.
const sql = String.raw`
alter table vendas_pedra add column vendida_em timestamptz; -- hora do toque; criado_em é quando chegou
update vendas_pedra set vendida_em = criado_em;
alter table vendas_pedra alter column vendida_em set default now(), alter column vendida_em set not null;

alter table venda_pedra_itens rename column nome_digitado to nome;
alter table venda_pedra_itens
  drop constraint venda_pedra_itens_check,
  add column unidade text,
  add column conteudo text;
update venda_pedra_itens i set nome = p.nome, unidade = u.nome, conteudo = v.conteudo, unidade_digitada_id = null
  from produto_unidades v join produtos p on p.id = v.produto_id join unidades u on u.id = v.unidade_id
  where v.id = i.produto_unidade_id;
update venda_pedra_itens i set unidade = u.nome from unidades u where u.id = i.unidade_digitada_id;
alter table venda_pedra_itens
  alter column nome set not null, alter column unidade set not null,
  add check (num_nonnulls(produto_unidade_id, unidade_digitada_id) = 1);
`;

module.exports = { version: 19, name: 'venda_na_pedra', sql };
