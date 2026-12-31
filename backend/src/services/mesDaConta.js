// O mês de uma conta de fornecedor, na tela do dono e na do próprio fornecedor. Só isto é comum às duas: as respostas nunca se misturam.
const { ehDia } = require('../lib/datas');
const { invalido } = require('./notaService');

const mesDe = (dia) => dia.slice(0, 7);

// AAAA-MM. Vazio é o mês de `hoje`. Devolve também o primeiro dia dele.
function limparMes(pedido, hoje) {
  const mes = pedido ?? mesDe(hoje);
  const inicio = `${mes}-01`;
  // O ano zero não existe no banco.
  if (!ehDia(inicio) || inicio < '0001') throw invalido('mes');
  return { mes, inicio };
}

// Os que têm algo e sempre o de hoje, do mais novo para o mais antigo.
const juntarMeses = (comAlgo, hoje) => [...new Set([mesDe(hoje), ...comAlgo])].sort().reverse();

module.exports = { juntarMeses, limparMes };
