const encomendaService = require('../services/encomendaService');

async function listar(req, res) {
  res.json({ success: true, data: await encomendaService.listar(req.app.locals, req.usuario.id, req.query) });
}

async function buscar(req, res) {
  res.json({ success: true, data: { encomenda: await encomendaService.buscar(req.app.locals, req.usuario.id, req.params.id) } });
}

async function criar(req, res) {
  const criada = await encomendaService.criar(req.app.locals, req.usuario.id, req.body);
  res.status(criada.repetido ? 200 : 201).json({ success: true, data: criada });
}

async function definirPreco(req, res) {
  res.json({ success: true, data: { encomenda: await encomendaService.definirPreco(req.app.locals, req.usuario.id, req.params.id, req.body) } });
}

async function cancelar(req, res) {
  res.json({ success: true, data: { encomenda: await encomendaService.cancelar(req.app.locals, req.usuario.id, req.params.id, req.body) } });
}

module.exports = { buscar, cancelar, criar, definirPreco, listar };
