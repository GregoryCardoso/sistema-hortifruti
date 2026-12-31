// A foto do comprovante de um lançamento. Privada: só o admin vê. Uma por lançamento, e não se troca.
const { randomUUID } = require('crypto');
const { NotFoundError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { limparJpeg } = require('../lib/jpeg');
const { ehUuid } = require('../lib/uuid');
const lancamentoModel = require('../models/lancamentoModel');
const { apagarSeSobrou } = require('./arquivoDeFoto');
const { anulado, naoEncontrado, paraTela, travarEBuscar } = require('./lancamentoService');

const LADO_MAXIMO = 1600;

// O que já tem foto volta como está: reenviar depois de uma resposta perdida é seguro. `null` se ainda falta a foto.
async function jaTem(db, id) {
  const lancamento = await travarEBuscar(db, id);
  if (lancamento.anuladoEm) throw anulado();
  return lancamento.temComprovante ? { lancamento: paraTela(lancamento), repetido: true } : null;
}

async function guardar({ pool, fotos }, id, bytes) {
  if (!ehUuid(id)) throw naoEncontrado();
  // Antes de gravar o arquivo: lançamento que não pode receber foto não deixa nada na pasta.
  const antes = await escrever(pool, (db) => jaTem(db, id));
  if (antes) return antes;

  // Fora da transação: o lançamento não fica travado esperando o disco.
  const caminho = `comprovantes/${randomUUID()}.jpg`;
  await fotos.gravar(caminho, limparJpeg(bytes, LADO_MAXIMO));
  const sobrou = () =>
    apagarSeSobrou({ pool, fotos }, caminho, async (db) => {
      await lancamentoModel.travar(db, id);
      return (await lancamentoModel.buscarComprovante(db, id)) === caminho;
    });
  let resultado;
  try {
    resultado = await escrever(pool, async (db) => {
      const repetido = await jaTem(db, id);
      if (repetido) return repetido;
      await lancamentoModel.guardarComprovante(db, id, caminho);
      return { lancamento: paraTela(await lancamentoModel.buscar(db, id)), repetido: false };
    });
  } catch (err) {
    await sobrou();
    throw err;
  }
  if (resultado.repetido) await sobrou();
  return resultado;
}

// Também a do anulado. Quem não pode ver o lançamento não acha a foto.
async function ler({ pool, fotos }, usuarioId, id) {
  const caminho = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => lancamentoModel.buscarComprovante(db, id)));
  const bytes = caminho && (await fotos.ler(caminho));
  if (!bytes) throw new NotFoundError('FOTO_NAO_ENCONTRADA', 'Foto não encontrada.');
  return bytes;
}

module.exports = { guardar, ler };
