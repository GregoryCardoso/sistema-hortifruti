const { Router } = require('express');
const controller = require('../controllers/sessaoController');
const { validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', controller.consultar);
router.post('/', validarCorpo(['telefone', 'senha']), controller.entrar);
router.delete('/', validarCorpo([]), controller.sair);

module.exports = router;
