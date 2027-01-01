const perdaService = require('../services/perdaService');

async function listar(req, res) {
  res.json({ success: true, data: await perdaService.listar(req.app.locals, req.usuario.id) });
}

// Quem lança e quem anula vem da sessão.
async function lancar(req, res) {
  const data = await perdaService.lancar(req.app.locals, req.usuario.id, req.body);
  res.status(data.repetido ? 200 : 201).json({ success: true, data });
}

async function anular(req, res) {
  res.json({ success: true, data: { perda: await perdaService.anular(req.app.locals, req.usuario.id, req.params.id, req.body) } });
}

async function corrigir(req, res) {
  const data = await perdaService.corrigir(req.app.locals, req.usuario.id, req.params.id, req.body);
  res.status(data.repetido ? 200 : 201).json({ success: true, data });
}

module.exports = { anular, corrigir, lancar, listar };
