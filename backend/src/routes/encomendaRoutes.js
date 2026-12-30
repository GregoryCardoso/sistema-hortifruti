const { Router } = require('express');
const controller = require('../controllers/encomendaController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', exigirPapel('admin'), validarConsulta(['situacao']), controller.listar);
router.get('/:id', exigirPapel('admin'), controller.buscar);
router.post(
  '/',
  exigirPapel('admin'),
  validarCorpo(['id', 'fornecedorId', 'quantidade'], {
    opcionais: ['produtoUnidadeId', 'nome', 'unidadeId', 'precoCentavos'],
    tipos: { quantidade: 'quantidade', precoCentavos: 'inteiro' },
  }),
  controller.criar
);
router.post(
  '/:id/preco',
  exigirPapel('admin'),
  validarCorpo(['precoCentavos'], { opcionais: ['vistoCentavos'], tipos: { precoCentavos: 'inteiro', vistoCentavos: 'inteiro' } }),
  controller.definirPreco
);
router.post('/:id/cancelar', exigirPapel('admin'), validarCorpo(['motivo']), controller.cancelar);

module.exports = router;
