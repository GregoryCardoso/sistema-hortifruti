const { Router } = require('express');
const conviteController = require('../controllers/conviteController');
const controller = require('../controllers/perfilController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const router = Router();

router.get('/', exigirPapel('admin'), controller.listarEquipe);
router.get('/:id', exigirPapel('admin'), controller.buscar);
router.put(
  '/:id',
  exigirPapel('admin'),
  validarCorpo(['nome', 'telefone', 'versao'], { opcionais: ['papel'], tipos: { versao: 'inteiro' } }),
  controller.alterar
);
router.patch('/:id', exigirPapel('admin'), validarCorpo(['ativo'], { tipos: { ativo: 'booleano' } }), controller.mudarAtivo);
router.post('/:id/convite', exigirPapel('admin'), validarCorpo([]), conviteController.gerarNovoLink);

module.exports = router;
