const { Router } = require('express');
const controller = require('../controllers/unidadeController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', exigirPapel('admin'), controller.listar);
router.post('/', exigirPapel('admin'), validarCorpo(['nome']), controller.criar);
router.patch(
  '/:id',
  exigirPapel('admin'),
  validarCorpo([], { opcionais: ['nome', 'ativo'], tipos: { ativo: 'booleano' } }),
  controller.alterar
);

module.exports = router;
