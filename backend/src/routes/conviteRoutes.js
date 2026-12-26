const { Router } = require('express');
const controller = require('../controllers/conviteController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

// Quem recebeu o link ainda não tem sessão.
const publicas = Router();
publicas.post('/abrir', validarCorpo(['token']), controller.abrir);
publicas.post('/usar', validarCorpo(['token', 'senha']), controller.usar);

const protegidas = Router();
protegidas.post(
  '/',
  exigirPapel('admin'),
  validarCorpo(['nome', 'telefone', 'papel'], { opcionais: ['clienteId'] }),
  controller.gerar
);

module.exports = { protegidas, publicas };
