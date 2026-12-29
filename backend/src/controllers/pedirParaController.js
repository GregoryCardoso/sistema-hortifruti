const pedidoService = require('../services/pedidoService');
const pedirParaService = require('../services/pedirParaService');

// Quem pede vem da sessão. O cliente escolhido vem do caminho, e o service confere.
const quem = ({ usuario, params }) => ({ usuarioId: usuario.id, clienteId: params.clienteId });

async function listarClientes(req, res) {
  const clientes = await pedirParaService.listarClientes(req.app.locals, req.usuario.id);
  res.json({ success: true, data: { clientes } });
}

async function verCatalogo(req, res) {
  res.json({ success: true, data: await pedirParaService.verCatalogo(req.app.locals, quem(req)) });
}

async function opcoesDeEntrega(req, res) {
  res.json({ success: true, data: await pedirParaService.opcoesDeEntrega(req.app.locals, quem(req)) });
}

async function criar(req, res) {
  const criado = await pedidoService.criarPelaEquipe(req.app.locals, quem(req), req.body);
  res.status(criado.repetido ? 200 : 201).json({ success: true, data: criado });
}

module.exports = { criar, listarClientes, opcoesDeEntrega, verCatalogo };
