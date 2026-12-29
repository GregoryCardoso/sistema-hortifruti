const { Router } = require('express');
const controller = require('../controllers/catalogoController');
const { exigirPapel } = require('../middlewares/sessao');

const router = Router();

router.get('/', exigirPapel('cliente'), controller.listar);
router.get('/unidades', exigirPapel('cliente', 'admin', 'funcionario'), controller.listarUnidades);

module.exports = router;
