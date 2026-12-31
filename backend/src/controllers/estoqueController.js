const estoqueService = require('../services/estoqueService');

async function ver(req, res) {
  res.json({ success: true, data: await estoqueService.ver(req.app.locals, req.usuario.id) });
}

async function verFaltaNaNota(req, res) {
  res.json({ success: true, data: await estoqueService.verFaltaNaNota(req.app.locals, req.usuario.id, req.params.id) });
}

// Quem conta vem da sessão, e a hora é a do servidor.
async function contar(req, res) {
  const data = await estoqueService.contar(req.app.locals, req.usuario.id, req.body);
  res.status(data.repetido ? 200 : 201).json({ success: true, data });
}

module.exports = { contar, ver, verFaltaNaNota };
