// "Corrigir" (RN68): anula o errado e grava o certo na mesma transação, com a hora e o autor do errado. Serve à coleta, à venda na pedra e à perda.
const { ConflictError, ValidationError } = require('../errors/AppError');
const { ehUuid } = require('../lib/uuid');
const { invalido } = require('./notaService');

const MOTIVO = 'Corrigido';

const idJaUsado = () => new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');

// O que faz dois itens serem iguais. No escrito à mão, mudar só um acento também é corrigir.
const marca = ({ produtoUnidadeId, unidadeDigitadaId, nome, quantidade, precoCentavos = null }) =>
  JSON.stringify([...(produtoUnidadeId ? [produtoUnidadeId] : [unidadeDigitadaId, nome]), quantidade, precoCentavos]);

// Em qualquer ordem: a dos itens da venda não é guardada.
function mesmosItens(antes, depois) {
  const marcas = (itens) => itens.map(marca).sort().join();
  return marcas(antes) === marcas(depois);
}

function conferirMudanca(mudou) {
  if (!mudou) throw new ValidationError('NADA_MUDOU', 'Nada mudou. Mude o que está errado e salve.');
}

// RN53: o cadastro pode ter mudado desde então. O produto que continua o mesmo fica com o nome, a unidade e o conteúdo do errado.
function comNomeDaEpoca(produto, antigos) {
  const { produtoUnidadeId, unidadeDigitadaId } = produto;
  const antigo = antigos.find((item) => (produtoUnidadeId ? item.produtoUnidadeId === produtoUnidadeId : item.unidadeDigitadaId === unidadeDigitadaId));
  if (!antigo) return produto;
  return produtoUnidadeId ? { ...produto, nome: antigo.nome, unidade: antigo.unidade, conteudo: antigo.conteudo } : { ...produto, unidade: antigo.unidade };
}

// Chamar dentro de `escrever`. `id` é o do errado, e `novoId`, o que o aparelho criou para o certo.
// `preparar(errado)` confere se a pessoa o alcança e se os dados valem, e devolve o que `gravar(errado, dados)` recebe. `gravar` diz se gravou.
async function corrigir(db, { model, id: digitado, novoId, usuarioId, agora, naoEncontrado, jaAnulado, conferirAlcance = () => {}, preparar, gravar }) {
  if (!ehUuid(novoId)) throw invalido('id');
  if (!ehUuid(digitado)) throw naoEncontrado();
  const id = digitado.toLowerCase();
  // Reenviar devolve o que está gravado, antes de conferir qualquer regra, como ao lançar.
  const buscarRepetido = async () => {
    const correcao = await model.buscarCorrecao(db, novoId);
    if (!correcao) return null;
    if (correcao.corrigeId !== id || correcao.corrigidoPorId !== usuarioId) throw idJaUsado();
    return { gravado: await model.buscar(db, novoId), repetido: true };
  };
  // O errado já não vale: foi o mesmo envio, que chegou junto, ou outra pessoa.
  const chegouDepois = async () => {
    const repetido = await buscarRepetido();
    if (!repetido) throw new ConflictError('JA_ANULADO', jaAnulado);
    return repetido;
  };
  const repetido = await buscarRepetido();
  if (repetido) return repetido;
  const errado = await model.buscar(db, id);
  if (!errado) throw naoEncontrado();
  conferirAlcance(errado);
  if (errado.motivoAnulacao !== null) return chegouDepois();
  const dados = await preparar(errado);
  if (!(await model.anular(db, { id, motivo: MOTIVO, usuarioId, agora }))) return chegouDepois();
  // O mesmo `id` novo para outro errado, ao mesmo tempo: nada é anulado.
  if (!(await gravar(errado, { ...dados, id: novoId, corrigeId: id, usuarioId: errado.autorId, agora }))) throw idJaUsado();
  return { gravado: await model.buscar(db, novoId), repetido: false };
}

module.exports = { comNomeDaEpoca, conferirMudanca, corrigir, mesmosItens };
