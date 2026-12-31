const { Router } = require('express');
const controller = require('../controllers/fotoController');
const { exigirPapel, publica } = require('../middlewares/sessao');

const router = Router();

// A foto do catálogo não tem dado de ninguém, e o nome é aleatório.
router.get('/produtos/:arquivo', publica, controller.verDoProduto);
// Só de nota que a pessoa pode ver.
router.get('/entregas/:fotoId', exigirPapel('admin', 'funcionario', 'cliente'), controller.verDaEntrega);
// O id é o do lançamento.
router.get('/comprovantes/:id', exigirPapel('admin'), controller.verDoComprovante);

module.exports = router;
