const { Router } = require('express');
const controller = require('../controllers/produtoController');
const fotoController = require('../controllers/fotoController');
const { receberJpeg } = require('../middlewares/receberJpeg');
const { exigirPapel } = require('../middlewares/sessao');
const { validarCorpo } = require('../middlewares/validarCorpo');

const CAMPOS = ['nome', 'disponivel', 'unidades'];
const OPCIONAIS = ['categoria'];
const TIPOS = {
  disponivel: 'booleano',
  versao: 'inteiro',
  unidades: { campos: ['unidadeId', 'principal'], opcionais: ['conteudo'], tipos: { principal: 'booleano' } },
};

const router = Router();

router.get('/', exigirPapel('admin'), controller.listar);
router.post('/', exigirPapel('admin'), validarCorpo(CAMPOS, { opcionais: OPCIONAIS, tipos: TIPOS }), controller.criar);
router.get('/:id', exigirPapel('admin'), controller.buscar);
router.put('/:id', exigirPapel('admin'), validarCorpo([...CAMPOS, 'versao'], { opcionais: OPCIONAIS, tipos: TIPOS }), controller.alterar);
router.patch('/:id', exigirPapel('admin'), validarCorpo(['ativo'], { tipos: { ativo: 'booleano' } }), controller.mudarAtivo);
router.put('/:id/foto', exigirPapel('admin'), receberJpeg, fotoController.gravarDoProduto);
router.delete('/:id/foto', exigirPapel('admin'), validarCorpo([]), fotoController.tirarDoProduto);

module.exports = router;
