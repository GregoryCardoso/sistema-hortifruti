const path = require('path');
const express = require('express');
const routes = require('./routes');
const { createStaticFrontend } = require('./middlewares/staticFrontend');
const { errorHandler, notFoundHandler } = require('./middlewares/errorHandler');

const DEFAULT_STATIC_DIR = path.join(__dirname, '..', '..', 'frontend', 'out');

function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

// `now` é o relógio, `pool` é o do pg e `staticDir` é a pasta do front exportado. Os testes trocam os três.
function createApp({ now = () => new Date(), pool, staticDir = DEFAULT_STATIC_DIR } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Só aceita X-Forwarded-* de um proxy neste computador. Rever ao hospedar.
  app.set('trust proxy', 'loopback');
  Object.assign(app.locals, { now, pool, staticDir });

  // Antes do express.json, para o erro de JSON inválido também sair com o cabeçalho.
  app.use('/api', noStore);
  app.use(express.json());
  app.use('/api', routes, notFoundHandler);
  app.use(createStaticFrontend({ dir: staticDir }));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
