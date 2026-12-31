const { Router } = require('express');
const controller = require('../controllers/entregaController');
const { exigirPapel } = require('../middlewares/sessao');
const { receberFotoDaEntrega } = require('../middlewares/receberJpeg');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', exigirPapel('admin', 'funcionario'), controller.ver);
router.get('/:id', exigirPapel('admin', 'funcionario'), controller.buscar);
router.post('/sair', exigirPapel('admin', 'funcionario'), validarCorpo(['notas'], { tipos: { notas: 'textos' } }), controller.sair);
router.put('/:id/fotos/:fotoId', exigirPapel('admin', 'funcionario'), validarConsulta(['pessoaId', 'haSegundos', 'marca']), receberFotoDaEntrega, controller.concluir);

module.exports = router;
