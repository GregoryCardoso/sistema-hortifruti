const { lerComo } = require('../config/transacao');
const { porNome } = require('../lib/ordem');
const catalogoModel = require('../models/catalogoModel');
const unidadeModel = require('../models/unidadeModel');
const { paraTela } = require('./produtoService');

// `usuario` é o da sessão: o preço é sempre o do cliente dele, e a resposta não diz de quem é o preço.
async function listar({ pool, now }, { id, clienteId }) {
  const produtos = await lerComo(pool, id, (db) => catalogoModel.listar(db, { clienteId, agora: now() }));
  return produtos
    .map(paraTela)
    .map((produto) => ({
      ...produto,
      unidades: produto.unidades.map(({ produtoUnidadeId, nome, conteudo, aceitaFracao, precoCentavos }) => ({
        produtoUnidadeId, nome, conteudo, aceitaFracao, precoCentavos,
      })),
    }))
    .sort(porNome);
}

// Para o item escrito à mão (RN21): as ativas.
async function listarUnidades({ pool }, usuarioId) {
  const unidades = await lerComo(pool, usuarioId, (db) => unidadeModel.listar(db));
  return unidades
    .filter((unidade) => unidade.ativo)
    .map(({ id, nome, aceitaFracao }) => ({ id, nome, aceitaFracao }))
    .sort(porNome);
}

module.exports = { listar, listarUnidades };
