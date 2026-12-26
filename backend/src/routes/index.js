const { Router } = require('express');
const { exigirSessao } = require('../middlewares/sessao');
const conviteRoutes = require('./conviteRoutes');
const healthRoutes = require('./healthRoutes');
const perfilRoutes = require('./perfilRoutes');
const sessaoRoutes = require('./sessaoRoutes');

const router = Router();

// Públicas.
router.use('/health', healthRoutes);
router.use('/sessao', sessaoRoutes);
router.use('/convites', conviteRoutes.publicas);

// Todo o resto exige sessão, escrito na própria linha.
router.use('/convites', exigirSessao, conviteRoutes.protegidas);
router.use('/perfis', exigirSessao, perfilRoutes);

module.exports = router;
