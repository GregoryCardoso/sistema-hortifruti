// A mercadoria que estragou, caiu ou sumiu (RN63). Só o admin lança, vê e anula.
// Cada perda é uma linha só, e nada é conferido contra a coleta: um lançamento pode ainda estar na fila de alguém. Por isso não há trava.
const { ConflictError, NotFoundError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEmSaoPaulo } = require('../lib/datas');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const perdaModel = require('../models/perdaModel');
const { comNomeDaEpoca, conferirMudanca, corrigir: trocar, mesmosItens } = require('./correcao');
const { invalido } = require('./notaService');
const { lerProduto } = require('./produtoEscolhido');
const { conferirQuantidades } = require('./quantidade');

const LIMITE = 100;

const naoEncontrada = () => new NotFoundError('PERDA_NAO_ENCONTRADA', 'Perda não encontrada.');

// `unidadeId` é a do escrito à mão.
const paraTela = ({ id, produtoUnidadeId, unidadeDigitadaId, aceitaFracao, nome, unidade, conteudo, quantidade, motivo, lancadoEm, lancadoPor, anuladoPor, anuladoEm, motivoAnulacao }) => ({
  id, produtoUnidadeId, unidadeId: unidadeDigitadaId, aceitaFracao, nome, unidade, conteudo, quantidade, motivo, lancadoEm, lancadoPor,
  anulacao: anuladoEm && { por: anuladoPor, em: anuladoEm, motivo: motivoAnulacao },
});

async function listar({ pool, now }, usuarioId) {
  const perdas = await lerComo(pool, usuarioId, (db) => perdaModel.listar(db, LIMITE + 1));
  return { hoje: diaEmSaoPaulo(now()), perdas: perdas.slice(0, LIMITE).map(paraTela), temMais: perdas.length > LIMITE };
}

function doMesmoAutor(perda, usuarioId) {
  if (perda.autorId !== usuarioId) throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  return paraTela(perda);
}

async function lerPerda(db, { quantidade, motivo, ...qual }) {
  const produto = await lerProduto(db, qual);
  conferirQuantidades([{ ...produto, quantidade }], 'quantidade');
  return { ...produto, quantidade, motivo: limparTexto(motivo, { field: 'motivo', maximo: 200, opcional: true }) };
}

// O `id` é procurado antes de qualquer regra: reenviar devolve o que está gravado, também a anulada.
async function lancar({ pool, now }, usuarioId, { id, ...digitado }) {
  if (!ehUuid(id)) throw invalido('id');
  return escrever(pool, async (db) => {
    const gravada = await perdaModel.buscar(db, id);
    if (gravada) return { perda: doMesmoAutor(gravada, usuarioId), repetido: true };
    const nova = await perdaModel.criar(db, { id, ...(await lerPerda(db, digitado)), usuarioId, lancadoEm: now() });
    return { perda: doMesmoAutor(await perdaModel.buscar(db, id), usuarioId), repetido: !nova };
  });
}

// De qualquer admin e de qualquer data. Repetir devolve a gravada, com o primeiro motivo.
async function anular({ pool, now }, usuarioId, id, { motivo: digitado }) {
  const motivo = limparTexto(digitado, { field: 'motivo', maximo: 200 });
  if (!ehUuid(id)) throw naoEncontrada();
  return escrever(pool, async (db) => {
    await perdaModel.anular(db, { id, motivo, usuarioId, agora: now() });
    const perda = await perdaModel.buscar(db, id);
    if (!perda) throw naoEncontrada();
    return paraTela(perda);
  });
}

// RN68. A hora e o autor são os do errado.
async function corrigir({ pool, now }, usuarioId, id, { id: novoId, ...digitado }) {
  return escrever(pool, async (db) => {
    const { gravado, repetido } = await trocar(db, {
      model: perdaModel, id, novoId, usuarioId, agora: now(), naoEncontrado: naoEncontrada,
      jaAnulado: 'Esta perda já foi anulada ou corrigida. Confira na lista.',
      async preparar(errada) {
        const certa = await lerPerda(db, digitado);
        conferirMudanca(certa.motivo !== errada.motivo || !mesmosItens([errada], [certa]));
        return comNomeDaEpoca(certa, [errada]);
      },
      gravar: (errada, dados) => perdaModel.criar(db, { ...dados, lancadoEm: errada.lancadoEm }),
    });
    return { perda: paraTela(gravado), repetido };
  });
}

module.exports = { anular, corrigir, lancar, listar };
