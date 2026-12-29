const pedidoService = require('../services/pedidoService');

// Quem pede e para qual cliente vêm da sessão.
const quem = ({ usuario }) => ({ usuarioId: usuario.id, clienteId: usuario.clienteId });

async function opcoesDeEntrega(req, res) {
  res.json({ success: true, data: await pedidoService.opcoesDeEntrega(req.app.locals, quem(req)) });
}

async function listar(req, res) {
  const pedidos = await pedidoService.listar(req.app.locals, quem(req));
  res.json({ success: true, data: { pedidos } });
}

async function buscar(req, res) {
  const pedido = await pedidoService.buscar(req.app.locals, quem(req), req.params.id);
  res.json({ success: true, data: { pedido } });
}

async function criar(req, res) {
  const { pedido, repetido } = await pedidoService.criar(req.app.locals, quem(req), req.body);
  res.status(repetido ? 200 : 201).json({ success: true, data: { pedido, repetido } });
}

module.exports = { buscar, criar, listar, opcoesDeEntrega };
