const { Router } = require('express');
const controller = require('../controllers/pedidoController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const ITEM = { campos: ['produtoUnidadeId', 'quantidade'], opcionais: ['precoCentavos'], tipos: { quantidade: 'quantidade', precoCentavos: 'inteiro' } };
const ITEM_DIGITADO = { campos: ['nome', 'unidadeId', 'quantidade'], opcionais: ['observacao'], tipos: { quantidade: 'quantidade' } };
const ITEM_ALTERADO = { campos: ['id', 'quantidade'], tipos: { quantidade: 'quantidade' } };

const router = Router();

router.get('/', exigirPapel('cliente'), controller.listar);
router.post(
  '/',
  exigirPapel('cliente'),
  validarCorpo(['id', 'dataEntrega', 'enderecoId', 'itens'], { opcionais: ['observacao', 'itensDigitados'], tipos: { itens: ITEM, itensDigitados: ITEM_DIGITADO } }),
  controller.criar
);
router.get('/:id', exigirPapel('cliente'), controller.buscar);
router.put(
  '/:id',
  exigirPapel('cliente'),
  validarCorpo(['versao', 'itens'], { opcionais: ['observacao'], tipos: { versao: 'inteiro', itens: ITEM_ALTERADO } }),
  controller.alterar
);
router.post('/:id/cancelar', exigirPapel('cliente'), validarCorpo([]), controller.cancelar);

module.exports = router;
