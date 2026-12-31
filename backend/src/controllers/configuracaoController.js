const configuracaoService = require('../services/configuracaoService');

async function buscar(req, res) {
  const configuracao = await configuracaoService.buscar(req.app.locals, req.usuario.id);
  res.json({ success: true, data: { configuracao } });
}

async function alterar(req, res) {
  const configuracao = await configuracaoService.alterar(req.app.locals, req.usuario.id, req.body);
  res.json({ success: true, data: { configuracao } });
}

module.exports = { alterar, buscar };
