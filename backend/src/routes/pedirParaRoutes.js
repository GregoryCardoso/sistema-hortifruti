const { Router } = require('express');
const controller = require('../controllers/pedirParaController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarPedido } = require('./pedidoRoutes');

const router = Router();

router.get('/', exigirPapel('admin', 'funcionario'), controller.listarClientes);
router.get('/:clienteId/catalogo', exigirPapel('admin', 'funcionario'), controller.verCatalogo);
router.get('/:clienteId/opcoes-de-entrega', exigirPapel('admin', 'funcionario'), controller.opcoesDeEntrega);
router.post('/:clienteId/pedidos', exigirPapel('admin', 'funcionario'), validarPedido, controller.criar);

module.exports = router;
