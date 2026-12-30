// O preço de compra: quanto o dono pagou por unidade em cada lançamento da coleta (RN61). Só o admin põe e vê.
const { ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEmSaoPaulo } = require('../lib/datas');
const { juntarNomes, porNome } = require('../lib/ordem');
const { ehUuid } = require('../lib/uuid');
const compraModel = require('../models/compraModel');
const { invalido } = require('./notaService');
const { conferirDia } = require('./painelService');
const { conferirValor } = require('./precoService');

const MAXIMO_DE_LINHAS = 200;

// Sem `data`, os sem preço de todos os dias, só os mais novos.
async function ver({ pool, now }, usuarioId, { data }) {
  const hoje = diaEmSaoPaulo(now());
  if (data !== undefined) {
    conferirDia(data);
    if (data > hoje) throw new ValidationError('DATA_INVALIDA', 'Escolha até hoje.', { field: 'data' });
  }
  const { linhas, semPreco } = await lerComo(pool, usuarioId, async (db) => {
    const { quantos, ids } = await compraModel.buscarSemPreco(db, data === undefined ? MAXIMO_DE_LINHAS : 0);
    return { linhas: await compraModel.listar(db, data === undefined ? { ids } : { data }), semPreco: quantos };
  });
  const temMais = data === undefined && semPreco > MAXIMO_DE_LINHAS;
  const fornecedores = new Map();
  for (const { fornecedorId, fornecedor, precoCentavos, daEncomenda, anteriorCentavos, totalCentavos, ...lancamento } of linhas) {
    if (!fornecedores.has(fornecedorId)) fornecedores.set(fornecedorId, { id: fornecedorId, nome: fornecedor, totalCentavos: 0, semPreco: 0, lancamentos: [] });
    const dele = fornecedores.get(fornecedorId);
    dele.lancamentos.push({ ...lancamento, precoCentavos, daEncomenda, anteriorCentavos, totalCentavos });
    // Soma os totais já arredondados: somar as quantidades antes daria outro valor.
    dele.totalCentavos += totalCentavos ?? 0;
    dele.semPreco += Number(precoCentavos === null);
  }
  return { hoje, data: data ?? null, semPreco, temMais, fornecedores: [...fornecedores.values()].sort(porNome) };
}

function limparPrecos(precos) {
  if (precos.length === 0) throw new ValidationError('SEM_PRECO_NOVO', 'Digite ao menos um preço.', { field: 'precos' });
  if (precos.length > MAXIMO_DE_LINHAS || !precos.every((preco) => ehUuid(preco.lancamentoId))) throw invalido('precos');
  const limpos = precos.map(({ lancamentoId, precoCentavos, vistoCentavos = null }) => {
    conferirValor(precoCentavos, 'precos');
    // O mesmo id em maiúsculas é o mesmo lançamento.
    return { lancamentoId: lancamentoId.toLowerCase(), precoCentavos, vistoCentavos };
  });
  if (new Set(limpos.map((preco) => preco.lancamentoId)).size < limpos.length) throw invalido('precos');
  return limpos;
}

// Tudo ou nada. Preço igual ao atual não vira linha nova: repetir depois de uma resposta perdida não muda nada.
// `vistoCentavos` é o preço que estava na tela. Sem ele, não havia.
async function definirPrecos({ pool, now }, usuarioId, corpo) {
  const precos = limparPrecos(corpo.precos);
  const ids = precos.map((preco) => preco.lancamentoId);
  return escrever(pool, async (db) => {
    await compraModel.travarParaPorPrecos(db);
    const lancamentos = new Map((await compraModel.travarLancamentos(db, ids)).map((lancamento) => [lancamento.id, lancamento]));
    if (lancamentos.size < ids.length) throw new NotFoundError('LANCAMENTO_NAO_ENCONTRADO', 'Lançamento não encontrado.', { field: 'precos' });
    const nomes = (quais) => juntarNomes(new Set(quais.map((id) => `${lancamentos.get(id).nome}, de ${lancamentos.get(id).fornecedor}`)));
    const recusar = (code, texto, quais) => {
      if (quais.length > 0) throw new ConflictError(code, `${texto}: ${nomes(quais)}. Confira e salve de novo.`, { field: 'precos' });
    };
    recusar('LANCAMENTO_ANULADO', 'Foi anulado depois que você abriu', ids.filter((id) => lancamentos.get(id).anuladoEm !== null));
    const atuais = new Map((await compraModel.buscarPrecos(db, ids)).map((atual) => [atual.lancamentoId, atual.precoCentavos]));
    const atual = ({ lancamentoId }) => atuais.get(lancamentoId) ?? null;
    const novos = precos.filter((preco) => preco.precoCentavos !== atual(preco));
    recusar('PRECO_JA_MUDOU', 'Outra pessoa mudou o preço', novos.filter((preco) => preco.vistoCentavos !== atual(preco)).map((preco) => preco.lancamentoId));
    if (novos.length > 0) await compraModel.trocarPrecos(db, { precos: novos, usuarioId, agora: now() });
    return { precosSalvos: novos.length };
  });
}

// 400, e não 403: na fila do aparelho, "sem permissão" pararia todos os outros envios.
function conferirPrecoAoLancar(precoCentavos, { papel }) {
  if (papel !== 'admin') throw new ValidationError('PRECO_SO_DO_DONO', 'Só o dono põe o preço. Lance de novo sem ele.', { field: 'precoCentavos' });
  conferirValor(precoCentavos, 'precoCentavos');
}

// O preço que o lançamento recebe das encomendas que abateu, ou nada: só se todas têm preço e ele é o mesmo.
// Vale para o lançamento inteiro, também para a parte que passou da encomenda. Para deixar sem preço quem tem sobra, é só aqui que se muda.
function precoDasEncomendas(abatidas) {
  const [primeira] = abatidas;
  return primeira.precoCentavos !== null && abatidas.every((abatida) => abatida.precoCentavos === primeira.precoCentavos) ? primeira : null;
}

// Para os lançamentos que acabaram de abater, com as encomendas ainda travadas: ao chegar, ou quando a sobra passou a abater porque outro foi anulado.
// Só quem está sem preço recebe: o que já tem um, posto pelo admin ou herdado antes, continua igual. É cópia: mudar o da encomenda depois não muda este.
async function herdar(db, ids, agora) {
  if (ids.length === 0) return;
  const porLancamento = new Map();
  for (const { lancamentoId, ...abatida } of await compraModel.listarAbatidasSemPreco(db, ids)) porLancamento.set(lancamentoId, [...(porLancamento.get(lancamentoId) ?? []), abatida]);
  const precos = [...porLancamento].flatMap(([lancamentoId, abatidas]) => {
    const preco = precoDasEncomendas(abatidas);
    return preco ? [{ lancamentoId, ...preco }] : [];
  });
  if (precos.length > 0) await compraModel.herdarPrecos(db, { precos, agora });
}

module.exports = { conferirPrecoAoLancar, definirPrecos, herdar, ver };
