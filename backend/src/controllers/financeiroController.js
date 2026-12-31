const financeiroService = require('../services/financeiroService');

async function verResumo(req, res) {
  res.json({ success: true, data: await financeiroService.verResumo(req.app.locals, req.usuario.id, req.query) });
}

async function listarAReceber(req, res) {
  res.json({ success: true, data: await financeiroService.listarAReceber(req.app.locals, req.usuario.id) });
}

async function listarAPagar(req, res) {
  res.json({ success: true, data: await financeiroService.listarAPagar(req.app.locals, req.usuario.id) });
}

async function verRecebidoPorPessoa(req, res) {
  res.json({ success: true, data: await financeiroService.verRecebidoPorPessoa(req.app.locals, req.usuario.id, req.query) });
}

async function verMaisVendidos(req, res) {
  res.json({ success: true, data: await financeiroService.verMaisVendidos(req.app.locals, req.usuario.id, req.query) });
}

module.exports = { listarAPagar, listarAReceber, verMaisVendidos, verRecebidoPorPessoa, verResumo };
