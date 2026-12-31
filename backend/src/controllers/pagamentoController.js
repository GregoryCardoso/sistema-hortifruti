const pagamentoService = require('../services/pagamentoService');

// Quem recebe, usa o crédito e estorna vem da sessão.
async function listarAReceber(req, res) {
  res.json({ success: true, data: await pagamentoService.listarAReceber(req.app.locals, req.usuario) });
}

async function registrar(req, res) {
  const feito = await pagamentoService.registrar(req.app.locals, req.usuario, req.body);
  res.status(feito.repetido ? 200 : 201).json({ success: true, data: feito });
}

async function usarCredito(req, res) {
  const feito = await pagamentoService.usarCredito(req.app.locals, req.usuario, req.body);
  res.status(feito.repetido ? 200 : 201).json({ success: true, data: feito });
}

async function listar(req, res) {
  res.json({ success: true, data: await pagamentoService.listar(req.app.locals, req.usuario, req.query) });
}

async function buscar(req, res) {
  res.json({ success: true, data: { pagamento: await pagamentoService.buscar(req.app.locals, req.usuario.id, req.params.id) } });
}

async function estornar(req, res) {
  res.json({ success: true, data: { pagamento: await pagamentoService.estornar(req.app.locals, req.usuario.id, req.params.id, req.body) } });
}

module.exports = { buscar, estornar, listar, listarAReceber, registrar, usarCredito };
