const fotoDoProdutoService = require('../services/fotoDoProdutoService');

// O nome do arquivo nunca se repete: trocar a foto troca o endereço.
const PARA_SEMPRE = 'public, max-age=31536000, immutable';

async function verDoProduto(req, res) {
  const bytes = await fotoDoProdutoService.ler(req.app.locals, req.params.arquivo);
  res.set({ 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': PARA_SEMPRE });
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

module.exports = { gravarDoProduto, tirarDoProduto, verDoProduto };
