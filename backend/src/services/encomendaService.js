// A encomenda: o que o dono combinou de receber de cada fornecedor (RN67). A coleta abate sozinha, por `abater`.
const { ConflictError, NotFoundError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEmSaoPaulo } = require('../lib/datas');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const encomendaModel = require('../models/encomendaModel');
const fornecedorModel = require('../models/fornecedorModel');
const { invalido } = require('./notaService');
const { conferirValor } = require('./precoService');
const { lerProduto } = require('./produtoEscolhido');
const { conferirQuantidades } = require('./quantidade');

const LIMITE_DAS_ENCERRADAS = 100;

const naoEncontrada = () => new NotFoundError('ENCOMENDA_NAO_ENCONTRADA', 'Encomenda não encontrada.');
const completa = () => new ConflictError('ENCOMENDA_COMPLETA', 'Já chegou tudo desta encomenda.');

function situacaoDe({ falta, canceladoEm }) {
  if (falta <= 0) return 'completa';
  return canceladoEm === null ? 'a_chegar' : 'cancelada';
}

function paraLista(encomenda) {
  const { id, fornecedor, fornecedorAtivo, nome, unidade, conteudo, quantidade, chegou, falta, precoCentavos, encomendadoEm } = encomenda;
  const situacao = situacaoDe(encomenda);
  return { id, fornecedor, fornecedorAtivo, nome, unidade, conteudo, quantidade, chegou, aChegar: situacao === 'a_chegar' ? falta : 0, situacao, precoCentavos, encomendadoEm };
}

const paraTela = (encomenda) => ({
  ...paraLista(encomenda),
  encomendadoPor: encomenda.autor,
  cancelamento: encomenda.canceladoEm && { por: encomenda.canceladoPor, em: encomenda.canceladoEm, motivo: encomenda.motivoCancelamento },
  chegadas: encomenda.chegadas,
  precosAnteriores: encomenda.precosAnteriores,
});

async function listar({ pool, now }, usuarioId, { situacao = 'abertas' }) {
  if (!['abertas', 'encerradas'].includes(situacao)) throw invalido('situacao');
  const abertas = situacao === 'abertas';
  const encomendas = await lerComo(pool, usuarioId, (db) => encomendaModel.listar(db, { abertas, limite: abertas ? null : LIMITE_DAS_ENCERRADAS }));
  return { hoje: diaEmSaoPaulo(now()), encomendas: encomendas.map(paraLista) };
}

async function buscar({ pool }, usuarioId, id) {
  const encomenda = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => encomendaModel.buscar(db, id)));
  if (!encomenda) throw naoEncontrada();
  return paraTela(encomenda);
}

function doMesmoAutor(encomenda, usuarioId) {
  if (encomenda.autorId !== usuarioId) throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  return paraTela(encomenda);
}

// Reenviar com o mesmo `id` devolve o que está gravado, antes de conferir qualquer regra. A hora é a do servidor: é ela que decide o que abate.
async function criar({ pool, now }, usuarioId, { id, fornecedorId, quantidade, precoCentavos, ...qual }) {
  if (!ehUuid(id)) throw invalido('id');
  return escrever(pool, async (db) => {
    const gravada = await encomendaModel.buscar(db, id);
    if (gravada) return { encomenda: doMesmoAutor(gravada, usuarioId), repetido: true };
    const produto = await lerProduto(db, qual);
    conferirQuantidades([{ ...produto, quantidade }], 'quantidade');
    if (precoCentavos !== undefined) conferirValor(precoCentavos, 'precoCentavos');
    const fornecedor = ehUuid(fornecedorId) && (await fornecedorModel.buscar(db, fornecedorId));
    if (!fornecedor) throw new NotFoundError('FORNECEDOR_NAO_ENCONTRADO', 'Fornecedor não encontrado. Escolha outro na lista.', { field: 'fornecedorId' });
    // RN60. Na coleta ele é aceito, porque a mercadoria já foi pega.
    if (!fornecedor.ativo) throw new ConflictError('FORNECEDOR_DESATIVADO', 'Este fornecedor está desativado. Reative para encomendar.', { field: 'fornecedorId' });
    const agora = now();
    const nova = await encomendaModel.criar(db, { id, fornecedorId, ...produto, quantidade, usuarioId, agora });
    if (nova && precoCentavos !== undefined) await encomendaModel.trocarPreco(db, { id, precoCentavos, usuarioId, agora });
    return { encomenda: doMesmoAutor(await encomendaModel.buscar(db, id), usuarioId), repetido: !nova };
  });
}

// Trava só a encomenda e a lê de novo.
async function travada(db, id) {
  await encomendaModel.travar(db, id);
  const encomenda = await encomendaModel.buscar(db, id);
  if (!encomenda) throw naoEncontrada();
  return { encomenda, situacao: situacaoDe(encomenda) };
}

