const { Router } = require('express');
const controller = require('../controllers/perdaController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

// O mesmo corpo para lançar e corrigir.
const validarPerda = validarCorpo(['id', 'quantidade'], { opcionais: ['motivo', 'produtoUnidadeId', 'nome', 'unidadeId'], tipos: { quantidade: 'quantidade' } });

const router = Router();

router.get('/', exigirPapel('admin'), controller.listar);
router.post('/', exigirPapel('admin'), validarPerda, controller.lancar);
router.post('/:id/anular', exigirPapel('admin'), validarCorpo(['motivo']), controller.anular);
router.post('/:id/corrigir', exigirPapel('admin'), validarPerda, controller.corrigir);

module.exports = router;
