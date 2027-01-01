const { NotFoundError, ValidationError } = require('../errors/AppError');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const coletaModel = require('../models/coletaModel');
const unidadeModel = require('../models/unidadeModel');
const { invalido } = require('./notaService');

// O produto da coleta e da encomenda: do catálogo ou escrito à mão. O desativado depois de a pessoa ver a lista também vale.
async function lerProduto(db, { produtoUnidadeId, nome: digitado, unidadeId }) {
  if (produtoUnidadeId !== undefined) {
    if (digitado !== undefined || unidadeId !== undefined) throw invalido('produtoUnidadeId');
    const produto = ehUuid(produtoUnidadeId) && (await coletaModel.buscarProduto(db, produtoUnidadeId));
    if (!produto) throw new NotFoundError('ITEM_NAO_ENCONTRADO', 'Este produto não existe mais no cadastro.', { field: 'produtoUnidadeId' });
    return { produtoUnidadeId: produtoUnidadeId.toLowerCase(), ...produto };
  }
  const nome = limparTexto(digitado, { field: 'nome', maximo: 80, comLetra: true });
  if (!unidadeId) throw new ValidationError('CAMPO_OBRIGATORIO', 'Preencha este campo.', { field: 'unidadeId' });
  const [unidade] = ehUuid(unidadeId) ? await unidadeModel.buscarVarias(db, [unidadeId]) : [];
  if (!unidade) throw invalido('unidadeId');
  return { unidadeDigitadaId: unidade.id, nome, unidade: unidade.nome, aceitaFracao: unidade.aceitaFracao };
}

module.exports = { lerProduto };
