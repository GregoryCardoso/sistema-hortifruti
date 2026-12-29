const { Router } = require('express');
const controller = require('../controllers/pedidoController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const ITEM = { campos: ['produtoUnidadeId', 'quantidade'], opcionais: ['precoCentavos'], tipos: { quantidade: 'quantidade', precoCentavos: 'inteiro' } };

const router = Router();

router.get('/', exigirPapel('cliente'), controller.listar);
router.post(
  '/',
  exigirPapel('cliente'),
  validarCorpo(['id', 'dataEntrega', 'enderecoId', 'itens'], { opcionais: ['observacao'], tipos: { itens: ITEM } }),
  controller.criar
);
router.get('/:id', exigirPapel('cliente'), controller.buscar);

module.exports = router;
