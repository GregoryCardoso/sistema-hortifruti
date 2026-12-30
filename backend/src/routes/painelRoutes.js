const { Router } = require('express');
const controller = require('../controllers/painelController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', exigirPapel('funcionario'), validarConsulta(['data']), controller.ver);
router.get('/pedidos', exigirPapel('admin'), validarConsulta(['data']), controller.verPedidos);
router.get('/pedidos/por-produto', exigirPapel('admin'), validarConsulta(['data']), controller.somarPorProduto);
router.get('/notas/:id', exigirPapel('funcionario'), controller.buscarNota);

module.exports = router;
