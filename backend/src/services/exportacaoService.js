// Os quatro arquivos do mês para o contador. Só o admin (RN33). Vai só o que conta no mês: a soma bate com `resumo_financeiro`.
// CPF, CNPJ, telefone e endereço não vão em nenhum.
const { ValidationError } = require('../errors/AppError');
const { lerComo } = require('../config/transacao');
const { dinheiro, escreverCsv, quantidade } = require('../lib/csv');
const { diaEmSaoPaulo, ehDia } = require('../lib/datas');
const exportacaoModel = require('../models/exportacaoModel');
const { lerPeriodo } = require('./periodo');

const AVISO = 'Controle interno, sem valor fiscal'; // RN51
const FORMAS = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão', cheque: 'Cheque' };
const SITUACOES = { a_confirmar: 'A confirmar', pendente: 'Pendente', parcial: 'Parcial', pago: 'Pago' };
const TIPOS = { despesa: 'Despesa', receita_avulsa: 'Outra receita', retirada: 'Retirada' };

function lerMes(mes, hoje) {
  if (!mes) throw new ValidationError('CAMPO_OBRIGATORIO', 'Preencha este campo.', { field: 'mes' });
  const inicio = `${mes}-01`;
  if (ehDia(inicio) && inicio > hoje) throw new ValidationError('DATA_INVALIDA', 'Escolha até o mês de hoje.', { field: 'mes' });
  return lerPeriodo({ mes }, hoje);
}

const COLUNAS_DAS_NOTAS = [
  ['Número', 'numero'], ['Data da entrega', 'dataEntrega', 'dia'], ['Cliente', 'cliente'],
  ['Total', 'totalCentavos', 'dinheiro'], ['Pago', 'pagoCentavos', 'dinheiro'], ['Falta', 'saldoCentavos', 'dinheiro'], ['Situação', 'situacao'], ['Aviso', 'aviso'],
];
const linhaDaNota = (nota) => ({ ...nota, situacao: SITUACOES[nota.situacaoPagamento], aviso: AVISO });

const COLUNAS_DOS_RECEBIMENTOS = [
  ['Tipo', 'tipo'], ['Data', 'data', 'dia'], ['Hora', 'em', 'hora'], ['Cliente', 'cliente'], ['Forma', 'forma'],
  ['Entrou', 'entrouCentavos', 'dinheiro'], ['Saiu', 'saiuCentavos', 'dinheiro'], ['Recebido por', 'recebidoPor'], ['Notas', 'notas'], ['Motivo do estorno', 'motivo'],
];

// RN38: o recebimento fica no dia dele, e o estorno, no dia em que foi feito. No mesmo mês, são duas linhas.
function linhasDosPagamentos(pagamentos, noMes) {
  const linhas = pagamentos.flatMap(({ cliente, valorCentavos, metodo, recebidoEm, recebidoPor, estornadoEm, motivoEstorno, notas }) => {
    const comum = { cliente, forma: FORMAS[metodo], recebidoPor, notas: notas.join(', ') };
    return [
      { ...comum, tipo: 'Recebimento', em: recebidoEm, entrouCentavos: valorCentavos, saiuCentavos: 0 },
      ...(estornadoEm ? [{ ...comum, tipo: 'Estorno', em: estornadoEm, entrouCentavos: 0, saiuCentavos: valorCentavos, motivo: motivoEstorno }] : []),
    ];
  });
  return linhas.map((linha) => ({ ...linha, data: diaEmSaoPaulo(linha.em) })).filter(({ data }) => noMes(data)).sort((a, b) => a.em - b.em);
}

const COLUNAS_DA_PEDRA = [
  ['Data', 'data', 'dia'], ['Hora', 'vendidaEm', 'hora'], ['Pix', 'pixCentavos', 'dinheiro'], ['Dinheiro', 'dinheiroCentavos', 'dinheiro'], ['Cartão', 'cartaoCentavos', 'dinheiro'],
  ['Total', 'totalCentavos', 'dinheiro'], ['Vendido por', 'vendidoPor'], ['Produtos', 'produtos'],
];
const produtoPorExtenso = (item) => `${quantidade(item.quantidade)} ${item.unidade} de ${item.nome}`;
const linhaDaPedra = ({ itens, ...venda }) => ({
  ...venda, produtos: itens.map((item) => `${produtoPorExtenso(item)} a ${dinheiro(item.precoCentavos)}`).join(', ') || 'Só o total',
});

