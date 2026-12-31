// Quanto foi comprado de cada fornecedor, quanto foi pago e quanto falta pagar (RN62). Só o admin vê, paga e estorna.
// O pagamento abate o total do fornecedor, e não um lançamento. Não há saldo guardado: a conta é sempre a da visão `fornecedores_resumo`.
// Por isso também não há trava: pagar, pôr preço e anular gravam cada um a sua linha, em qualquer ordem.
const { ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEmSaoPaulo, ehDia } = require('../lib/datas');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const fornecedorModel = require('../models/fornecedorModel');
const pagamentoModel = require('../models/pagamentoFornecedorModel');
const { naoEncontrado } = require('./fornecedorService');
const { invalido } = require('./notaService');

// R$ 999.999,99
const VALOR_MAXIMO = 99_999_999;
const METODOS = ['pix', 'dinheiro', 'cartao', 'cheque'];

const pagamentoNaoEncontrado = () => new NotFoundError('PAGAMENTO_NAO_ENCONTRADO', 'Pagamento não encontrado.');
const mesDe = (dia) => dia.slice(0, 7);

const paraTela = ({ id, valorCentavos, metodo, pagoEm, lancadoPor, lancadoEm, estornadoPor, estornadoEm, motivoEstorno }) => ({
  id, valorCentavos, metodo, pagoEm, lancadoPor, lancadoEm, estorno: estornadoEm && { por: estornadoPor, em: estornadoEm, motivo: motivoEstorno },
});

const lancamentoParaTela = ({ anuladoPor, anuladoEm, motivoAnulacao, ...lancamento }) => ({
  ...lancamento, anulacao: anuladoEm && { por: anuladoPor, em: anuladoEm, motivo: motivoAnulacao },
});

// Os totais são de todo o histórico, e as listas, só do mês. Sem `mes`, vale o de hoje.
async function verConta({ pool, now }, usuarioId, id, { mes: pedido }) {
  const hoje = diaEmSaoPaulo(now());
  const mes = pedido ?? mesDe(hoje);
  const inicio = `${mes}-01`;
  // O ano zero não existe no banco.
  if (!ehDia(inicio) || inicio < '0001') throw invalido('mes');
  if (!ehUuid(id)) throw naoEncontrado();
  return lerComo(
    pool,
    usuarioId,
    async (db) => {
      const fornecedor = await fornecedorModel.buscar(db, id);
      if (!fornecedor) throw naoEncontrado();
      const { nome, telefone, ativo } = fornecedor;
      const doMes = { fornecedorId: id, inicio };
      const totais = await pagamentoModel.buscarResumo(db, id);
      const meses = new Set([mesDe(hoje), ...(await pagamentoModel.listarMeses(db, id))]);
      const lancamentos = (await pagamentoModel.listarLancamentos(db, doMes)).map(lancamentoParaTela);
      const pagamentos = (await pagamentoModel.listarPagamentos(db, doMes)).map(paraTela);
      return { hoje, fornecedor: { id: fornecedor.id, nome, telefone, ativo }, ...totais, mes, meses: [...meses].sort().reverse(), lancamentos, pagamentos };
    },
    { mesmoInstante: true }
  );
}

// O que está gravado com este `id`, só para quem lançou e no mesmo fornecedor. Também o estornado: reenviar não o revive.
function doMesmo(pagamento, { usuarioId, fornecedorId }) {
  if (pagamento.autorId !== usuarioId || pagamento.fornecedorId !== fornecedorId.toLowerCase()) {
    throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  }
  return paraTela(pagamento);
}

// Pode passar do que falta, e não precisa haver compra. Fornecedor desativado também recebe (RN60).
function conferir({ valorCentavos, metodo, pagoEm }, hoje) {
  if (valorCentavos < 1 || valorCentavos > VALOR_MAXIMO) throw new ValidationError('VALOR_INVALIDO', 'Use um valor de R$ 0,01 a R$ 999.999,99.', { field: 'valorCentavos' });
  if (!METODOS.includes(metodo)) throw new ValidationError('METODO_INVALIDO', 'Escolha Pix, dinheiro, cartão ou cheque.', { field: 'metodo' });
  if (!ehDia(pagoEm) || pagoEm < '0001') throw invalido('pagoEm');
  if (pagoEm > hoje) throw new ValidationError('DATA_INVALIDA', 'Escolha até hoje.', { field: 'pagoEm' });
}

// O `id` é procurado antes de qualquer regra: reenviar devolve o que está gravado.
async function pagar({ pool, now }, usuarioId, fornecedorId, { id, ...dados }) {
  if (!ehUuid(id)) throw invalido('id');
  const agora = now();
  const dono = { usuarioId, fornecedorId };
  return escrever(pool, async (db) => {
    const gravado = await pagamentoModel.buscar(db, id);
    if (gravado) return { pagamento: doMesmo(gravado, dono), repetido: true };
    if (!ehUuid(fornecedorId) || !(await fornecedorModel.buscar(db, fornecedorId))) throw naoEncontrado();
    conferir(dados, diaEmSaoPaulo(agora));
    const novo = await pagamentoModel.criar(db, { id, ...dados, ...dono, agora });
    return { pagamento: doMesmo(await pagamentoModel.buscar(db, id), dono), repetido: !novo };
  });
}

// De qualquer admin. Repetir devolve o gravado, com o primeiro motivo.
async function estornar({ pool, now }, usuarioId, { id: fornecedorId, pagamentoId }, { motivo: digitado }) {
  const motivo = limparTexto(digitado, { field: 'motivo', maximo: 200 });
  if (!ehUuid(pagamentoId)) throw pagamentoNaoEncontrado();
  return escrever(pool, async (db) => {
    const pagamento = await pagamentoModel.buscar(db, pagamentoId);
    if (pagamento?.fornecedorId !== fornecedorId.toLowerCase()) throw pagamentoNaoEncontrado();
    await pagamentoModel.estornar(db, { id: pagamentoId, motivo, usuarioId, agora: now() });
    return paraTela(await pagamentoModel.buscar(db, pagamentoId));
  });
}

module.exports = { estornar, pagar, verConta };
