const { Router } = require('express');
const controller = require('../controllers/pagamentoController');
const { exigirPapel } = require('../middlewares/sessao');

const router = Router();

router.get('/', exigirPapel('admin', 'funcionario'), controller.listarAReceber);

module.exports = router;
