const { Router } = require('express');
const controller = require('../controllers/conviteController');
const { exigirPapel, publica } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

// Quem recebeu o link ainda não tem sessão.
router.post('/abrir', publica, validarCorpo(['token']), controller.abrir);
router.post('/usar', publica, validarCorpo(['token', 'senha']), controller.usar);
router.post(
  '/',
  exigirPapel('admin'),
  validarCorpo(['nome', 'telefone', 'papel'], { opcionais: ['clienteId', 'fornecedorId'] }),
  controller.gerar
);

module.exports = router;
