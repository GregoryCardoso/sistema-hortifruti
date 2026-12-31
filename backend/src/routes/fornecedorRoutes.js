const { Router } = require('express');
const controller = require('../controllers/fornecedorController');
const pagamentoController = require('../controllers/pagamentoFornecedorController');
const perfilController = require('../controllers/perfilController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const OPCIONAIS = ['telefone', 'documento'];

const router = Router();

router.get('/', exigirPapel('admin'), controller.listar);
router.post('/', exigirPapel('admin'), validarCorpo(['nome'], { opcionais: OPCIONAIS }), controller.criar);
router.get('/:id', exigirPapel('admin'), controller.buscar);
router.put('/:id', exigirPapel('admin'), validarCorpo(['nome', 'versao'], { opcionais: OPCIONAIS, tipos: { versao: 'inteiro' } }), controller.alterar);
router.patch('/:id', exigirPapel('admin'), validarCorpo(['ativo'], { tipos: { ativo: 'booleano' } }), controller.mudarAtivo);

router.get('/:id/pessoas', exigirPapel('admin'), perfilController.listarDoFornecedor);
router.get('/:id/conta', exigirPapel('admin'), validarConsulta(['mes']), pagamentoController.verConta);
router.post(
  '/:id/pagamentos',
  exigirPapel('admin'),
  validarCorpo(['id', 'valorCentavos', 'metodo', 'pagoEm'], { tipos: { valorCentavos: 'inteiro' } }),
  pagamentoController.pagar
);
router.post('/:id/pagamentos/:pagamentoId/estornar', exigirPapel('admin'), validarCorpo(['motivo']), pagamentoController.estornar);

module.exports = router;
