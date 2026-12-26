const { Router } = require('express');
const controller = require('../controllers/healthController');
const { publica } = require('../middlewares/sessao');

const router = Router();

router.get('/', publica, controller.get);

module.exports = router;
