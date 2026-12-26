const produtoService = require('../services/produtoService');

async function listar(req, res) {
  const produtos = await produtoService.listar(req.app.locals, req.usuario.id);
  res.json({ success: true, data: { produtos } });
}

async function buscar(req, res) {
  const produto = await produtoService.buscar(req.app.locals, req.usuario.id, req.params.id);
  res.json({ success: true, data: { produto } });
}

async function criar(req, res) {
  const produto = await produtoService.criar(req.app.locals, req.body);
  res.status(201).json({ success: true, data: { produto } });
}

async function alterar(req, res) {
  const produto = await produtoService.alterar(req.app.locals, req.params.id, req.body);
  res.json({ success: true, data: { produto } });
}

async function mudarAtivo(req, res) {
  const produto = await produtoService.mudarAtivo(req.app.locals, req.params.id, req.body.ativo);
  res.json({ success: true, data: { produto } });
}

module.exports = { alterar, buscar, criar, listar, mudarAtivo };
