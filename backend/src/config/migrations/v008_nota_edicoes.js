// As mudanças de cada item, em ordem: a tela do pedido e a da nota as leem item por item (RN09).
// Depois da primeira linha, o item não sai do pedido, e toda mudança de quantidade entra aqui, também a do cliente.
const sql = String.raw`
create index edicoes_por_item on nota_edicoes (pedido_item_id, editado_em);
`;

module.exports = { version: 8, name: 'nota_edicoes', sql };
