const entregaService = require('../services/entregaService');

async function ver(req, res) {
  res.json({ success: true, data: await entregaService.ver(req.app.locals, req.usuario) });
}

async function buscar(req, res) {
  res.json({ success: true, data: { nota: await entregaService.buscar(req.app.locals, req.usuario, req.params.id) } });
}

// Quem sai com as notas vem da sessão.
async function sair(req, res) {
  res.json({ success: true, data: await entregaService.sair(req.app.locals, req.usuario, req.body) });
}

module.exports = { buscar, sair, ver };
