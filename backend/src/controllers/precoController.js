const precoService = require('../services/precoService');

async function listar(req, res) {
  res.json({ success: true, data: await precoService.listar(req.app.locals, req.usuario.id) });
}

// Quem lança vem da sessão.
async function lancar(req, res) {
  res.json({ success: true, data: await precoService.lancar(req.app.locals, req.usuario.id, req.body) });
}

async function definirDoItem(req, res) {
  const item = await precoService.definirDoItem(req.app.locals, req.usuario.id, req.params.id, req.body);
  res.json({ success: true, data: { item } });
}

module.exports = { definirDoItem, lancar, listar };
