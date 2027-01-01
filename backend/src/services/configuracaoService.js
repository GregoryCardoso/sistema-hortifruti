// O horário limite do pedido do cliente (RN04 e RN56). Só o admin vê e muda, e vale para o que chegar depois de salvar.
const { ConflictError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const configuracaoModel = require('../models/configuracaoModel');
const { exemplosDeLimite, MAXIMO_DE_DIAS_ANTES } = require('./dataDeEntrega');
const { travarComoAdmin } = require('./perfilService');

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

// O banco devolve "18:00:00".
const paraTela = ({ limiteDiasAntes, limiteHora, versao }, agora) => ({
  limiteDiasAntes, limiteHora: limiteHora.slice(0, 5), versao, exemplos: exemplosDeLimite(agora),
});

function conferir({ limiteDiasAntes, limiteHora }) {
  if (limiteDiasAntes < 0 || limiteDiasAntes > MAXIMO_DE_DIAS_ANTES) {
    throw new ValidationError('DIAS_INVALIDOS', `Escolha de 0 a ${MAXIMO_DE_DIAS_ANTES} dias antes.`, { field: 'limiteDiasAntes' });
  }
  if (!HORA.test(limiteHora)) throw new ValidationError('HORA_INVALIDA', 'Digite uma hora de 00:00 a 23:59.', { field: 'limiteHora' });
}

const buscar = ({ pool, now }, usuarioId) => lerComo(pool, usuarioId, async (db) => paraTela(await configuracaoModel.buscar(db), now()));

async function alterar({ pool, now }, usuarioId, { versao, ...dados }) {
  conferir(dados);
  return escrever(pool, async (db) => {
    await travarComoAdmin(db, usuarioId);
    const atual = await configuracaoModel.travar(db);
    if (atual.versao !== versao) {
      throw new ConflictError('CONFIGURACAO_MUDOU', 'O horário limite mudou depois que você abriu. Veja como ficou antes de salvar.');
    }
    await configuracaoModel.alterar(db, dados);
    return paraTela(await configuracaoModel.buscar(db), now());
  }, { semConferir: true });
}

module.exports = { alterar, buscar };
