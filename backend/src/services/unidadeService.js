const { ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { porNome } = require('../lib/ordem');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const produtoModel = require('../models/produtoModel');
const unidadeModel = require('../models/unidadeModel');
const { comNomeUnico, erroDeNome } = require('./nomeRepetido');

const MOSTRAR_NO_ERRO = 2;

const naoEncontrada = () => new NotFoundError('UNIDADE_NAO_ENCONTRADA', 'Unidade não encontrada.');
const limparNome = (nome) => limparTexto(nome, { field: 'nome', maximo: 30, comLetra: true });

async function conferirNome(db, { nome, menosId }) {
  const outra = await unidadeModel.buscarPorNome(db, { nome, menosId });
  if (outra) throw erroDeNome('unidade', outra);
}

function erroDeUso(nomes) {
  const ordenados = nomes.map((nome) => ({ nome })).sort(porNome).map(({ nome }) => nome);
  const [primeiros, resto] = [ordenados.slice(0, MOSTRAR_NO_ERRO), ordenados.length - MOSTRAR_NO_ERRO];
  let quem = primeiros.join(' e ');
  if (resto > 0) quem = `${primeiros.join(', ')} e mais ${resto} ${resto === 1 ? 'produto' : 'produtos'}`;
  const [usam, deles] = nomes.length === 1 ? ['usa', 'dele'] : ['usam', 'deles'];
  return new ConflictError('UNIDADE_EM_USO', `${quem} ${usam} esta unidade. Troque a unidade ${deles} antes de desativar.`);
}

async function listar({ pool }, usuarioId) {
  return (await lerComo(pool, usuarioId, (db) => unidadeModel.listar(db))).sort(porNome);
}

async function criar({ pool }, { nome: digitado }) {
  const nome = limparNome(digitado);
  return comNomeUnico('unidade', () =>
    escrever(pool, async (db) => {
      await conferirNome(db, { nome });
      return unidadeModel.criar(db, { nome });
    })
  );
}

// `nome` e `ativo` são opcionais, mas ao menos um precisa vir.
async function alterar({ pool }, id, { nome: digitado, ativo }) {
  if (!ehUuid(id)) throw naoEncontrada();
  if (digitado === undefined && ativo === undefined) {
    throw new ValidationError('CAMPO_OBRIGATORIO', 'Preencha este campo.', { field: 'nome' });
  }
  const nome = digitado === undefined ? undefined : limparNome(digitado);
  return comNomeUnico('unidade', () =>
    escrever(pool, async (db) => {
      const unidade = await unidadeModel.travar(db, id);
      if (!unidade) throw naoEncontrada();
      if (nome !== undefined) await conferirNome(db, { nome, menosId: id });
      if (ativo === false) {
        // Só depois da trava: antes dela, um produto que está sendo salvo ainda não apareceria.
        const emUso = await produtoModel.listarNomesPorUnidade(db, id);
        if (emUso.length > 0) throw erroDeUso(emUso);
      }
      return unidadeModel.alterar(db, { id, nome: nome ?? unidade.nome, ativo: ativo ?? unidade.ativo });
    })
  );
}

module.exports = { alterar, criar, listar };