const COLUNAS_DOS_LANCAMENTOS = [
  ['Tipo', 'tipo'], ['Categoria', 'categoria'], ['Descrição', 'descricao'], ['Pessoa', 'pessoa'], ['Data', 'data', 'dia'], ['Pago em', 'pagoEm', 'dia'], ['Forma', 'forma'], ['Valor', 'valorCentavos', 'dinheiro'],
  ['Receita do mês', 'receita', 'dinheiro'], ['Despesa do mês', 'despesa', 'dinheiro'], ['Entrou no caixa', 'entrou', 'dinheiro'], ['Saiu do caixa', 'saiu', 'dinheiro'],
];
const NADA = { receita: 0, despesa: 0, entrou: 0, saiu: 0 };

// RN36 e RN37: o resultado olha o dia em que aconteceu, e o caixa, o dia em que foi pago. O que é de outro mês fica em zero.
function linhaDoLancamento({ tipo, socio, metodo, ...lancamento }, noMes) {
  const { valorCentavos, data, pagoEm } = lancamento;
  const [aconteceu, pagou] = [noMes(data) ? valorCentavos : 0, pagoEm && noMes(pagoEm) ? valorCentavos : 0];
  const conta = {
    despesa: { despesa: aconteceu, saiu: pagou },
    receita_avulsa: { receita: aconteceu, entrou: pagou },
    retirada: { saiu: pagou },
  };
  return { ...lancamento, tipo: TIPOS[tipo], pessoa: socio, forma: FORMAS[metodo], ...NADA, ...conta[tipo] };
}

const linhaDaCompra = ({ fornecedor, valorCentavos, lancadoEm, ...item }) => ({
  tipo: 'Compra da coleta', descricao: produtoPorExtenso(item), pessoa: fornecedor, data: diaEmSaoPaulo(lancadoEm), valorCentavos, ...NADA, despesa: valorCentavos,
});

// O estorno volta para o caixa no dia dele. `Pago em` continua sendo o dia do pagamento.
function linhasDoFornecedor(pagamentos, noMes) {
  const linha = ({ fornecedor, metodo, pagoEm, valorCentavos }) => ({ pessoa: fornecedor, forma: FORMAS[metodo], pagoEm, valorCentavos, ...NADA });
  const pagos = pagamentos.map((um) => ({ ...linha(um), tipo: 'Pagamento a fornecedor', data: um.pagoEm, saiu: um.valorCentavos }));
  const estornados = pagamentos
    .filter(({ estornadoEm }) => estornadoEm)
    .sort((a, b) => a.estornadoEm - b.estornadoEm)
    .map((um) => ({ ...linha(um), tipo: 'Estorno de pagamento a fornecedor', data: diaEmSaoPaulo(um.estornadoEm), entrou: um.valorCentavos }));
  return [...pagos, ...estornados].filter(({ data }) => noMes(data));
}

// As consultas são do mesmo instante: um pagamento lançado no meio entra em todos os arquivos ou em nenhum.
async function exportar({ pool, now }, usuarioId, { mes }) {
  const hoje = diaEmSaoPaulo(now());
  const periodo = lerMes(mes, hoje);
  const noMes = (dia) => dia >= periodo.inicio && dia <= periodo.fim;
  const lido = await lerComo(
    pool,
    usuarioId,
    async (db) => ({
      notas: await exportacaoModel.listarNotas(db, periodo),
      pagamentos: await exportacaoModel.listarPagamentos(db, periodo),
      vendas: await exportacaoModel.listarVendasPedra(db, periodo),
      lancamentos: await exportacaoModel.listarLancamentos(db, periodo),
      compras: await exportacaoModel.listarCompras(db, periodo),
      aoFornecedor: await exportacaoModel.listarPagamentosAoFornecedor(db, periodo),
    }),
    { mesmoInstante: true }
  );
  const lancamentos = [
    ...lido.lancamentos.map((lancamento) => linhaDoLancamento(lancamento, noMes)),
    ...lido.compras.map(linhaDaCompra),
    ...linhasDoFornecedor(lido.aoFornecedor, noMes),
  ];
  const arquivo = (nome, titulo, colunas, linhas) => ({ nome: `${mes}-${nome}.csv`, titulo, linhas: linhas.length, conteudo: escreverCsv(colunas, linhas) });
  return {
    mes,
    mesAberto: mes === hoje.slice(0, 7),
    arquivos: [
      arquivo('notas', 'Notas', COLUNAS_DAS_NOTAS, lido.notas.map(linhaDaNota)),
      arquivo('recebimentos-e-estornos', 'Recebimentos e estornos', COLUNAS_DOS_RECEBIMENTOS, linhasDosPagamentos(lido.pagamentos, noMes)),
      arquivo('vendas-na-pedra', 'Vendas na pedra', COLUNAS_DA_PEDRA, lido.vendas.map(linhaDaPedra)),
      arquivo('lancamentos', 'Lançamentos', COLUNAS_DOS_LANCAMENTOS, lancamentos),
    ],
  };
}

module.exports = { exportar };
