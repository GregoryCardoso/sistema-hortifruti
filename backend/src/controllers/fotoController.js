const comprovanteService = require('../services/comprovanteService');
const entregaService = require('../services/entregaService');
const fotoDoProdutoService = require('../services/fotoDoProdutoService');

// O nome do arquivo nunca se repete: trocar a foto troca o endereço.
const PARA_SEMPRE = 'public, max-age=31536000, immutable';

async function verDoProduto(req, res) {
  const bytes = await fotoDoProdutoService.ler(req.app.locals, req.params.arquivo);
  res.set({ 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': PARA_SEMPRE });
  res.send(bytes);
}

// Privada: `/api` já responde `no-store`, e nada fica no aparelho para a próxima pessoa.
async function verDaEntrega(req, res) {
  const bytes = await entregaService.lerFoto(req.app.locals, req.usuario, req.params.fotoId);
  res.set({ 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff' });
  res.send(bytes);
}

// Privado, como a da entrega.
async function verDoComprovante(req, res) {
  const bytes = await comprovanteService.ler(req.app.locals, req.usuario.id, req.params.id);
  res.set({ 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff' });
  res.send(bytes);
}

async function gravarDoProduto(req, res) {
  const produto = await fotoDoProdutoService.gravar(req.app.locals, req.usuario.id, req.params.id, req.body);
  res.json({ success: true, data: { produto } });
}

async function tirarDoProduto(req, res) {
  const produto = await fotoDoProdutoService.tirar(req.app.locals, req.params.id);
  res.json({ success: true, data: { produto } });
}

module.exports = { gravarDoProduto, tirarDoProduto, verDaEntrega, verDoComprovante, verDoProduto };
