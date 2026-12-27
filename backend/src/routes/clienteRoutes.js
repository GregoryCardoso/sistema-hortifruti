const { Router } = require('express');
const controller = require('../controllers/clienteController');
const enderecoController = require('../controllers/enderecoController');
const perfilController = require('../controllers/perfilController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const CLIENTE = ['nome', 'telefone'];
const ENDERECO = ['descricao'];
const VERSAO = { versao: 'inteiro' };
const validarAtivo = validarCorpo(['ativo'], { tipos: { ativo: 'booleano' } });

const router = Router();

router.get('/', exigirPapel('admin'), controller.listar);
router.post('/', exigirPapel('admin'), validarCorpo(CLIENTE, { opcionais: ['documento'] }), controller.criar);
router.get('/:id', exigirPapel('admin'), controller.buscar);
router.put('/:id', exigirPapel('admin'), validarCorpo([...CLIENTE, 'versao'], { opcionais: ['documento'], tipos: VERSAO }), controller.alterar);
router.patch('/:id', exigirPapel('admin'), validarAtivo, controller.mudarAtivo);
router.get('/:id/pessoas', exigirPapel('admin'), perfilController.listarDoCliente);
router.post('/:id/enderecos', exigirPapel('admin'), validarCorpo(ENDERECO, { opcionais: ['referencia'] }), enderecoController.criar);
router.put(
  '/:id/enderecos/:enderecoId',
  exigirPapel('admin'),
  validarCorpo([...ENDERECO, 'versao'], { opcionais: ['referencia'], tipos: VERSAO }),
  enderecoController.alterar
);
router.patch('/:id/enderecos/:enderecoId', exigirPapel('admin'), validarAtivo, enderecoController.mudarAtivo);

module.exports = router;
