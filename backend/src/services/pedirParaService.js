// O que a equipe precisa para montar o pedido de um cliente (RN04 e RN05). O envio fica em `pedidoService`, com o do cliente.
const { lerComo } = require('../config/transacao');
const { porDescricao, porNome } = require('../lib/ordem');
const clienteModel = require('../models/clienteModel');
const enderecoModel = require('../models/enderecoModel');
const { lerProdutos } = require('./catalogoService');
const { listarDatasDaEquipe } = require('./dataDeEntrega');
const { conferirCliente } = require('./pedidoService');

async function listarClientes({ pool }, usuarioId) {
  return (await lerComo(pool, usuarioId, (db) => clienteModel.listarAtivos(db))).sort(porNome);
}

const verCatalogo = ({ pool, now }, { usuarioId, clienteId }) =>
  lerComo(pool, usuarioId, async (db) => ({
    cliente: await conferirCliente(db, clienteId),
    produtos: await lerProdutos(db, { clienteId, agora: now() }),
  }));

const opcoesDeEntrega = ({ pool, now }, { usuarioId, clienteId }) =>
  lerComo(pool, usuarioId, async (db) => {
    await conferirCliente(db, clienteId);
    return { datas: listarDatasDaEquipe(now()), enderecos: (await enderecoModel.listarAtivos(db, clienteId)).sort(porDescricao) };
  });

module.exports = { listarClientes, opcoesDeEntrega, verCatalogo };
