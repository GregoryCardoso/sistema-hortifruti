const fs = require('fs/promises');
const path = require('path');

// O mesmo valor de `foto_path`. Nada fora deste formato chega ao disco, então não há como sair da pasta.
const CAMINHO = /^(produtos|entregas|comprovantes)\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$/;

// Guarda as fotos em uma pasta deste computador. Ao hospedar, a versão S3 entra com as mesmas três funções.
function criarFotosLocais(pasta) {
  function arquivoDe(caminho) {
    if (typeof caminho !== 'string' || !CAMINHO.test(caminho)) throw new TypeError('Caminho de foto inválido.');
    return path.join(pasta, ...caminho.split('/'));
  }

  // Nunca grava por cima. Se faltar espaço no meio, não deixa o pedaço.
  async function gravar(caminho, bytes) {
    const arquivo = arquivoDe(caminho);
    await fs.mkdir(path.dirname(arquivo), { recursive: true });
    try {
      await fs.writeFile(arquivo, bytes, { flag: 'wx' });
    } catch (err) {
      if (err.code !== 'EEXIST') await fs.rm(arquivo, { force: true }).catch(() => {});
      throw err;
    }
  }

  // Devolve o conteúdo, ou null se não existe ou se o caminho não é de foto.
  async function ler(caminho) {
    if (!CAMINHO.test(caminho)) return null;
    try {
      return await fs.readFile(arquivoDe(caminho));
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }

  // Apagar o que não existe não é erro.
  async function apagar(caminho) {
    await fs.rm(arquivoDe(caminho), { force: true });
  }

  return { gravar, ler, apagar };
}

module.exports = { criarFotosLocais };
