// RN53: o item guarda o nome, a unidade e o conteúdo da época. Item antigo recebe os de hoje, os únicos que existem.
// RN57: só a Kg aceita quantidade quebrada. O nome é olhado uma vez só, aqui: depois a marca segue a unidade, mesmo com outro nome.
const sql = String.raw`
alter table unidades add column aceita_fracao boolean not null default false; -- RN57
update unidades set aceita_fracao = true where chave_do_nome(nome) in ('kg', 'kgs', 'quilo', 'quilos');

alter table pedido_itens add column nome text, add column unidade text, add column conteudo text;
update pedido_itens i set nome = p.nome, unidade = u.nome, conteudo = v.conteudo
from produto_unidades v join produtos p on p.id = v.produto_id join unidades u on u.id = v.unidade_id
where v.id = i.produto_unidade_id;
update pedido_itens i set nome = i.nome_digitado, unidade = u.nome
from unidades u where i.produto_unidade_id is null and u.id = i.unidade_digitada_id;
alter table pedido_itens alter column nome set not null, alter column unidade set not null;

alter table pedidos add column versao int not null default 1; -- edição com versão antiga é recusada
`;

module.exports = { version: 7, name: 'pedidos', sql };
