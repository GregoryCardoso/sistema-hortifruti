const unidadeService = require('../services/unidadeService');

async function listar(req, res) {
  const unidades = await unidadeService.listar(req.app.locals, req.usuario.id);
  res.json({ success: true, data: { unidades } });
}

async function criar(req, res) {
  const unidade = await unidadeService.criar(req.app.locals, req.body);
  res.status(201).json({ success: true, data: { unidade } });
}

async function alterar(req, res) {
  const unidade = await unidadeService.alterar(req.app.locals, req.params.id, req.body);
  res.json({ success: true, data: { unidade } });
}

module.exports = { alterar, criar, listar };
