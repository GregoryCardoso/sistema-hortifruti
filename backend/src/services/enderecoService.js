const { ConflictError, NotFoundError } = require('../errors/AppError');
const { escrever } = require('../config/transacao');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const clienteModel = require('../models/clienteModel');
const enderecoModel = require('../models/enderecoModel');
const { naoEncontrado: clienteNaoEncontrado } = require('./clienteService');
const { comNomeUnico, erroDeNome } = require('./nomeRepetido');

const naoEncontrado = () => new NotFoundError('ENDERECO_NAO_ENCONTRADO', 'Endereço não encontrado.');

function limparDados({ descricao, referencia }) {
  return {
    descricao: limparTexto(descricao, { field: 'descricao', maximo: 160, comLetra: true }),
    referencia: limparTexto(referencia, { field: 'referencia', maximo: 120, opcional: true }),
  };
}

// RN01: dois endereços iguais dariam duas notas para o mesmo lugar e dia.
async function conferirDescricao(db, { clienteId, descricao, menosId }) {
  const outro = await enderecoModel.buscarPorDescricao(db, { clienteId, descricao, menosId });
  if (outro) throw erroDeNome('endereco', outro);
}

// O endereço de outro cliente responde igual ao que não existe.
async function travar(db, { id, clienteId }) {
  const endereco = await enderecoModel.travar(db, { id, clienteId });
  if (!endereco) throw naoEncontrado();
  return endereco;
}

async function criar({ pool }, clienteId, corpo) {
  if (!ehUuid(clienteId)) throw clienteNaoEncontrado();
  const dados = limparDados(corpo);
  return comNomeUnico('endereco', () =>
    escrever(pool, async (db) => {
      if (!(await clienteModel.buscar(db, clienteId))) throw clienteNaoEncontrado();
      await conferirDescricao(db, { clienteId, descricao: dados.descricao });
      return enderecoModel.criar(db, { clienteId, ...dados });
    })
  );
}

async function alterar({ pool }, { id, clienteId }, { versao, ...corpo }) {
  if (!ehUuid(id) || !ehUuid(clienteId)) throw naoEncontrado();
  const dados = limparDados(corpo);
  return comNomeUnico('endereco', () =>
    escrever(pool, async (db) => {
      const atual = await travar(db, { id, clienteId });
      if (atual.versao !== versao) {
        throw new ConflictError('ENDERECO_MUDOU', 'Este cadastro mudou depois que você abriu. Veja como ficou antes de salvar.');
      }
      await conferirDescricao(db, { clienteId, descricao: dados.descricao, menosId: id });
      return enderecoModel.alterar(db, { id, clienteId, ...dados });
    })
  );
}

// Desativar não mexe nas notas já marcadas. Não muda a versão. Repetir com o mesmo valor não é erro.
async function mudarAtivo({ pool }, { id, clienteId }, ativo) {
  if (!ehUuid(id) || !ehUuid(clienteId)) throw naoEncontrado();
  return escrever(pool, async (db) => {
    await travar(db, { id, clienteId });
    return enderecoModel.mudarAtivo(db, { id, clienteId, ativo });
  });
}

module.exports = { alterar, criar, mudarAtivo };
