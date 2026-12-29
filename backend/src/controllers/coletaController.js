const coletaService = require('../services/coletaService');

async function ver(req, res) {
  res.json({ success: true, data: await coletaService.ver(req.app.locals, req.usuario, req.query) });
}

// Quem marca vem da sessão.
async function marcarProduto(req, res) {
  res.json({ success: true, data: await coletaService.marcarProduto(req.app.locals, req.usuario, req.params.id, req.body) });
}

async function marcarItem(req, res) {
  res.json({ success: true, data: await coletaService.marcarItem(req.app.locals, req.usuario, req.params.id, req.body) });
}

module.exports = { marcarItem, marcarProduto, ver };
