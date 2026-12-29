const itemDigitadoService = require('../services/itemDigitadoService');

async function listar(req, res) {
  const itens = await itemDigitadoService.listar(req.app.locals, req.usuario.id);
  res.json({ success: true, data: { itens } });
}

// Quem resolve vem da sessão.
const resolver = (forma) => async (req, res) => {
  const item = await forma(req.app.locals, req.usuario.id, req.params.id, req.body);
  res.json({ success: true, data: { item } });
};

module.exports = {
  listar,
  ligar: resolver(itemDigitadoService.ligar),
  cadastrar: resolver(itemDigitadoService.cadastrar),
  aceitar: resolver(itemDigitadoService.aceitar),
  recusar: resolver(itemDigitadoService.recusar),
};
