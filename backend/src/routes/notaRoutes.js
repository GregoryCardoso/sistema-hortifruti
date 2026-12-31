const { Router } = require('express');
const controller = require('../controllers/notaController');
const { exigirPapel } = require('../middlewares/sessao');
const { validarConsulta, validarCorpo } = require('../middlewares/validarCorpo');

const EDICAO = {
  opcionais: ['precoCentavos', 'precoVistoCentavos'],
  tipos: { quantidade: 'quantidadeOuZero', quantidadeVista: 'quantidadeOuZero', precoCentavos: 'inteiro', precoVistoCentavos: 'inteiro' },
};

const router = Router();

router.get('/', exigirPapel('admin'), validarConsulta(['status', 'data', 'clienteId', 'numero', 'pagamento']), controller.listar);
router.get('/:id', exigirPapel('admin'), controller.buscar);
router.get('/:id/outras', exigirPapel('admin'), validarConsulta(['data']), controller.listarOutras);
router.put('/itens/:id', exigirPapel('admin'), validarCorpo(['quantidade', 'quantidadeVista', 'motivo'], EDICAO), controller.editarItem);
router.put('/pedidos/:id', exigirPapel('admin'), validarCorpo(['versao'], { opcionais: ['observacao'], tipos: { versao: 'inteiro' } }), controller.alterarPedido);
router.post('/pedidos/:id/cancelar', exigirPapel('admin'), validarCorpo(['versao', 'motivo'], { tipos: { versao: 'inteiro' } }), controller.cancelarPedido);
router.post('/:id/confirmar', exigirPapel('admin'), validarCorpo(['marca'], { opcionais: ['dataEntrega', 'outrasVistas'], tipos: { outrasVistas: 'textos' } }), controller.confirmar);
router.post('/:id/reabrir', exigirPapel('admin'), validarCorpo([]), controller.reabrir);
router.post('/:id/cancelar', exigirPapel('admin'), validarCorpo(['marca', 'motivo']), controller.cancelar);

module.exports = router;
