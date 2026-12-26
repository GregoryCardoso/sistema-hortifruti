const { AppError } = require('../errors/AppError');
const { ehLocal } = require('../lib/cookies');

const SO_LEITURA = ['GET', 'HEAD', 'OPTIONS'];

// Escrita só vale vinda da própria tela. Fora deste computador, só com https: sem ele, o cookie da sessão não funciona.
function conferirOrigem(req, res, next) {
  if (SO_LEITURA.includes(req.method)) return next();
  const mesmaOrigem = req.get('Origin') === `${req.protocol}://${req.host}`;
  if (mesmaOrigem && (req.secure || ehLocal(req))) return next();
  return next(new AppError(403, 'ORIGEM_RECUSADA', 'Abra o sistema pelo endereço certo e tente de novo.'));
}

module.exports = { conferirOrigem };
