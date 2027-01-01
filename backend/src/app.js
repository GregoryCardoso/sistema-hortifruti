const path = require('path');
const express = require('express');
const routes = require('./routes');
const { criarTentativas } = require('./lib/tentativas');
const { cabecalhosDeSeguranca } = require('./middlewares/cabecalhosDeSeguranca');
const { conferirOrigem } = require('./middlewares/conferirOrigem');
const { createStaticFrontend } = require('./middlewares/staticFrontend');
const { errorHandler, notFoundHandler } = require('./middlewares/errorHandler');

const DEFAULT_STATIC_DIR = path.join(__dirname, '..', '..', 'frontend', 'out');

function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

// `now` é o relógio, `pool` é o do pg, `fotos` guarda as fotos (lib/fotosLocais.js) e `staticDir` é a pasta do front exportado.
// Os testes trocam todos.
function createApp({ now = () => new Date(), pool, fotos, staticDir = DEFAULT_STATIC_DIR } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Só aceita X-Forwarded-* de um proxy neste computador. Rever ao hospedar.
  app.set('trust proxy', 'loopback');
  // As tentativas de login ficam em memória, uma conta por aplicação.
  Object.assign(app.locals, { now, pool, fotos, staticDir, tentativas: criarTentativas() });

  // Antes de tudo, para toda resposta sair com eles, também as de erro.
  app.use(cabecalhosDeSeguranca);
  // Antes do express.json, para o erro de JSON inválido também sair com o cabeçalho.
  app.use('/api', noStore);
  app.use(express.json());
  // Antes de todas as rotas: nenhuma escrita escapa, nem de rota criada depois.
  app.use('/api', conferirOrigem, routes, notFoundHandler);
  app.use(createStaticFrontend({ dir: staticDir }));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
