const { AppError } = require('../errors/AppError');
const { lerCookie } = require('../lib/cookies');
const { PAPEIS } = require('../lib/papeis');
const sessaoService = require('../services/sessaoService');

// Toda rota começa por `exigirPapel` ou `publica`. A propriedade `acesso` é lida pelo rotas.test.js, que falha se faltar.

// Confere sessão e papel. Rota de vários papéis escreve cada um, nunca `...PAPEIS`: o papel novo entraria junto.
// Consulta o banco em toda chamada: quem foi desativado perde o acesso na hora. Só lê, nunca renova.
function exigirPapel(...papeis) {
  if (papeis.length === 0 || papeis.some((papel) => !PAPEIS.includes(papel))) {
    throw new Error(`exigirPapel precisa de papéis que existem. Recebeu: ${papeis.join(', ') || 'nenhum'}.`);
  }
  async function conferirPapel(req, res, next) {
    const { pool, now } = req.app.locals;
    const sessao = await sessaoService.buscarSessao({ pool, now }, lerCookie(req, 'sessao'));
    if (!sessao) throw new AppError(401, 'SEM_SESSAO', 'Entre de novo para continuar.');
    if (!papeis.includes(sessao.usuario.papel)) {
      throw new AppError(403, 'SEM_PERMISSAO', 'Você não tem permissão para fazer isso.');
    }
    req.usuario = sessao.usuario;
    req.sessaoId = sessao.sessaoId;
    next();
  }
  conferirPapel.acesso = papeis;
  return conferirPapel;
}

// Rota que funciona sem login.
function publica(req, res, next) {
  next();
}
publica.acesso = 'publica';

module.exports = { exigirPapel, publica };
