const painelService = require('../services/painelService');

async function ver(req, res) {
  res.json({ success: true, data: await painelService.ver(req.app.locals, req.usuario.id, req.query) });
}

async function verPedidos(req, res) {
  res.json({ success: true, data: await painelService.verPedidos(req.app.locals, req.usuario.id, req.query) });
}

async function somarPorProduto(req, res) {
  res.json({ success: true, data: await painelService.somarPorProduto(req.app.locals, req.usuario.id, req.query) });
}

async function buscarNota(req, res) {
  const nota = await painelService.buscarNota(req.app.locals, req.usuario.id, req.params.id);
  res.json({ success: true, data: { nota } });
}

module.exports = { buscarNota, somarPorProduto, ver, verPedidos };
