const { gravarSessao, lerCookie } = require('../lib/cookies');
const conviteService = require('../services/conviteService');

async function abrir(req, res) {
  const data = await conviteService.abrirConvite(req.app.locals, req.body.token);
  res.json({ success: true, data });
}

async function usar(req, res) {
  const { token: convite, senha } = req.body;
  const { usuario, token } = await conviteService.usarConvite(req.app.locals, {
    token: convite,
    senha,
    tokenAtual: lerCookie(req, 'sessao'),
  });
  gravarSessao(req, res, token);
  res.json({ success: true, data: { usuario } });
}

async function gerar(req, res) {
  const data = await conviteService.gerarConvite(req.app.locals, req.body, req.usuario.id);
  res.status(201).json({ success: true, data });
}

async function gerarNovoLink(req, res) {
  const data = await conviteService.gerarNovoLink(req.app.locals, req.params.id, req.usuario.id);
  res.status(201).json({ success: true, data });
}

module.exports = { abrir, gerar, gerarNovoLink, usar };
