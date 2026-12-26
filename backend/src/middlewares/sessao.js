const { AppError } = require('../errors/AppError');
const { lerCookie } = require('../lib/cookies');
const sessaoService = require('../services/sessaoService');

// Consulta o banco em toda chamada: quem foi desativado perde o acesso na hora. Só lê, nunca renova.
async function exigirSessao(req, res, next) {
  const { pool, now } = req.app.locals;
  const sessao = await sessaoService.buscarSessao({ pool, now }, lerCookie(req, 'sessao'));
  if (!sessao) throw new AppError(401, 'SEM_SESSAO', 'Entre de novo para continuar.');
  req.usuario = sessao.usuario;
  next();
}

// Usar depois de `exigirSessao`.
function exigirPapel(...papeis) {
  return (req, res, next) => {
    if (papeis.includes(req.usuario.papel)) return next();
    return next(new AppError(403, 'SEM_PERMISSAO', 'Você não tem permissão para fazer isso.'));
  };
}

module.exports = { exigirPapel, exigirSessao };
