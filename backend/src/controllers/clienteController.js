const clienteService = require('../services/clienteService');

async function listar(req, res) {
  const clientes = await clienteService.listar(req.app.locals, req.usuario.id);
  res.json({ success: true, data: { clientes } });
}

async function buscar(req, res) {
  const cliente = await clienteService.buscar(req.app.locals, req.usuario.id, req.params.id);
  res.json({ success: true, data: { cliente } });
}

async function criar(req, res) {
  const cliente = await clienteService.criar(req.app.locals, req.body);
  res.status(201).json({ success: true, data: { cliente } });
}

async function alterar(req, res) {
  const cliente = await clienteService.alterar(req.app.locals, req.params.id, req.body);
  res.json({ success: true, data: { cliente } });
}

async function mudarAtivo(req, res) {
  const cliente = await clienteService.mudarAtivo(req.app.locals, req.params.id, req.body.ativo);
  res.json({ success: true, data: { cliente } });
}

module.exports = { alterar, buscar, criar, listar, mudarAtivo };
