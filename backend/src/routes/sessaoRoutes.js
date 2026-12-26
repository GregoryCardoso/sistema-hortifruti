const { Router } = require('express');
const controller = require('../controllers/sessaoController');
const { publica } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', publica, controller.consultar);
router.post('/', publica, validarCorpo(['telefone', 'senha']), controller.entrar);
router.delete('/', publica, validarCorpo([]), controller.sair);

module.exports = router;
