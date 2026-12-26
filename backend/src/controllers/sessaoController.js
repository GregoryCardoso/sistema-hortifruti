const { apagarSessao, gravarSessao, lerCookie } = require('../lib/cookies');
const sessaoService = require('../services/sessaoService');

async function consultar(req, res) {
  const token = lerCookie(req, 'sessao');
  const { usuario, renovou } = await sessaoService.consultar(req.app.locals, token);
  if (renovou) gravarSessao(req, res, token);
  if (token && !usuario) apagarSessao(req, res);
  res.json({ success: true, data: { usuario } });
}

async function entrar(req, res) {
  const { telefone, senha } = req.body;
  const { usuario, token } = await sessaoService.entrar(req.app.locals, {
    telefone,
    senha,
    ip: req.ip,
    tokenAtual: lerCookie(req, 'sessao'),
    tokenAparelho: lerCookie(req, 'aparelho'),
  });
  gravarSessao(req, res, token);
  res.json({ success: true, data: { usuario } });
}

async function sair(req, res) {
  await sessaoService.sair(req.app.locals, lerCookie(req, 'sessao'));
  apagarSessao(req, res);
  res.json({ success: true, data: { usuario: null } });
}

module.exports = { consultar, entrar, sair };
