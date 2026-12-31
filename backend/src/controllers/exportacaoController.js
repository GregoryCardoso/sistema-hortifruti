const exportacaoService = require('../services/exportacaoService');

async function exportar(req, res) {
  res.json({ success: true, data: await exportacaoService.exportar(req.app.locals, req.usuario.id, req.query) });
}

module.exports = { exportar };
