const { mapRow } = require('./modelHelpers');

// Todas as não canceladas daquele lugar e dia, travadas. Quem esperou recebe o status de agora, e não o de antes da espera.
async function travarDoDia(db, { clienteId, enderecoId, dataEntrega }) {
  const { rows } = await db.query(
    `select id, status from notas
     where cliente_id = $1 and endereco_id = $2 and data_entrega = $3 and status <> 'cancelada'
     order by numero
     for update`,
    [clienteId, enderecoId, dataEntrega]
  );
  return rows.map((row) => mapRow(row));
}

// Devolve o id, ou undefined se já há nota aberta ou confirmada daquele lugar e dia.
async function criar(db, { clienteId, enderecoId, dataEntrega, agora }) {
  const { rows } = await db.query(
    `insert into notas (cliente_id, endereco_id, data_entrega, criada_em) values ($1, $2, $3, $4)
     on conflict do nothing
     returning id`,
    [clienteId, enderecoId, dataEntrega, agora]
  );
  return rows[0]?.id;
}

// Quem espera aqui precisa ler de novo o que for conferir: a nota pode ter mudado durante a espera.
async function travar(db, id) {
  await db.query('select 1 from notas where id = $1 for update', [id]);
}

async function cancelar(db, { id, motivo }) {
  await db.query("update notas set status = 'cancelada', motivo_cancelamento = $2 where id = $1", [id, motivo]);
}

// `pedidoId` só no cancelamento de um pedido. `automatico` quando a mudança veio de outra ação da pessoa.
async function registrarStatus(db, { notaId, pedidoId = null, antes = null, depois, motivo = null, automatico = false, feitoPor, agora }) {
  await db.query(
    `insert into nota_historico (nota_id, pedido_id, status_antes, status_depois, motivo, automatico, feito_por, feito_em)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [notaId, pedidoId, antes, depois, motivo, automatico, feitoPor, agora]
  );
}

// RN08: o que mudou em um item, por quem e por quê.
async function registrarEdicao(db, { notaId, itemId, qtdAntes, qtdDepois, motivo, editadoPor, agora }) {
  await db.query(
    `insert into nota_edicoes (nota_id, pedido_item_id, qtd_antes, qtd_depois, motivo, editado_por, editado_em)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [notaId, itemId, qtdAntes, qtdDepois, motivo, editadoPor, agora]
  );
}

// As entregas ainda não feitas do dia mais próximo, também se já passou. Um endereço, uma linha.
async function listarProximas(db, clienteId) {
  const { rows } = await db.query(
    `select r.data_entrega as data, e.descricao as endereco, r.status as situacao, r.total, r.pendencias::int as itens_sem_preco,
            (select count(*)::int from pedidos p where p.nota_id = r.id and p.status = 'enviado') as pedidos
     from notas_resumo r
     join enderecos e on e.id = r.endereco_id
     where r.cliente_id = $1 and r.status in ('aberta', 'confirmada', 'em_rota')
       and r.data_entrega = (select min(data_entrega) from notas where cliente_id = $1 and status in ('aberta', 'confirmada', 'em_rota'))
     order by r.numero`,
    [clienteId]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['total'] }));
}

module.exports = { cancelar, criar, listarProximas, registrarEdicao, registrarStatus, travar, travarDoDia };
