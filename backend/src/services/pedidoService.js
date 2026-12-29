const { AppError, ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEMes, ehDia } = require('../lib/datas');
const { juntarNomes, porDescricao, porNome } = require('../lib/ordem');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const catalogoModel = require('../models/catalogoModel');
const configuracaoModel = require('../models/configuracaoModel');
const enderecoModel = require('../models/enderecoModel');
const notaModel = require('../models/notaModel');
const pedidoModel = require('../models/pedidoModel');
const { conferirData, listarDatas } = require('./dataDeEntrega');
const { conferirQuantidades } = require('./quantidade');

const REPETIDO = '23505';
const MAXIMO_DE_ITENS = 300;

const naoEncontrado = () => new NotFoundError('PEDIDO_NAO_ENCONTRADO', 'Pedido não encontrado.');
const invalido = (field) => new ValidationError('CAMPO_INVALIDO', 'Os dados enviados estão com erro.', { field });

// `cancelado` se o pedido ou a nota foi cancelada. Senão, vale o status da nota.
function paraTela({ status, notaStatus, itens, ...pedido }) {
  const situacao = status === 'cancelado' || notaStatus === 'cancelada' ? 'cancelado' : notaStatus;
  return { ...pedido, situacao, ...(itens && { itens: itens.sort((a, b) => porNome(a, b) || porNome({ nome: a.unidade }, { nome: b.unidade })) }) };
}

function limparItens(itens) {
  if (itens.length === 0) throw new ValidationError('PEDIDO_VAZIO', 'Escolha ao menos um produto.', { field: 'itens' });
  if (itens.length > MAXIMO_DE_ITENS || !itens.every((item) => ehUuid(item.produtoUnidadeId))) throw invalido('itens');
  // O mesmo id em maiúsculas é o mesmo produto.
  const limpos = itens.map((item) => ({ ...item, produtoUnidadeId: item.produtoUnidadeId.toLowerCase() }));
  if (new Set(limpos.map((item) => item.produtoUnidadeId)).size < limpos.length) {
    throw new ValidationError('ITEM_REPETIDO', 'Escolha cada produto uma vez só.', { field: 'itens' });
  }
  return limpos;
}

function limparDados({ id, dataEntrega, enderecoId, observacao, itens }) {
  if (!ehUuid(id)) throw invalido('id');
  if (!ehDia(dataEntrega)) throw invalido('dataEntrega');
  if (!ehUuid(enderecoId)) throw invalido('enderecoId');
  return {
    id: id.toLowerCase(),
    dataEntrega,
    enderecoId: enderecoId.toLowerCase(),
    observacao: limparTexto(observacao, { field: 'observacao', maximo: 200, opcional: true }),
    itens: limparItens(itens),
  };
}

// O que será gravado: nome, unidade, conteúdo e preço de agora (RN12, RN53). O preço enviado só compara.
async function montarItens(db, { itens, clienteId, agora }) {
  const ids = itens.map((item) => item.produtoUnidadeId);
  const doBanco = new Map((await catalogoModel.buscarUnidades(db, { ids, clienteId, agora })).map((u) => [u.produtoUnidadeId, u]));
  if (doBanco.size < ids.length) throw invalido('itens');
  const prontos = itens.map(({ produtoUnidadeId, quantidade, precoCentavos = null }) => ({
    ...doBanco.get(produtoUnidadeId),
    quantidade,
    precoVisto: precoCentavos,
  }));

  conferirQuantidades(prontos);
  const produtos = (lista) => [...new Set(lista.map((item) => item.nome))];
  const faltando = produtos(prontos.filter((item) => !item.disponivel));
  if (faltando.length > 0) {
    const estao = faltando.length === 1 ? 'não está disponível' : 'não estão disponíveis';
    throw new ConflictError('PRODUTO_INDISPONIVEL', `${juntarNomes(faltando)} ${estao} agora. Tire do pedido para enviar.`, { field: 'itens' });
  }
  const mudaram = produtos(prontos.filter((item) => item.precoVisto !== item.precoCentavos));
  if (mudaram.length > 0) {
    throw new ConflictError('PRECO_MUDOU', `O preço mudou: ${juntarNomes(mudaram)}. Confira o valor e envie de novo.`, { field: 'itens' });
  }
  return prontos;
}

