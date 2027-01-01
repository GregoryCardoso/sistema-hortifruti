const coletaService = require('../services/coletaService');

// Quem lança e quem anula vêm da sessão.
async function ver(req, res) {
  res.json({ success: true, data: await coletaService.ver(req.app.locals, req.usuario, req.query) });
}

async function opcoes(req, res) {
  res.json({ success: true, data: await coletaService.opcoes(req.app.locals, req.usuario) });
}

async function lancar(req, res) {
  const lancado = await coletaService.lancar(req.app.locals, req.usuario, req.body);
  res.status(lancado.repetido ? 200 : 201).json({ success: true, data: lancado });
}

async function anular(req, res) {
  res.json({ success: true, data: { lancamento: await coletaService.anular(req.app.locals, req.usuario, req.params.id, req.body) } });
}

async function corrigir(req, res) {
  const data = await coletaService.corrigir(req.app.locals, req.usuario, req.params.id, req.body);
  res.status(data.repetido ? 200 : 201).json({ success: true, data });
}

module.exports = { anular, corrigir, lancar, opcoes, ver };
