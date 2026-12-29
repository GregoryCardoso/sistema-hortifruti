const { Router } = require('express');
const controller = require('../controllers/coletaController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const MARCACAO = { tipos: { coletado: 'quantidadeOuZero', visto: 'quantidadeOuZero' } };

const router = Router();

router.get('/', exigirPapel('admin', 'funcionario'), validarConsulta(['data']), controller.ver);
router.put('/produtos/:id', exigirPapel('admin', 'funcionario'), validarCorpo(['data', 'coletado', 'visto'], MARCACAO), controller.marcarProduto);
router.put('/itens/:id', exigirPapel('admin', 'funcionario'), validarCorpo(['coletado', 'visto'], MARCACAO), controller.marcarItem);

module.exports = router;
