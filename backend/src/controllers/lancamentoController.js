const comprovanteService = require('../services/comprovanteService');
const lancamentoService = require('../services/lancamentoService');

async function verOpcoes(req, res) {
  res.json({ success: true, data: await lancamentoService.verOpcoes(req.app.locals, req.usuario.id) });
}

async function listar(req, res) {
  res.json({ success: true, data: await lancamentoService.listar(req.app.locals, req.usuario.id, req.query) });
}

async function buscar(req, res) {
  res.json({ success: true, data: await lancamentoService.buscar(req.app.locals, req.usuario.id, req.params.id) });
}

// Quem lança, quem paga e quem anula vem da sessão.
async function lancar(req, res) {
  const data = await lancamentoService.lancar(req.app.locals, req.usuario.id, req.body);
  res.status(data.repetido ? 200 : 201).json({ success: true, data });
}

async function pagar(req, res) {
  res.json({ success: true, data: await lancamentoService.pagar(req.app.locals, req.usuario.id, req.params.id, req.body) });
}

async function anular(req, res) {
  const lancamento = await lancamentoService.anular(req.app.locals, req.usuario.id, req.params.id, req.body);
  res.json({ success: true, data: { lancamento } });
}

// O corpo é a foto.
async function guardarComprovante(req, res) {
  res.json({ success: true, data: await comprovanteService.guardar(req.app.locals, req.params.id, req.body) });
}

module.exports = { anular, buscar, guardarComprovante, lancar, listar, pagar, verOpcoes };
