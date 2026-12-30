const { ConflictError } = require('../errors/AppError');

const REPETIDO = '23505';
// `ativo` e `desativado` são as mensagens, conforme a situação do que já existe.
const COISAS = {
  produto: {
    code: 'NOME_REPETIDO',
    field: 'nome',
    ativo: 'Já existe um produto com este nome.',
    desativado: 'Já existe um produto desativado com este nome. Reative em vez de criar outro.',
    indices: ['produtos_nome_unico'],
  },
  unidade: {
    code: 'NOME_REPETIDO',
    field: 'nome',
    ativo: 'Já existe uma unidade com este nome.',
    desativado: 'Já existe uma unidade desativada com este nome. Reative em vez de criar outra.',
    // A v002 já barrava o nome idêntico.
    indices: ['unidades_nome_unico', 'unidades_nome_key'],
  },
  cliente: {
    code: 'NOME_REPETIDO',
    field: 'nome',
    ativo: 'Já existe um cliente com este nome.',
    desativado: 'Já existe um cliente desativado com este nome. Reative em vez de criar outro.',
    indices: ['clientes_nome_unico'],
  },
  fornecedor: {
    code: 'NOME_REPETIDO',
    field: 'nome',
    ativo: 'Já existe um fornecedor com este nome.',
    desativado: 'Já existe um fornecedor desativado com este nome. Reative em vez de criar outro.',
    indices: ['fornecedores_nome_unico'],
  },
  endereco: {
    code: 'ENDERECO_REPETIDO',
    field: 'descricao',
    ativo: 'Este cliente já tem este endereço.',
    desativado: 'Este cliente tem este endereço desativado. Reative em vez de criar outro.',
    indices: ['enderecos_descricao_unica'],
  },
};

// `coisa` é uma das chaves acima, e `outro`, o que já tem o nome (no endereço, a descrição).
function erroDeNome(coisa, outro) {
  const { code, field, ativo, desativado } = COISAS[coisa];
  return new ConflictError(code, outro.ativo ? ativo : desativado, { field });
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
