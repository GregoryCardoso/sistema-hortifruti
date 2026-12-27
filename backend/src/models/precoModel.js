// O preço que vale para o cliente em `agora`, ou nada: o dele vale mais que o geral, mesmo sendo mais antigo (RN14).
// Junta à consulta que tem `produto_unidades v`, e o valor sai em `x.valor`. `cliente` e `agora` são parâmetros, como '$1'.
// Filtra por cliente mesmo com o RLS: quem grava o pedido é o papel dono, que vê o preço de todos.
const precoVigente = ({ cliente, agora }) => `
  left join lateral (
    select valor from precos
    where produto_unidade_id = v.id and (cliente_id is null or cliente_id = ${cliente}::uuid) and valido_desde <= ${agora}::timestamptz
    order by (cliente_id is not null) desc, valido_desde desc, id
    limit 1
  ) x on true`;

module.exports = { precoVigente };
