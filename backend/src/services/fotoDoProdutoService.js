const { randomUUID } = require('crypto');
const { NotFoundError } = require('../errors/AppError');
const { escrever } = require('../config/transacao');
const { limparJpeg } = require('../lib/jpeg');
const { ehUuid } = require('../lib/uuid');
const produtoModel = require('../models/produtoModel');
const produtoService = require('./produtoService');

const LADO_MAXIMO = 1600;

// Arquivo sobrando é aceito. Foto quebrada, não: por isso a falha só vai para o log.
async function apagarSemFalhar(fotos, caminho) {
  try {
    await fotos.apagar(caminho);
  } catch (err) {
    console.error(`A foto ${caminho} não foi apagada:`, err);
  }
}

// Troca o `foto_path` com o produto travado. Devolve o produto e o caminho que saiu.
function trocarNoBanco(pool, id, caminho) {
  return escrever(pool, async (db) => {
    const atual = await produtoModel.travar(db, id);
    if (!atual) throw produtoService.naoEncontrado();
    await produtoModel.mudarFoto(db, id, caminho);
    return { anterior: atual.fotoPath, produto: produtoService.paraTela(await produtoModel.buscar(db, id)) };
  });
}

// A conexão pode cair com o `commit` já feito. Só apaga depois de confirmar que o produto não usa a foto.
// Com a trava, a conferência espera uma gravação que ainda esteja terminando no banco. Na dúvida, o arquivo fica.
async function apagarSeSobrou({ pool, fotos }, id, caminho) {
  try {
    const atual = await escrever(pool, (db) => produtoModel.travar(db, id));
    if (atual?.fotoPath === caminho) return;
  } catch (err) {
    console.error(`Não foi possível conferir a foto ${caminho}, e ela foi mantida:`, err);
    return;
  }
  await apagarSemFalhar(fotos, caminho);
}

async function gravar({ pool, fotos }, usuarioId, id, bytes) {
  // Antes de gravar o arquivo: produto que não existe não deixa nada na pasta.
  await produtoService.buscar({ pool }, usuarioId, id);
  const limpa = limparJpeg(bytes, LADO_MAXIMO);
  const caminho = `produtos/${randomUUID()}.jpg`;
  await fotos.gravar(caminho, limpa);
  let troca;
  try {
    troca = await trocarNoBanco(pool, id, caminho);
  } catch (err) {
    await apagarSeSobrou({ pool, fotos }, id, caminho);
    throw err;
  }
  if (troca.anterior) await apagarSemFalhar(fotos, troca.anterior);
  return troca.produto;
}

async function tirar({ pool, fotos }, id) {
  if (!ehUuid(id)) throw produtoService.naoEncontrado();
  const { anterior, produto } = await trocarNoBanco(pool, id, null);
  if (anterior) await apagarSemFalhar(fotos, anterior);
  return produto;
}

async function ler({ fotos }, arquivo) {
  const bytes = await fotos.ler(`produtos/${arquivo}`);
  if (!bytes) throw new NotFoundError('FOTO_NAO_ENCONTRADA', 'Foto não encontrada.');
  return bytes;
}

module.exports = { gravar, ler, tirar };