// RN01 e RN02. Procurar antes de inserir é obrigatório: o índice `nota_unica_do_dia` não cobre nota em rota nem entregue.
async function acharOuCriarNota(db, { usuarioId, agora, ...lugarEDia }) {
  const achar = async () => {
    const notas = await notaModel.travarDoDia(db, lugarEDia);
    return notas.find((nota) => nota.status === 'aberta') ?? notas[0];
  };
  let nota = await achar();
  if (!nota) {
    const notaId = await notaModel.criar(db, { ...lugarEDia, agora });
    if (notaId) {
      await notaModel.registrarStatus(db, { notaId, depois: 'aberta', feitoPor: usuarioId, agora });
      return notaId;
    }
    nota = await achar();
  }
  if (nota?.status !== 'aberta') {
    throw new ConflictError('NOTA_FECHADA', `A entrega de ${diaEMes(lugarEDia.dataEntrega)} neste endereço já foi fechada. Escolha outra data.`, {
      field: 'dataEntrega',
    });
  }
  return nota.id;
}

// Ordem das travas, igual em todo o sistema: endereço, cliente, nota, pedido.
async function gravar(db, { usuarioId, clienteId, agora, dados }) {
  const { id, dataEntrega, enderecoId, observacao, itens } = dados;
  // A fila dos pedidos daquele lugar.
  const endereco = await enderecoModel.travarParaPedido(db, { id: enderecoId, clienteId });

  // Antes de qualquer outra conferência: o envio repetido devolve o que está gravado, mesmo que hoje fosse recusado.
  const autor = await pedidoModel.buscarAutor(db, id);
  if (autor && autor !== usuarioId) throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  if (autor) return { pedido: paraTela(await pedidoModel.buscar(db, { id, clienteId })), repetido: true };

  if (!endereco) throw new NotFoundError('ENDERECO_NAO_ENCONTRADO', 'Endereço não encontrado.', { field: 'enderecoId' });
  // Desativado depois de a sessão ser conferida.
  if (!endereco.clienteAtivo) throw new AppError(401, 'SEM_SESSAO', 'Entre de novo para continuar.');
  if (!endereco.ativo) {
    throw new ConflictError('ENDERECO_INATIVO', 'Este endereço não está mais disponível. Escolha outro.', { field: 'enderecoId' });
  }
  conferirData(dataEntrega, await configuracaoModel.buscar(db), agora);

  const prontos = await montarItens(db, { itens, clienteId, agora });
  const notaId = await acharOuCriarNota(db, { clienteId, enderecoId, dataEntrega, usuarioId, agora });
  await pedidoModel.criar(db, { id, notaId, observacao, criadoPor: usuarioId, agora });
  await pedidoModel.criarItens(db, id, prontos);
  return { pedido: paraTela(await pedidoModel.buscar(db, { id, clienteId })), repetido: false };
}

// `usuarioId` e `clienteId` vêm da sessão, nunca do corpo. Devolve { pedido, repetido }.
async function criar({ pool, now }, { usuarioId, clienteId }, corpo) {
  // Lido uma vez, antes de tudo: quem chegou antes do horário limite não o perde esperando a vez.
  const agora = now();
  const dados = limparDados(corpo);
  const tentar = () => escrever(pool, (db) => gravar(db, { usuarioId, clienteId, agora, dados }));
  try {
    return await tentar();
  } catch (err) {
    // O mesmo id em dois endereços ao mesmo tempo passa pela procura nos dois. Agora ele já está gravado.
    if (err.code === REPETIDO && err.constraint === 'pedidos_pkey') return tentar();
    throw err;
  }
}

async function listar({ pool }, { usuarioId, clienteId }) {
  return (await lerComo(pool, usuarioId, (db) => pedidoModel.listar(db, clienteId))).map(paraTela);
}

async function buscar({ pool }, { usuarioId, clienteId }, id) {
  const pedido = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => pedidoModel.buscar(db, { id, clienteId })));
  if (!pedido) throw naoEncontrado();
  return paraTela(pedido);
}

async function opcoesDeEntrega({ pool, now }, { usuarioId, clienteId }) {
  const agora = now();
  const { limite, enderecos } = await lerComo(pool, usuarioId, async (db) => ({
    limite: await configuracaoModel.buscar(db),
    enderecos: await enderecoModel.listarAtivos(db, clienteId),
  }));
  return { datas: listarDatas(limite, agora), enderecos: enderecos.sort(porDescricao) };
}

module.exports = { buscar, criar, listar, opcoesDeEntrega };
