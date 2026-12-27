const { ConflictError, NotFoundError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { porDescricao, porNome } = require('../lib/ordem');
const { normalizarTelefone } = require('../lib/telefone');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const clienteModel = require('../models/clienteModel');
const { comNomeUnico, erroDeNome } = require('./nomeRepetido');

const naoEncontrado = () => new NotFoundError('CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');

const paraTela = ({ enderecos, ...cliente }) => ({ ...cliente, enderecos: enderecos.sort(porDescricao) });

// RN49: só nome e telefone são obrigatórios. O documento não é conferido: o CNPJ novo tem letras.
function limparDados({ nome, telefone, documento }) {
  return {
    nome: limparTexto(nome, { field: 'nome', maximo: 80, comLetra: true }),
    telefone: normalizarTelefone(telefone),
    documento: limparTexto(documento, { field: 'documento', maximo: 20, opcional: true }),
  };
}

async function conferirNome(db, { nome, menosId }) {
  const outro = await clienteModel.buscarPorNome(db, { nome, menosId });
  if (outro) throw erroDeNome('cliente', outro);
}

async function listar({ pool }, usuarioId) {
  return (await lerComo(pool, usuarioId, (db) => clienteModel.listar(db))).sort(porNome);
}

async function buscar({ pool }, usuarioId, id) {
  const cliente = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => clienteModel.buscarComEnderecos(db, id)));
  if (!cliente) throw naoEncontrado();
  return paraTela(cliente);
}

async function criar({ pool }, corpo) {
  const dados = limparDados(corpo);
  return comNomeUnico('cliente', () =>
    escrever(pool, async (db) => {
      await conferirNome(db, dados);
      return paraTela(await clienteModel.buscarComEnderecos(db, await clienteModel.criar(db, dados)));
    })
  );
}

async function alterar({ pool }, id, { versao, ...corpo }) {
  if (!ehUuid(id)) throw naoEncontrado();
  const dados = limparDados(corpo);
  return comNomeUnico('cliente', () =>
    escrever(pool, async (db) => {
      const atual = await clienteModel.travar(db, id);
      if (!atual) throw naoEncontrado();
      if (atual.versao !== versao) {
        throw new ConflictError('CLIENTE_MUDOU', 'Este cadastro mudou depois que você abriu. Veja como ficou antes de salvar.');
      }
      await conferirNome(db, { nome: dados.nome, menosId: id });
      await clienteModel.alterar(db, { id, ...dados });
      return paraTela(await clienteModel.buscarComEnderecos(db, id));
    })
  );
}

// RN52: basta mudar aqui. A sessão e o convite conferem `clientes.ativo` a cada uso, e nada deles é alterado.
// Não muda a versão. Repetir com o mesmo valor não é erro.
async function mudarAtivo({ pool }, id, ativo) {
  if (!ehUuid(id)) throw naoEncontrado();
  return escrever(pool, async (db) => {
    if (!(await clienteModel.travar(db, id))) throw naoEncontrado();
    await clienteModel.mudarAtivo(db, id, ativo);
    return paraTela(await clienteModel.buscarComEnderecos(db, id));
  });
}

module.exports = { alterar, buscar, criar, listar, mudarAtivo, naoEncontrado };
