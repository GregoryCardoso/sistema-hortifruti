const perfilService = require('../services/perfilService');

async function listarEquipe(req, res) {
  const pessoas = await perfilService.listarEquipe(req.app.locals, req.usuario.id);
  res.json({ success: true, data: { pessoas } });
}

async function listarDoCliente(req, res) {
  const pessoas = await perfilService.listarDoCliente(req.app.locals, req.usuario.id, req.params.id);
  res.json({ success: true, data: { pessoas } });
}

async function listarDoFornecedor(req, res) {
  const pessoas = await perfilService.listarDoFornecedor(req.app.locals, req.usuario.id, req.params.id);
  res.json({ success: true, data: { pessoas } });
}

async function buscar(req, res) {
  const pessoa = await perfilService.buscar(req.app.locals, req.usuario.id, req.params.id);
  res.json({ success: true, data: { pessoa } });
}

async function alterar(req, res) {
  const pessoa = await perfilService.alterar(req.app.locals, req.usuario.id, req.params.id, req.body, req.sessaoId);
  res.json({ success: true, data: { pessoa } });
}

async function mudarAtivo(req, res) {
  const pessoa = await perfilService.mudarAtivo(req.app.locals, req.usuario.id, req.params.id, req.body.ativo);
  res.json({ success: true, data: { pessoa } });
}

module.exports = { alterar, buscar, listarDoCliente, listarDoFornecedor, listarEquipe, mudarAtivo };
