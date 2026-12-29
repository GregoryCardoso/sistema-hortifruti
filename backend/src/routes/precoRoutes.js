const { Router } = require('express');
const controller = require('../controllers/precoController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const PRECO = {
  campos: ['produtoUnidadeId', 'valorCentavos'], opcionais: ['vistoCentavos'], tipos: { valorCentavos: 'inteiro', vistoCentavos: 'inteiro' },
};

const router = Router();

router.get('/', exigirPapel('admin'), controller.listar);
router.post('/', exigirPapel('admin'), validarCorpo(['precos'], { tipos: { precos: PRECO } }), controller.lancar);
router.post('/itens/:id', exigirPapel('admin'), validarCorpo(['valorCentavos'], { tipos: { valorCentavos: 'inteiro' } }), controller.definirDoItem);

module.exports = router;
