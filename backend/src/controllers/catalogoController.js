const catalogoService = require('../services/catalogoService');

async function listar(req, res) {
  const produtos = await catalogoService.listar(req.app.locals, req.usuario);
  res.json({ success: true, data: { produtos } });
}

async function listarUnidades(req, res) {
  const unidades = await catalogoService.listarUnidades(req.app.locals, req.usuario.id);
  res.json({ success: true, data: { unidades } });
}

module.exports = { listar, listarUnidades };
