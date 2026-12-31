const { Router } = require('express');
const controller = require('../controllers/minhasNotasController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta } = require('../middlewares/validarCorpo');

// As notas do próprio cliente. `/notas` é do admin, com autores: as respostas nunca se misturam.
const router = Router();

router.get('/', exigirPapel('cliente'), validarConsulta(['situacao', 'depoisDe']), controller.listar);
router.get('/:id', exigirPapel('cliente'), controller.buscar);

module.exports = router;
