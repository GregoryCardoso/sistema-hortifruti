const { Router } = require('express');
const controller = require('../controllers/conviteController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.post('/:id/convite', exigirPapel('admin'), validarCorpo([]), controller.gerarNovoLink);

module.exports = router;
