const notaService = require('../services/notaService');

async function listar(req, res) {
  res.json({ success: true, data: await notaService.listar(req.app.locals, req.usuario.id, req.query) });
}

async function listarOutras(req, res) {
  res.json({ success: true, data: await notaService.listarOutras(req.app.locals, req.usuario.id, req.params.id, req.query) });
}

// Quem muda vem da sessão. Toda ação devolve a nota como ficou.
const responderNota = (acao) => async (req, res) => {
  const nota = await acao(req.app.locals, req.usuario.id, req.params.id, req.body);
  res.json({ success: true, data: { nota } });
};

module.exports = {
  listar,
  listarOutras,
  buscar: responderNota(notaService.buscar),
  alterarPedido: responderNota(notaService.alterarPedido),
  cancelarPedido: responderNota(notaService.cancelarPedido),
  editarItem: responderNota(notaService.editarItem),
  confirmar: responderNota(notaService.confirmar),
  reabrir: responderNota(notaService.reabrir),
  cancelar: responderNota(notaService.cancelar),
};
