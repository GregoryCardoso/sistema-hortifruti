const { Router } = require('express');
const controller = require('../controllers/entregaController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', exigirPapel('admin', 'funcionario'), controller.ver);
router.get('/:id', exigirPapel('admin', 'funcionario'), controller.buscar);
router.post('/sair', exigirPapel('admin', 'funcionario'), validarCorpo(['notas'], { tipos: { notas: 'textos' } }), controller.sair);

module.exports = router;
