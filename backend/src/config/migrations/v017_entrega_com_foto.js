// RN55: a nota entregue guarda o endereço da época. Vazio até ser entregue; as já entregues recebem o de agora.
const sql = String.raw`
alter table notas add column endereco_entregue text;
update notas n set endereco_entregue = e.descricao from enderecos e where e.id = n.endereco_id and n.status = 'entregue';
create index fotos_por_nota on nota_fotos (nota_id);
`;

module.exports = { version: 17, name: 'entrega_com_foto', sql };
