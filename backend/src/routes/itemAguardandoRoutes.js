const { Router } = require('express');
const controller = require('../controllers/itemAguardandoController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const COM_VERSAO = { tipos: { versao: 'inteiro' } };

const router = Router();

router.get('/', exigirPapel('admin'), controller.listar);
router.post('/:id/ligar', exigirPapel('admin'), validarCorpo(['versao', 'produtoId'], COM_VERSAO), controller.ligar);
router.post('/:id/cadastrar', exigirPapel('admin'), validarCorpo(['versao', 'nome'], COM_VERSAO), controller.cadastrar);
router.post('/:id/aceitar', exigirPapel('admin'), validarCorpo(['versao'], COM_VERSAO), controller.aceitar);
router.post('/:id/recusar', exigirPapel('admin'), validarCorpo(['versao', 'motivo'], COM_VERSAO), controller.recusar);

module.exports = router;
