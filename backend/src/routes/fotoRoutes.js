const { Router } = require('express');
const controller = require('../controllers/fotoController');
const { publica } = require('../middlewares/sessao');

const router = Router();

// A foto do catálogo não tem dado de ninguém, e o nome é aleatório.
router.get('/produtos/:arquivo', publica, controller.verDoProduto);

module.exports = router;
