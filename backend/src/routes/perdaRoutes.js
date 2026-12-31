const { Router } = require('express');
const controller = require('../controllers/perdaController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', exigirPapel('admin'), controller.listar);
router.post(
  '/',
  exigirPapel('admin'),
  validarCorpo(['id', 'quantidade'], { opcionais: ['motivo', 'produtoUnidadeId', 'nome', 'unidadeId'], tipos: { quantidade: 'quantidade' } }),
  controller.lancar
);
router.post('/:id/anular', exigirPapel('admin'), validarCorpo(['motivo']), controller.anular);

module.exports = router;
