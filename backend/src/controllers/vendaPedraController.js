const vendaPedraService = require('../services/vendaPedraService');

// Quem vende e quem anula vêm da sessão.
async function listar(req, res) {
  res.json({ success: true, data: await vendaPedraService.listar(req.app.locals, req.usuario, req.query) });
}

async function registrar(req, res) {
  const data = await vendaPedraService.registrar(req.app.locals, req.usuario, req.body);
  res.status(data.repetido ? 200 : 201).json({ success: true, data });
}

async function anular(req, res) {
  res.json({ success: true, data: { venda: await vendaPedraService.anular(req.app.locals, req.usuario, req.params.id, req.body) } });
}

async function corrigir(req, res) {
  const data = await vendaPedraService.corrigir(req.app.locals, req.usuario, req.params.id, req.body);
  res.status(data.repetido ? 200 : 201).json({ success: true, data });
}

module.exports = { anular, corrigir, listar, registrar };
