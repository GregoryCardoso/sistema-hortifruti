const { Router } = require('express');
const controller = require('../controllers/vendaPedraController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const ITEM = {
  campos: ['quantidade', 'precoCentavos'],
  opcionais: ['produtoUnidadeId', 'nome', 'unidadeId'],
  tipos: { quantidade: 'quantidade', precoCentavos: 'inteiro' },
};

const router = Router();

router.get('/', exigirPapel('admin', 'funcionario'), validarConsulta(['data']), controller.listar);
router.post(
  '/',
  exigirPapel('admin', 'funcionario'),
  validarCorpo(['id', 'pessoaId', 'haSegundos'], {
    opcionais: ['pixCentavos', 'dinheiroCentavos', 'cartaoCentavos', 'itens'],
    tipos: { haSegundos: 'inteiro', pixCentavos: 'inteiro', dinheiroCentavos: 'inteiro', cartaoCentavos: 'inteiro', itens: ITEM },
  }),
  controller.registrar
);
router.post('/:id/anular', exigirPapel('admin'), validarCorpo(['motivo']), controller.anular);

module.exports = router;
