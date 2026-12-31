const entregaService = require('../services/entregaService');

async function ver(req, res) {
  res.json({ success: true, data: await entregaService.ver(req.app.locals, req.usuario) });
}

async function buscar(req, res) {
  res.json({ success: true, data: { nota: await entregaService.buscar(req.app.locals, req.usuario, req.params.id) } });
}

// Quem sai com as notas vem da sessão.
async function sair(req, res) {
  res.json({ success: true, data: await entregaService.sair(req.app.locals, req.usuario, req.body) });
}

// O corpo é a foto. Quem entrega vem da sessão, e a hora sai de `haSegundos`.
async function concluir(req, res) {
  const { id, fotoId } = req.params;
  const feita = await entregaService.concluir(req.app.locals, req.usuario, id, fotoId, req.query, req.body);
  res.status(feita.repetido ? 200 : 201).json({ success: true, data: feita });
}

module.exports = { buscar, concluir, sair, ver };
