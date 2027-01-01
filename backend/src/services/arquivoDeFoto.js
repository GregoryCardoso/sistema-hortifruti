// O arquivo é gravado antes do banco. Arquivo sobrando é aceito. Foto quebrada, não: por isso a falha só vai para o log.
const { escrever } = require('../config/transacao');

async function apagarSemFalhar(fotos, caminho) {
  try {
    await fotos.apagar(caminho);
  } catch (err) {
    console.error(`A foto ${caminho} não foi apagada:`, err);
  }
}

// A conexão pode cair com o `commit` já feito. Só apaga depois de `emUso(db)` dizer que ninguém usa a foto.
// `emUso` precisa travar o dono dela: assim espera uma gravação que ainda esteja terminando no banco. Na dúvida, o arquivo fica.
async function apagarSeSobrou({ pool, fotos }, caminho, emUso) {
  try {
    if (await escrever(pool, emUso, { semConferir: true })) return;
  } catch (err) {
    console.error(`Não foi possível conferir a foto ${caminho}, e ela foi mantida:`, err);
    return;
  }
  await apagarSemFalhar(fotos, caminho);
}

module.exports = { apagarSeSobrou, apagarSemFalhar };
