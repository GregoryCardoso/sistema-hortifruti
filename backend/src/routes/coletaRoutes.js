const { Router } = require('express');
const controller = require('../controllers/coletaController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', exigirPapel('admin', 'funcionario'), validarConsulta(['data']), controller.ver);
router.get('/opcoes', exigirPapel('admin', 'funcionario'), controller.opcoes);
router.post(
  '/lancamentos',
  exigirPapel('admin', 'funcionario'),
  validarCorpo(['id', 'pessoaId', 'fornecedorId', 'quantidade', 'haSegundos'], {
    opcionais: ['produtoUnidadeId', 'nome', 'unidadeId', 'precoCentavos'],
    tipos: { quantidade: 'quantidade', haSegundos: 'inteiro', precoCentavos: 'inteiro' },
  }),
  controller.lancar
);
router.post('/lancamentos/:id/anular', exigirPapel('admin', 'funcionario'), validarCorpo(['motivo'], { opcionais: ['pessoaId'] }), controller.anular);
router.post(
  '/lancamentos/:id/corrigir',
  exigirPapel('admin', 'funcionario'),
  validarCorpo(['id', 'pessoaId', 'fornecedorId', 'quantidade'], { opcionais: ['produtoUnidadeId', 'nome', 'unidadeId'], tipos: { quantidade: 'quantidade' } }),
  controller.corrigir
);

module.exports = router;
