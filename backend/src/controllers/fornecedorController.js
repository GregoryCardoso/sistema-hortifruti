const fornecedorService = require('../services/fornecedorService');

async function listar(req, res) {
  const fornecedores = await fornecedorService.listar(req.app.locals, req.usuario.id);
  res.json({ success: true, data: { fornecedores } });
}

async function buscar(req, res) {
  const fornecedor = await fornecedorService.buscar(req.app.locals, req.usuario.id, req.params.id);
  res.json({ success: true, data: { fornecedor } });
}

async function criar(req, res) {
  const fornecedor = await fornecedorService.criar(req.app.locals, req.body);
  res.status(201).json({ success: true, data: { fornecedor } });
}

async function alterar(req, res) {
  const fornecedor = await fornecedorService.alterar(req.app.locals, req.params.id, req.body);
  res.json({ success: true, data: { fornecedor } });
}

async function mudarAtivo(req, res) {
  const fornecedor = await fornecedorService.mudarAtivo(req.app.locals, req.params.id, req.body.ativo);
  res.json({ success: true, data: { fornecedor } });
}

module.exports = { alterar, buscar, criar, listar, mudarAtivo };
