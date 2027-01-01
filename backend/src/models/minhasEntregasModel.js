// O que a pessoa do fornecedor lê (RN65). Só pelas funções do banco, que já sabem quem é ele, e citando cada coluna.
const { mapRow } = require('./modelHelpers');

// Sem linha, a pessoa ou o fornecedor foi desativado.
async function buscarConta(db) {
  const { rows } = await db.query('select nome, comprado, pago, falta_pagar, sem_preco from minha_conta()');
  return mapRow(rows[0], { dinheiro: ['comprado', 'pago', 'falta_pagar'], inteiro: ['sem_preco'] });
}

// AAAA-MM. Também os que só têm anulada ou estornado, que continuam nas listas.
async function listarMeses(db) {
  const { rows } = await db.query(
    `select to_char(lancado_em at time zone 'America/Sao_Paulo', 'YYYY-MM') as mes from minhas_entregas()
     union select to_char(pago_em, 'YYYY-MM') from meus_recebimentos()`
  );
  return rows.map(({ mes }) => mes);
}

// `inicio` é o primeiro dia do mês, em São Paulo.
async function listarEntregas(db, inicio) {
  const { rows } = await db.query(
    `select id, lancado_em, nome, unidade, conteudo, quantidade, preco, total, anulada from minhas_entregas()
     where lancado_em >= $1::date::timestamp at time zone 'America/Sao_Paulo' and lancado_em < ($1::date + interval '1 month') at time zone 'America/Sao_Paulo'
     order by lancado_em desc, anulada, id`,
    [inicio]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['preco', 'total'], quantidade: ['quantidade'] }));
}

async function listarRecebimentos(db, inicio) {
  const { rows } = await db.query(
    `select id, pago_em, valor, metodo::text as metodo, estornado from meus_recebimentos()
     where pago_em >= $1::date and pago_em < $1::date + interval '1 month' order by pago_em desc, id`,
    [inicio]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['valor'] }));
}

module.exports = { buscarConta, listarEntregas, listarMeses, listarRecebimentos };
