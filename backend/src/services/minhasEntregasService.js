// O que o fornecedor entregou, o que recebeu e quanto tem a receber (RN65). Só leitura, e só o dele: quem ele é vem da sessão.
// Não reaproveita a resposta do dono: um campo novo lá apareceria aqui sem ninguém decidir.
const { AppError } = require('../errors/AppError');
const { lerComo } = require('../config/transacao');
const { diaEmSaoPaulo } = require('../lib/datas');
const minhasEntregasModel = require('../models/minhasEntregasModel');
const { juntarMeses, limparMes } = require('./mesDaConta');

// Anulada e estornado vão, sem motivo, para a tela mostrar riscados. Para não irem mais, basta filtrar as duas listas em `ver`.
// O preço vai assim que é posto, porque já conta no saldo.
const entregaParaTela = ({ id, lancadoEm, nome, unidade, conteudo, quantidade, precoCentavos, totalCentavos, anulada }) => ({
  id, dia: diaEmSaoPaulo(lancadoEm), nome, unidade, conteudo, quantidade, precoCentavos, totalCentavos, anulada,
});
const recebimentoParaTela = ({ id, pagoEm, valorCentavos, metodo, estornado }) => ({ id, pagoEm, valorCentavos, metodo, estornado });

// Os totais são de todo o histórico, e as listas, só do mês. Sem `mes`, vale o de hoje.
async function ver({ pool, now }, usuarioId, { mes: pedido }) {
  const hoje = diaEmSaoPaulo(now());
  const { mes, inicio } = limparMes(pedido, hoje);
  return lerComo(
    pool,
    usuarioId,
    async (db) => {
      const conta = await minhasEntregasModel.buscarConta(db);
      // O acesso foi cortado entre conferir a sessão e ler.
      if (!conta) throw new AppError(401, 'SEM_SESSAO', 'Entre de novo para continuar.');
      return {
        hoje,
        fornecedor: conta.nome,
        entregueCentavos: conta.compradoCentavos,
        recebidoCentavos: conta.pagoCentavos,
        aReceberCentavos: conta.faltaPagarCentavos,
        semPreco: conta.semPreco,
        mes,
        meses: juntarMeses(await minhasEntregasModel.listarMeses(db), hoje),
        entregas: (await minhasEntregasModel.listarEntregas(db, inicio)).map(entregaParaTela),
        recebimentos: (await minhasEntregasModel.listarRecebimentos(db, inicio)).map(recebimentoParaTela),
      };
    },
    { mesmoInstante: true }
  );
}

module.exports = { ver };
