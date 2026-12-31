const { Router } = require('express');
const controller = require('../controllers/estoqueController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', exigirPapel('admin'), controller.ver);
router.get('/notas/:id', exigirPapel('admin'), controller.verFaltaNaNota);
router.post(
  '/contagens',
  exigirPapel('admin'),
  validarCorpo(['id', 'quantidade'], { opcionais: ['produtoUnidadeId', 'nome', 'unidadeId'], tipos: { quantidade: 'quantidadeOuZero' } }),
  controller.contar
);

module.exports = router;
