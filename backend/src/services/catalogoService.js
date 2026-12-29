const { lerComo } = require('../config/transacao');
const { porNome } = require('../lib/ordem');
const catalogoModel = require('../models/catalogoModel');
const unidadeModel = require('../models/unidadeModel');
const { paraTela } = require('./produtoService');

// Com os preços do cliente, sem dizer se são os gerais ou os próprios dele.
async function lerProdutos(db, { clienteId, agora }) {
  return (await catalogoModel.listar(db, { clienteId, agora }))
    .map(paraTela)
    .map((produto) => ({
      ...produto,
      unidades: produto.unidades.map(({ produtoUnidadeId, nome, conteudo, aceitaFracao, precoCentavos }) => ({
        produtoUnidadeId, nome, conteudo, aceitaFracao, precoCentavos,
      })),
    }))
    .sort(porNome);
}

// `usuario` é o da sessão: o preço é sempre o do cliente dele.
const listar = ({ pool, now }, { id, clienteId }) => lerComo(pool, id, (db) => lerProdutos(db, { clienteId, agora: now() }));

// Para o item escrito à mão (RN21): as ativas.
async function listarUnidades({ pool }, usuarioId) {
  const unidades = await lerComo(pool, usuarioId, (db) => unidadeModel.listar(db));
  return unidades
    .filter((unidade) => unidade.ativo)
    .map(({ id, nome, aceitaFracao }) => ({ id, nome, aceitaFracao }))
    .sort(porNome);
}

module.exports = { lerProdutos, listar, listarUnidades };
