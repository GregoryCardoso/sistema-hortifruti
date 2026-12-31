const { Router } = require('express');
const controller = require('../controllers/configuracaoController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', exigirPapel('admin'), controller.buscar);
router.put(
  '/',
  exigirPapel('admin'),
  validarCorpo(['limiteDiasAntes', 'limiteHora', 'versao'], { tipos: { limiteDiasAntes: 'inteiro', versao: 'inteiro' } }),
  controller.alterar
);

module.exports = router;
