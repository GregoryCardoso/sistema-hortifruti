const catalogoService = require('../services/catalogoService');

async function listar(req, res) {
  const produtos = await catalogoService.listar(req.app.locals, req.usuario);
  res.json({ success: true, data: { produtos } });
}

module.exports = { listar };
