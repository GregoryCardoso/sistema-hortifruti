const { Router } = require('express');
const controller = require('../controllers/vendaPedraController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const ITEM = {
  campos: ['quantidade', 'precoCentavos'],
  opcionais: ['produtoUnidadeId', 'nome', 'unidadeId'],
  tipos: { quantidade: 'quantidade', precoCentavos: 'inteiro' },
};
const FORMAS_E_ITENS = ['pixCentavos', 'dinheiroCentavos', 'cartaoCentavos', 'itens'];
const TIPOS = { pixCentavos: 'inteiro', dinheiroCentavos: 'inteiro', cartaoCentavos: 'inteiro', itens: ITEM };

const router = Router();

router.get('/', exigirPapel('admin', 'funcionario'), validarConsulta(['data']), controller.listar);
router.post(
  '/',
  exigirPapel('admin', 'funcionario'),
  validarCorpo(['id', 'pessoaId', 'haSegundos'], { opcionais: FORMAS_E_ITENS, tipos: { haSegundos: 'inteiro', ...TIPOS } }),
  controller.registrar
);
router.post('/:id/anular', exigirPapel('admin'), validarCorpo(['motivo']), controller.anular);
router.post('/:id/corrigir', exigirPapel('admin'), validarCorpo(['id', 'pessoaId'], { opcionais: FORMAS_E_ITENS, tipos: TIPOS }), controller.corrigir);

module.exports = router;
