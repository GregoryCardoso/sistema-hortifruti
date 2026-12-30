const compraService = require('../services/compraService');

async function ver(req, res) {
  res.json({ success: true, data: await compraService.ver(req.app.locals, req.usuario.id, req.query) });
}

// Quem põe o preço vem da sessão.
async function definirPrecos(req, res) {
  res.json({ success: true, data: await compraService.definirPrecos(req.app.locals, req.usuario.id, req.body) });
}

module.exports = { definirPrecos, ver };
