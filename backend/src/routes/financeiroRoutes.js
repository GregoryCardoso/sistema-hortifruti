const { Router } = require('express');
const controller = require('../controllers/lancamentoController');
const { exigirPapel } = require('../middlewares/sessao');
const { receberComprovante } = require('../middlewares/receberJpeg');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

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

module.exports = router;
