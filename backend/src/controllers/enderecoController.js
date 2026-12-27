const enderecoService = require('../services/enderecoService');

const idsDe = ({ params }) => ({ id: params.enderecoId, clienteId: params.id });

async function criar(req, res) {
  const endereco = await enderecoService.criar(req.app.locals, req.params.id, req.body);
  res.status(201).json({ success: true, data: { endereco } });
}

async function alterar(req, res) {
  const endereco = await enderecoService.alterar(req.app.locals, idsDe(req), req.body);
  res.json({ success: true, data: { endereco } });
}

async function mudarAtivo(req, res) {
  const endereco = await enderecoService.mudarAtivo(req.app.locals, idsDe(req), req.body.ativo);
  res.json({ success: true, data: { endereco } });
}

module.exports = { alterar, criar, mudarAtivo };
