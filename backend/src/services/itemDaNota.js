// O que é igual em toda mudança do admin em um item: achar, travar, conferir se ainda pode mudar e guardar como estava.
const { ConflictError, NotFoundError } = require('../errors/AppError');
const notaModel = require('../models/notaModel');
const pedidoModel = require('../models/pedidoModel');
const { conteudoDaVersao } = require('./versaoDoPedido');

const itemNaoEncontrado = () => new NotFoundError('ITEM_NAO_ENCONTRADO', 'Este item não está mais no pedido.');
const itemResolvido = () => new ConflictError('ITEM_RESOLVIDO', 'Este item já foi resolvido.');

// Trava a nota, depois o pedido, e só então lê: quem esperou decide pelo que vale agora.
// Não trava endereço nem cliente: quem os trava o faz antes da nota, e os dois se encontram nela.
// `status` são os da nota em que a mudança pode ser feita.
async function travarItem(db, id, status = ['aberta']) {
  const onde = await pedidoModel.buscarDoItem(db, id);
  if (!onde) throw itemNaoEncontrado();
  await notaModel.travar(db, onde.notaId);
  await pedidoModel.travar(db, onde.pedidoId);
  const pedido = await pedidoModel.buscar(db, { id: onde.pedidoId, clienteId: onde.clienteId });
  const item = pedido.itens.find((outro) => outro.id === id);
  if (!item) throw itemNaoEncontrado();
  if (pedido.status !== 'enviado' || !status.includes(pedido.notaStatus)) {
    throw new ConflictError('ITEM_FECHADO', 'O pedido foi cancelado ou a nota já foi fechada.');
  }
  return { ...onde, pedido, item };
}

// `pedido` é o lido antes da mudança. A versão nova faz quem está com ele aberto ver como ficou.
async function guardarAntes(db, { pedido, usuarioId, agora }) {
  await pedidoModel.guardarVersao(db, { pedidoId: pedido.id, conteudo: conteudoDaVersao(pedido), alteradoPor: usuarioId, agora });
  await pedidoModel.alterar(db, { id: pedido.id, observacao: pedido.observacao });
}

module.exports = { guardarAntes, itemNaoEncontrado, itemResolvido, travarItem };
