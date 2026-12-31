const { ConflictError, NotFoundError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { porNome } = require('../lib/ordem');
const { normalizarTelefone } = require('../lib/telefone');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const fornecedorModel = require('../models/fornecedorModel');
const { comNomeUnico, erroDeNome } = require('./nomeRepetido');

const naoEncontrado = () => new NotFoundError('FORNECEDOR_NAO_ENCONTRADO', 'Fornecedor não encontrado.');

// RN60: só o nome é obrigatório. RN49: documento que parece errado só avisa, na tela. Aqui ele nunca é recusado por isso.
function limparDados({ nome, telefone, documento }) {
  return {
    nome: limparTexto(nome, { field: 'nome', maximo: 80, comLetra: true }),
    telefone: telefone?.trim() ? normalizarTelefone(telefone) : null,
    documento: limparTexto(documento, { field: 'documento', maximo: 20, opcional: true }),
  };
}

async function conferirNome(db, { nome, menosId }) {
  const outro = await fornecedorModel.buscarPorNome(db, { nome, menosId });
  if (outro) throw erroDeNome('fornecedor', outro);
}

async function listar({ pool }, usuarioId) {
  return (await lerComo(pool, usuarioId, (db) => fornecedorModel.listar(db))).sort(porNome);
}

async function buscar({ pool }, usuarioId, id) {
  const fornecedor = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => fornecedorModel.buscar(db, id)));
  if (!fornecedor) throw naoEncontrado();
  return fornecedor;
}

async function criar({ pool }, corpo) {
  const dados = limparDados(corpo);
  return comNomeUnico('fornecedor', () =>
    escrever(pool, async (db) => {
      await conferirNome(db, dados);
      return fornecedorModel.buscar(db, await fornecedorModel.criar(db, dados));
    })
  );
}

async function alterar({ pool }, id, { versao, ...corpo }) {
  if (!ehUuid(id)) throw naoEncontrado();
  const dados = limparDados(corpo);
  return comNomeUnico('fornecedor', () =>
    escrever(pool, async (db) => {
      const atual = await fornecedorModel.travar(db, id);
      if (!atual) throw naoEncontrado();
      if (atual.versao !== versao) {
        throw new ConflictError('FORNECEDOR_MUDOU', 'Este cadastro mudou depois que você abriu. Veja como ficou antes de salvar.');
      }
      await conferirNome(db, { nome: dados.nome, menosId: id });
      await fornecedorModel.alterar(db, { id, ...dados });
      return fornecedorModel.buscar(db, id);
    })
  );
}

// Não muda a versão. Repetir com o mesmo valor não é erro.
async function mudarAtivo({ pool }, id, ativo) {
  if (!ehUuid(id)) throw naoEncontrado();
  return escrever(pool, async (db) => {
    if (!(await fornecedorModel.travar(db, id))) throw naoEncontrado();
    await fornecedorModel.mudarAtivo(db, id, ativo);
    return fornecedorModel.buscar(db, id);
  });
}

module.exports = { alterar, buscar, criar, listar, mudarAtivo, naoEncontrado };
