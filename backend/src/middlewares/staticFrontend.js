const fs = require('fs');
const path = require('path');
const express = require('express');
const { ValidationError } = require('../errors/AppError');

const NOT_FOUND_PAGE = '404.html';

const MISSING_BUILD_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pedidos</title>
</head>
<body style="font:1.125rem/1.5 sans-serif;max-width:36rem;margin:3rem auto;padding:0 1rem">
<h1>As telas ainda não foram montadas</h1>
<p>Na pasta do projeto, rode <strong>npm run build</strong> e abra esta página de novo.</p>
</body>
</html>`;

function isWellFormed(urlPath) {
  try {
    decodeURIComponent(urlPath);
    return true;
  } catch {
    return false;
  }
}

// Serve o front exportado. Entra depois das rotas de /api.
function createStaticFrontend({ dir }) {
  const router = express.Router();

  const serveFile = express.static(dir, {
    setHeaders(res, filePath) {
      const file = path.relative(dir, filePath).split(path.sep).join('/');
      if (file.startsWith('_next/static/')) {
        // O nome desses arquivos muda junto com o conteúdo.
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (file.endsWith('.html') || file === 'sw.js' || file === 'manifest.webmanifest') {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  });

  function sendNotFoundPage(req, res, next) {
    res.status(404).setHeader('Cache-Control', 'no-cache');
    res.sendFile(NOT_FOUND_PAGE, { root: dir, acceptRanges: false }, (err) => {
      if (err && !res.headersSent) next(err);
    });
  }

  router.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next('router');
    // O express.static trataria endereço malformado como página que não existe.
    if (!isWellFormed(req.path)) {
      return next(new ValidationError('REQUISICAO_INVALIDA', 'Não foi possível entender o pedido enviado.'));
    }
    if (!fs.existsSync(path.join(dir, 'index.html'))) {
      return res.status(503).set('Cache-Control', 'no-store').type('html').send(MISSING_BUILD_HTML);
    }
    return next();
  });
  router.use(serveFile, sendNotFoundPage);

  return router;
}

module.exports = { createStaticFrontend };
