const { Router } = require('express');
const controller = require('../controllers/pagamentoController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const NOTA = { campos: ['id', 'saldoVistoCentavos'], tipos: { saldoVistoCentavos: 'inteiro' } };

const router = Router();

router.get('/', exigirPapel('admin', 'funcionario'), validarConsulta(['data']), controller.listar);
router.post(
  '/',
  exigirPapel('admin', 'funcionario'),
  validarCorpo(['id', 'clienteId', 'valorCentavos', 'metodo', 'notas'], { tipos: { valorCentavos: 'inteiro', notas: NOTA } }),
  controller.registrar
);
router.post(
  '/credito',
  exigirPapel('admin'),
  validarCorpo(['id', 'clienteId', 'creditoVistoCentavos', 'notas'], { tipos: { creditoVistoCentavos: 'inteiro', notas: NOTA } }),
  controller.usarCredito
);
router.get('/:id', exigirPapel('admin'), controller.buscar);
router.post('/:id/estornar', exigirPapel('admin'), validarCorpo(['motivo', 'aplicacoesVistas'], { tipos: { aplicacoesVistas: 'textos' } }), controller.estornar);

module.exports = router;
