// O estoque (RN64): calculado, por produto e unidade, a partir da última contagem do dono. Só o admin vê e conta.
// A contagem é uma linha só, e vale a última: por isso não há trava. A diferença para o calculado não vira perda.
const { ConflictError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { porNomeEUnidade } = require('../lib/ordem');
const { ehUuid } = require('../lib/uuid');
const estoqueModel = require('../models/estoqueModel');
const { invalido, naoEncontrada } = require('./notaService');
const { lerProduto } = require('./produtoEscolhido');
const { conferirQuantidades } = require('./quantidade');

// Antes da primeira contagem, nenhum número: as saídas antigas não foram registradas, e ele mentiria.
async function ver({ pool }, usuarioId) {
  const { ligado, aguardando, linhas } = await lerComo(pool, usuarioId, (db) => estoqueModel.ver(db));
  if (!ligado) return { ligado, aguardando: 0, linhas: [] };
  return { ligado, aguardando, linhas: linhas.sort(porNomeEUnidade) };
}

// É aviso: emitir não confere estoque.
async function verFaltaNaNota({ pool }, usuarioId, notaId) {
  const nota = ehUuid(notaId) && (await lerComo(pool, usuarioId, (db) => estoqueModel.verFaltaNaNota(db, notaId)));
  if (!nota) throw naoEncontrada();
  return { ligado: nota.ligado, faltas: nota.ligado ? nota.faltas.sort(porNomeEUnidade) : [] };
}

function doMesmoAutor({ autorId, ...contagem }, usuarioId) {
  if (autorId !== usuarioId) throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  return contagem;
}

// O `id` é procurado antes de qualquer regra: reenviar devolve o que está gravado.
async function contar({ pool, now }, usuarioId, { id, quantidade, ...qual }) {
  if (!ehUuid(id)) throw invalido('id');
  return escrever(pool, async (db) => {
    const gravada = await estoqueModel.buscarContagem(db, id);
    if (gravada) return { contagem: doMesmoAutor(gravada, usuarioId), repetido: true };
    const produto = await lerProduto(db, qual);
    conferirQuantidades([{ ...produto, quantidade }], 'quantidade');
    const nova = await estoqueModel.contar(db, { id, ...produto, quantidade, usuarioId, agora: now() });
    return { contagem: doMesmoAutor(await estoqueModel.buscarContagem(db, id), usuarioId), repetido: !nova };
  });
}

module.exports = { contar, ver, verFaltaNaNota };
