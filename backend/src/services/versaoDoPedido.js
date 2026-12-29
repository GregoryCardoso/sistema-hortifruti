// A edição com versão antiga é recusada, e antes de cada mudança o pedido é guardado como estava. Vale para o cliente e para o admin.
const { ConflictError } = require('../errors/AppError');

const pedidoMudou = (acao = 'salvar') => new ConflictError('PEDIDO_MUDOU', `Este pedido mudou depois que você abriu. Veja como ficou antes de ${acao}.`);

// O que vai para `pedido_versoes`. `pedido` é o de `pedidoModel.buscar`.
const conteudoDaVersao = ({ observacao, itens }) => ({
  observacao,
  itens: itens.map(({ id, produtoUnidadeId, nome, unidade, conteudo, quantidadePedida, quantidade, precoCentavos, situacao, nomeDigitado, observacao: doItem }) => ({
    id, produtoUnidadeId, nome, unidade, conteudo, quantidadePedida, quantidade, precoCentavos, situacao, nomeDigitado, observacao: doItem,
  })),
});

module.exports = { conteudoDaVersao, pedidoMudou };
