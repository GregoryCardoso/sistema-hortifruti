// A parte de dentro do cancelamento de um pedido, igual para o cliente e para o admin.
const notaModel = require('../models/notaModel');
const pedidoModel = require('../models/pedidoModel');

const TODOS_CANCELADOS = 'Todos os pedidos foram cancelados.';

// Com a nota `aberta` e o pedido já travados. Sem nenhum pedido, a nota também é cancelada (seção 4).
async function cancelarTravado(db, { id, notaId, motivo = null, usuarioId, agora }) {
  await pedidoModel.cancelar(db, id);
  const registro = { notaId, antes: 'aberta', feitoPor: usuarioId, agora };
  await notaModel.registrarStatus(db, { ...registro, pedidoId: id, depois: 'aberta', motivo });
  if (!(await pedidoModel.temEnviado(db, notaId))) {
    await notaModel.cancelar(db, { id: notaId, motivo: TODOS_CANCELADOS });
    await notaModel.registrarStatus(db, { ...registro, depois: 'cancelada', motivo: TODOS_CANCELADOS, automatico: true });
  }
}

module.exports = { cancelarTravado };
