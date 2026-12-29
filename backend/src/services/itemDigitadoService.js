// RN22: o admin resolve o item que o cliente escreveu à mão, de quatro formas. O horário limite não vale para ele (RN04).
const { ConflictError, NotFoundError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const catalogoModel = require('../models/catalogoModel');
const notaModel = require('../models/notaModel');
const pedidoModel = require('../models/pedidoModel');
const produtoModel = require('../models/produtoModel');
const { comNomeUnico } = require('./nomeRepetido');
const { inserir, limparNome, naoEncontrado: produtoNaoEncontrado } = require('./produtoService');
const { conteudoDaVersao, pedidoMudou } = require('./versaoDoPedido');

const naoEncontrado = () => new NotFoundError('ITEM_NAO_ENCONTRADO', 'Este item não está mais no pedido.');

const listar = ({ pool }, usuarioId) => lerComo(pool, usuarioId, (db) => pedidoModel.listarAguardando(db));

// O item como fica ao apontar para o produto: nome, unidade, conteúdo e preço de agora. O preço é o deste cliente (RN14).
async function lerDoCatalogo(db, { produtoUnidadeId, clienteId, agora }) {
  const [doCatalogo] = await catalogoModel.buscarUnidades(db, { ids: [produtoUnidadeId], clienteId, agora });
  return doCatalogo;
}

// Trava o produto: ele não fica em falta, nem perde a unidade, até o item ser gravado.
async function acharProduto(db, { produtoId, unidadeId, unidade }) {
  const produto = await produtoModel.travar(db, produtoId);
  if (!produto) throw produtoNaoEncontrado();
  const recusar = (code, message) => new ConflictError(code, message, { field: 'produtoId' });
  if (!produto.ativo || !produto.disponivel) {
    throw recusar('PRODUTO_INDISPONIVEL', `${produto.nome} está em falta ou desativado. Mude em Produtos ou escolha outro.`);
  }
  const produtoUnidadeId = await produtoModel.buscarVinculo(db, { produtoId, unidadeId });
  if (!produtoUnidadeId) throw recusar('UNIDADE_DIFERENTE', `${produto.nome} não tem a unidade ${unidade}. Inclua em Produtos ou escolha outro.`);
  return produtoUnidadeId;
}

// Trava a nota, depois o pedido, e só então lê: quem esperou decide pelo que vale agora. Unidade e produto são travados
// por último, em `resolver`. Não trava endereço nem cliente: quem os trava o faz antes da nota, e os dois se encontram nela.
async function travarItem(db, { id, versao }) {
  const onde = await pedidoModel.buscarDoItem(db, id);
  if (!onde) throw naoEncontrado();
  await notaModel.travar(db, onde.notaId);
  await pedidoModel.travar(db, onde.pedidoId);
  const pedido = await pedidoModel.buscar(db, { id: onde.pedidoId, clienteId: onde.clienteId });
  const item = pedido.itens.find((outro) => outro.id === id);
  if (!item) throw naoEncontrado();
  if (pedido.status !== 'enviado' || pedido.notaStatus !== 'aberta') {
    throw new ConflictError('ITEM_FECHADO', 'O pedido foi cancelado ou a nota já foi fechada.');
  }
  if (item.situacao !== 'aguardando') throw new ConflictError('ITEM_RESOLVIDO', 'Este item já foi resolvido.');
  if (pedido.versao !== versao) throw pedidoMudou();
  return { ...onde, pedido, item };
}

// O que é igual nas quatro formas. `gravar` recebe { item, notaId, clienteId, unidadeId, agora } e muda só o item.
async function resolverItem({ pool, now }, usuarioId, itemId, versao, gravar) {
  if (!ehUuid(itemId)) throw naoEncontrado();
  const id = itemId.toLowerCase();
  const agora = now();
  return escrever(pool, async (db) => {
    const { pedido, ...achado } = await travarItem(db, { id, versao });
    await gravar(db, { ...achado, agora });
    await pedidoModel.guardarVersao(db, { pedidoId: pedido.id, conteudo: conteudoDaVersao(pedido), alteradoPor: usuarioId, agora });
    await pedidoModel.alterar(db, { id: pedido.id, observacao: pedido.observacao });
    const { itens } = await pedidoModel.buscar(db, { id: pedido.id, clienteId: achado.clienteId });
    const { nome, unidade, situacao } = itens.find((item) => item.id === id);
    return { id, nome, unidade, situacao };
  });
}

async function ligar(contexto, usuarioId, id, { versao, produtoId }) {
  if (!ehUuid(produtoId)) throw produtoNaoEncontrado();
  return resolverItem(contexto, usuarioId, id, versao, async (db, { item, unidadeId, clienteId, agora }) => {
    const produtoUnidadeId = await acharProduto(db, { produtoId, unidadeId, unidade: item.unidade });
    await pedidoModel.ligarItem(db, item.id, await lerDoCatalogo(db, { produtoUnidadeId, clienteId, agora }));
  });
}

// O produto nasce disponível, só com a unidade do item, sem categoria nem foto. Se a resolução falha, ele não é criado.
async function cadastrar(contexto, usuarioId, id, { versao, nome: digitado }) {
  const nome = limparNome(digitado);
  return comNomeUnico('produto', () =>
    resolverItem(contexto, usuarioId, id, versao, async (db, { item, unidadeId, clienteId, agora }) => {
      const unidades = [{ unidadeId, conteudo: null, principal: true }];
      const produtoId = await inserir(db, { nome, categoria: null, disponivel: true, unidades });
      const produtoUnidadeId = await produtoModel.buscarVinculo(db, { produtoId, unidadeId });
      await pedidoModel.ligarItem(db, item.id, await lerDoCatalogo(db, { produtoUnidadeId, clienteId, agora }));
    })
  );
}

const aceitar = (contexto, usuarioId, id, { versao }) =>
  resolverItem(contexto, usuarioId, id, versao, (db, { item }) => pedidoModel.aceitarItem(db, item.id));

// Recusar é uma remoção: o registro com o motivo é o da RN08, e o cliente o vê (RN09).
async function recusar(contexto, usuarioId, id, { versao, motivo: digitado }) {
  const motivo = limparTexto(digitado, { field: 'motivo', maximo: 200 });
  return resolverItem(contexto, usuarioId, id, versao, async (db, { item, notaId, agora }) => {
    await pedidoModel.recusarItem(db, item.id);
    await notaModel.registrarEdicao(db, { notaId, itemId: item.id, qtdAntes: item.quantidade, qtdDepois: 0, motivo, editadoPor: usuarioId, agora });
  });
}

module.exports = { aceitar, cadastrar, ligar, listar, recusar };
