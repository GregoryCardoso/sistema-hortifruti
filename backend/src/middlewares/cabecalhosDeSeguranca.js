const UM_ANO = 'max-age=31536000';

// O navegador não adivinha o tipo do arquivo, não conta a outro site de que tela a pessoa veio e não abre o sistema dentro de outra página.
function cabecalhosDeSeguranca(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "frame-ancestors 'none'",
  });
  // Só com https: em `http`, no próprio computador, o navegador passaria a recusar o endereço.
  if (req.secure) res.set('Strict-Transport-Security', UM_ANO);
  next();
}

module.exports = { cabecalhosDeSeguranca };