// `vistoCentavos` é o preço que estava na tela. Sem ele, não havia. O anterior fica guardado.
// O que já chegou não muda: o preço vale para o que chegar daqui em diante. Para mudar também, é aqui que se chamaria `compraService.herdar`.
async function definirPreco({ pool, now }, usuarioId, id, { precoCentavos, vistoCentavos = null }) {
  conferirValor(precoCentavos, 'precoCentavos');
  if (!ehUuid(id)) throw naoEncontrada();
  return escrever(pool, async (db) => {
    const { encomenda, situacao } = await travada(db, id);
    if (situacao === 'completa') throw completa();
    if (situacao === 'cancelada') throw new ConflictError('ENCOMENDA_CANCELADA', 'Esta encomenda foi cancelada.');
    if (encomenda.precoCentavos === precoCentavos) return paraTela(encomenda);
    if (encomenda.precoCentavos !== vistoCentavos) {
      throw new ConflictError('PRECO_JA_MUDOU', 'Outra pessoa mudou o preço. Confira e salve de novo.', { field: 'precoCentavos' });
    }
    await encomendaModel.trocarPreco(db, { id, precoCentavos, usuarioId, agora: now() });
    return paraTela(await encomendaModel.buscar(db, id));
  });
}

// Tira só o que falta. Repetir não muda nada.
async function cancelar({ pool, now }, usuarioId, id, { motivo: digitado }) {
  if (!ehUuid(id)) throw naoEncontrada();
  const motivo = limparTexto(digitado, { field: 'motivo', maximo: 200 });
  return escrever(pool, async (db) => {
    const { encomenda, situacao } = await travada(db, id);
    if (encomenda.canceladoEm !== null) return paraTela(encomenda);
    if (situacao === 'completa') throw completa();
    await encomendaModel.cancelar(db, { id, motivo, usuarioId, agora: now() });
    return paraTela(await encomendaModel.buscar(db, id));
  });
}

// Milésimos inteiros: 0,1 + 0,2 Kg não pode deixar resto.
const emMilesimos = (quantidade) => Math.round(quantidade * 1000);

// Vale a hora em que a coleta foi feita, e não a da chegada: abate como se tivesse chegado na hora, do que ainda falta agora.
const serve = ({ encomendadoEm, canceladoEm }, { lancadoEm }) => encomendadoEm <= lancadoEm && (canceladoEm === null || canceladoEm > lancadoEm);

// Do lançamento mais antigo para o mais novo, e da encomenda mais antiga para a mais nova.
// Quem chama já gravou ou anulou a própria linha de `coletas`: a ordem das travas é sempre coleta e depois encomendas.
// Devolve os lançamentos que abateram algo agora, com as encomendas deles ainda travadas.
async function distribuir(db, produto, coletaId) {
  const encomendas = await encomendaModel.travarDoProduto(db, produto);
  if (encomendas.length === 0) return [];
  const chegou = new Map((await encomendaModel.somarChegadas(db, encomendas.map(({ id }) => id))).map((e) => [e.id, e.chegou]));
  const esperando = encomendas.map((e) => ({ ...e, falta: emMilesimos(e.quantidade) - emMilesimos(chegou.get(e.id) ?? 0) })).filter(({ falta }) => falta > 0);
  if (esperando.length === 0) return [];
  const partes = [];
  for (const coleta of await encomendaModel.listarSobras(db, produto, { coletaId, desde: esperando[0].encomendadoEm })) {
    let sobra = emMilesimos(coleta.sobra);
    for (const encomenda of esperando) {
      const quantidade = serve(encomenda, coleta) ? Math.min(sobra, encomenda.falta) : 0;
      if (quantidade === 0) continue;
      sobra -= quantidade;
      encomenda.falta -= quantidade;
      partes.push({ encomendaId: encomenda.id, coletaId: coleta.id, quantidade: quantidade / 1000 });
    }
  }
  if (partes.length > 0) await encomendaModel.abater(db, partes);
  return [...new Set(partes.map((parte) => parte.coletaId))];
}

// Só para o lançamento que acabou de ser gravado, na mesma transação. Nunca o recusa: o que passa da encomenda só sobra.
const abater = (db, lancamento) => distribuir(db, lancamento, lancamento.id);

// Depois de anular um lançamento, na mesma transação: a sobra dos que continuam valendo passa a abater a encomenda que voltou a esperar.
// Sem isso, a mesma mercadoria lançada por duas pessoas continuaria a chegar. Para a encomenda só esperar, basta não chamar.
const passarSobra = (db, lancamento) => distribuir(db, lancamento, null);

module.exports = { abater, buscar, cancelar, criar, definirPreco, listar, passarSobra };
