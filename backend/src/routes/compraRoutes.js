const { Router } = require('express');
const controller = require('../controllers/compraController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const PRECO = {
  campos: ['lancamentoId', 'precoCentavos'], opcionais: ['vistoCentavos'], tipos: { precoCentavos: 'inteiro', vistoCentavos: 'inteiro' },
};

const router = Router();

router.get('/', exigirPapel('admin'), validarConsulta(['data']), controller.ver);
router.post('/precos', exigirPapel('admin'), validarCorpo(['precos'], { tipos: { precos: PRECO } }), controller.definirPrecos);

module.exports = router;
