const { Router } = require('express');
const controller = require('../controllers/minhasEntregasController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta } = require('../middlewares/validarCorpo');

// A única rota do fornecedor. O dono vê a conta em `/fornecedores/:id/conta`, com autores e motivos: as respostas nunca se misturam.
const router = Router();

router.get('/', exigirPapel('fornecedor'), validarConsulta(['mes']), controller.ver);

module.exports = router;
