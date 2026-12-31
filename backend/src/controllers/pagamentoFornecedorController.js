const pagamentoFornecedorService = require('../services/pagamentoFornecedorService');

async function verConta(req, res) {
  res.json({ success: true, data: await pagamentoFornecedorService.verConta(req.app.locals, req.usuario.id, req.params.id, req.query) });
}

// Quem lança e quem estorna vem da sessão.
async function pagar(req, res) {
  const data = await pagamentoFornecedorService.pagar(req.app.locals, req.usuario.id, req.params.id, req.body);
  res.status(data.repetido ? 200 : 201).json({ success: true, data });
}

async function estornar(req, res) {
  const pagamento = await pagamentoFornecedorService.estornar(req.app.locals, req.usuario.id, req.params, req.body);
  res.json({ success: true, data: { pagamento } });
}

module.exports = { estornar, pagar, verConta };
