const { Router } = require('express');
const controller = require('../controllers/fornecedorController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const OPCIONAIS = ['telefone', 'documento'];

const router = Router();

router.get('/', exigirPapel('admin'), controller.listar);
router.post('/', exigirPapel('admin'), validarCorpo(['nome'], { opcionais: OPCIONAIS }), controller.criar);
router.get('/:id', exigirPapel('admin'), controller.buscar);
router.put('/:id', exigirPapel('admin'), validarCorpo(['nome', 'versao'], { opcionais: OPCIONAIS, tipos: { versao: 'inteiro' } }), controller.alterar);
router.patch('/:id', exigirPapel('admin'), validarCorpo(['ativo'], { tipos: { ativo: 'booleano' } }), controller.mudarAtivo);

module.exports = router;
