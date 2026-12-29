const { Router } = require('express');
const controller = require('../controllers/pedidoController');
const { exigirPapel } = require('../middlewares/sessao');

const router = Router();

router.get('/', exigirPapel('cliente'), controller.opcoesDeEntrega);

module.exports = router;
