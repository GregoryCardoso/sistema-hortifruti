const minhasNotasService = require('../services/minhasNotasService');

// De quem são as notas vem da sessão.
const quem = ({ usuario }) => ({ usuarioId: usuario.id, clienteId: usuario.clienteId });

async function listar(req, res) {
  res.json({ success: true, data: await minhasNotasService.listar(req.app.locals, quem(req), req.query) });
}

async function buscar(req, res) {
  res.json({ success: true, data: { nota: await minhasNotasService.buscar(req.app.locals, quem(req), req.params.id) } });
}

module.exports = { buscar, listar };
