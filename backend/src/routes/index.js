const { Router } = require('express');
const conviteRoutes = require('./conviteRoutes');
const healthRoutes = require('./healthRoutes');
const perfilRoutes = require('./perfilRoutes');
const sessaoRoutes = require('./sessaoRoutes');

// Toda rota da API passa por aqui. Quem pode usar cada uma é o primeiro da linha, no arquivo dela.
const ROTAS = [
  ['/health', healthRoutes],
  ['/sessao', sessaoRoutes],
  ['/convites', conviteRoutes],
  ['/perfis', perfilRoutes],
];

const router = Router();
for (const [caminho, rotas] of ROTAS) router.use(caminho, rotas);

module.exports = router;
module.exports.ROTAS = ROTAS;
