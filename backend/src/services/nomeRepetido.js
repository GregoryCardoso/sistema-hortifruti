const { ConflictError } = require('../errors/AppError');

const REPETIDO = '23505';
const COISAS = {
  produto: { um: 'um produto', desativado: 'desativado', outro: 'outro', indices: ['produtos_nome_unico'] },
  // A v002 já barrava o nome idêntico.
  unidade: { um: 'uma unidade', desativado: 'desativada', outro: 'outra', indices: ['unidades_nome_unico', 'unidades_nome_key'] },
};

// `coisa` é 'produto' ou 'unidade', e `outro`, o que já tem o nome.
function erroDeNome(coisa, outro) {
  const { um, desativado, outro: criarOutro } = COISAS[coisa];
  const message = outro.ativo
    ? `Já existe ${um} com este nome.`
    : `Já existe ${um} ${desativado} com este nome. Reative em vez de criar ${criarOutro}.`;
  return new ConflictError('NOME_REPETIDO', message, { field: 'nome' });
}

// Quem chega junto passa pela consulta e é barrado pelo índice.
async function comNomeUnico(coisa, salvar) {
  try {
    return await salvar();
  } catch (err) {
    if (err.code === REPETIDO && COISAS[coisa].indices.includes(err.constraint)) throw erroDeNome(coisa, { ativo: true });
    throw err;
  }
}

module.exports = { comNomeUnico, erroDeNome };
