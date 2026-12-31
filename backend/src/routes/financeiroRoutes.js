const { Router } = require('express');
const exportacaoController = require('../controllers/exportacaoController');
const financeiroController = require('../controllers/financeiroController');
const controller = require('../controllers/lancamentoController');
const { exigirPapel } = require('../middlewares/sessao');
const { receberComprovante } = require('../middlewares/receberJpeg');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();
// Uma forma só por vez: `periodo`, `mes` ou `inicio` com `fim`.
const PERIODO = ['periodo', 'mes', 'inicio', 'fim'];

router.get('/resumo', exigirPapel('admin'), validarConsulta(PERIODO), financeiroController.verResumo);
router.get('/a-receber', exigirPapel('admin'), validarConsulta([]), financeiroController.listarAReceber);
router.get('/a-pagar', exigirPapel('admin'), validarConsulta([]), financeiroController.listarAPagar);
router.get('/recebido', exigirPapel('admin'), validarConsulta(PERIODO), financeiroController.verRecebidoPorPessoa);
router.get('/mais-vendidos', exigirPapel('admin'), validarConsulta([...PERIODO, 'origem']), financeiroController.verMaisVendidos);
router.get('/opcoes', exigirPapel('admin'), controller.verOpcoes);
router.get('/lancamentos', exigirPapel('admin'), validarConsulta(['mes']), controller.listar);
router.get('/lancamentos/:id', exigirPapel('admin'), controller.buscar);
router.post(
  '/lancamentos',
  exigirPapel('admin'),
  validarCorpo(['id', 'tipo', 'categoriaId', 'valorCentavos', 'data'], { opcionais: ['descricao', 'pagoEm', 'metodo', 'socioId'], tipos: { valorCentavos: 'inteiro' } }),
  controller.lancar
);
router.post('/lancamentos/:id/pagar', exigirPapel('admin'), validarCorpo(['pagoEm'], { opcionais: ['metodo'] }), controller.pagar);
router.post('/lancamentos/:id/anular', exigirPapel('admin'), validarCorpo(['motivo']), controller.anular);
router.put('/lancamentos/:id/comprovante', exigirPapel('admin'), validarConsulta([]), receberComprovante, controller.guardarComprovante);
router.get('/exportar', exigirPapel('admin'), validarConsulta(['mes']), exportacaoController.exportar);

module.exports = router;
