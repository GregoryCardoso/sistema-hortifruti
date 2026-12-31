const minhasEntregasService = require('../services/minhasEntregasService');

// De quem são as entregas vem da sessão.
async function ver(req, res) {
  res.json({ success: true, data: await minhasEntregasService.ver(req.app.locals, req.usuario.id, req.query) });
}

module.exports = { ver };
