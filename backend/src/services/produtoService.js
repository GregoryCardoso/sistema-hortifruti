const { ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { porNome } = require('../lib/ordem');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const produtoModel = require('../models/produtoModel');
const unidadeModel = require('../models/unidadeModel');
const { comNomeUnico, erroDeNome } = require('./nomeRepetido');

const naoEncontrado = () => new NotFoundError('PRODUTO_NAO_ENCONTRADO', 'Produto não encontrado.');
const erroDeUnidade = (code, message) => new ValidationError(code, message, { field: 'unidades' });
const unidadeInvalida = () => erroDeUnidade('CAMPO_INVALIDO', 'Os dados enviados estão com erro.');

// O que a API devolve. O caminho do arquivo não sai: a tela recebe o endereço pronto.
function paraTela({ fotoPath, unidades, ...produto }) {
  return {
    ...produto,
    fotoUrl: fotoPath && `/api/fotos/${fotoPath}`,
    unidades: unidades.sort((a, b) => Number(b.principal) - Number(a.principal) || porNome(a, b)),
  };
}

function limparUnidades(unidades) {
  if (unidades.length === 0) throw erroDeUnidade('SEM_UNIDADE', 'Escolha ao menos uma unidade.');
  const limpas = unidades.map(({ unidadeId, conteudo, principal }) => {
    if (!ehUuid(unidadeId)) throw unidadeInvalida();
    // O mesmo id em maiúsculas é a mesma unidade.
    return { unidadeId: unidadeId.toLowerCase(), conteudo: limparTexto(conteudo, { field: 'unidades', maximo: 30, opcional: true }), principal };
  });
  if (new Set(limpas.map((u) => u.unidadeId)).size < limpas.length) {
    throw erroDeUnidade('UNIDADE_REPETIDA', 'Escolha cada unidade uma vez só.');
  }
  if (limpas.filter((u) => u.principal).length !== 1) {
    throw erroDeUnidade('PRINCIPAL_INVALIDA', 'Escolha uma unidade principal.');
  }
  return limpas;
}

const limparNome = (nome, field = 'nome') => limparTexto(nome, { field, maximo: 80, comLetra: true });

function limparDados({ nome, categoria, disponivel, unidades }) {
  return {
    nome: limparNome(nome),
    categoria: limparTexto(categoria, { field: 'categoria', maximo: 40, opcional: true, comLetra: true }),
    disponivel,
    unidades: limparUnidades(unidades),
  };
}

// Trava as unidades até o fim da transação: nenhuma é desativada enquanto o produto é salvo.
async function travarUnidadesAtivas(db, ids) {
  const encontradas = await unidadeModel.travarParaUso(db, ids);
  if (encontradas.length < ids.length) throw unidadeInvalida();
  const inativa = encontradas.sort(porNome).find((unidade) => !unidade.ativo);
  if (inativa) {
    throw new ConflictError('UNIDADE_INATIVA', `A unidade ${inativa.nome} está desativada. Escolha outra ou reative a unidade.`, {
      field: 'unidades',
    });
  }
}

// Confere nome e unidades e acerta a escrita da categoria. `id` é o do próprio produto, ao editar.
async function conferirDados(db, dados, id) {
  await travarUnidadesAtivas(db, dados.unidades.map((u) => u.unidadeId));
  const outro = await produtoModel.buscarPorNome(db, { nome: dados.nome, menosId: id });
  if (outro) throw erroDeNome('produto', outro);
  if (dados.categoria === null) return dados;
  const jaEscrita = await produtoModel.buscarCategoria(db, { categoria: dados.categoria, menosId: id });
  return { ...dados, categoria: jaEscrita ?? dados.categoria };
}

async function listar({ pool }, usuarioId) {
  return (await lerComo(pool, usuarioId, (db) => produtoModel.listar(db))).map(paraTela).sort(porNome);
}

async function buscar({ pool }, usuarioId, id) {
  const produto = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => produtoModel.buscar(db, id)));
  if (!produto) throw naoEncontrado();
  return paraTela(produto);
}

// Cria dentro da transação de quem chama e devolve o id. Chamar com `comNomeUnico`, e com os dados já limpos.
async function inserir(db, limpos) {
  const dados = await conferirDados(db, limpos);
  const id = await produtoModel.criar(db, dados);
  await produtoModel.trocarUnidades(db, id, dados.unidades);
  return id;
}

async function criar({ pool }, corpo) {
  const limpos = limparDados(corpo);
  return comNomeUnico('produto', () =>
    escrever(pool, async (db) => paraTela(await produtoModel.buscar(db, await inserir(db, limpos))))
  );
}

async function alterar({ pool }, id, { versao, ...corpo }) {
  if (!ehUuid(id)) throw naoEncontrado();
  const limpos = limparDados(corpo);
  return comNomeUnico('produto', () =>
    escrever(pool, async (db) => {
      const atual = await produtoModel.travar(db, id);
      if (!atual) throw naoEncontrado();
      if (atual.versao !== versao) {
        throw new ConflictError('PRODUTO_MUDOU', 'Este produto mudou depois que você abriu. Veja como ficou antes de salvar.');
      }
      const dados = await conferirDados(db, limpos, id);
      await produtoModel.alterar(db, { id, ...dados });
      await produtoModel.trocarUnidades(db, id, dados.unidades);
      return paraTela(await produtoModel.buscar(db, id));
    })
  );
}

// Não muda a versão. Repetir com o mesmo valor não é erro.
async function mudarAtivo({ pool }, id, ativo) {
  if (!ehUuid(id)) throw naoEncontrado();
  return escrever(pool, async (db) => {
    if (!(await produtoModel.travar(db, id))) throw naoEncontrado();
    if (ativo) await travarUnidadesAtivas(db, await produtoModel.listarUnidadeIds(db, id));
    await produtoModel.mudarAtivo(db, id, ativo);
    return paraTela(await produtoModel.buscar(db, id));
  });
}

module.exports = { alterar, buscar, criar, inserir, limparNome, listar, mudarAtivo, naoEncontrado, paraTela };
