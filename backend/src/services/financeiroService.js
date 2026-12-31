// O Financeiro do dono (RN33, RN36 a RN48). Nada é gravado aqui, e o resultado e o caixa vêm prontos de `resumo_financeiro`.
// Cada resposta é lida em um instante só: os números de uma tela batem entre si.
const { lerComo } = require('../config/transacao');
const { diaEmSaoPaulo } = require('../lib/datas');
const { porNome, porNomeEUnidade } = require('../lib/ordem');
const financeiroModel = require('../models/financeiroModel');
const fornecedorModel = require('../models/fornecedorModel');
const lancamentoModel = require('../models/lancamentoModel');
const pagamentoModel = require('../models/pagamentoModel');
const { paraTela } = require('./lancamentoService');
const { invalido } = require('./notaService');
const { lerPeriodo } = require('./periodo');

const somar = (lista, campo) => lista.reduce((soma, linha) => soma + linha[campo], 0);
const ler = (pool, usuarioId, fn) => lerComo(pool, usuarioId, fn, { mesmoInstante: true });

async function lerNumeros(db, { inicio, fim }) {
  const conta = await financeiroModel.resumir(db, { inicio, fim });
  // Zeros enganariam: sem a conta, a tela mostra erro.
  if (!conta) throw new Error('resumo_financeiro não devolveu nada: quem pediu não é mais admin.');
  return {
    inicio, fim,
    notasCentavos: conta.vendidoNotasCentavos, pedraCentavos: conta.vendidoPedraCentavos, receitasCentavos: conta.receitasAvulsasCentavos,
    comprasCentavos: conta.comprasCentavos, despesasCentavos: conta.despesasCentavos, resultadoCentavos: conta.resultadoCentavos,
    entrouCentavos: conta.entrouCentavos, saiuCentavos: conta.saiuCentavos, movimentoCentavos: conta.movimentoCaixaCentavos,
  };
}

// O total e o crédito ficam lado a lado: o crédito só entra quando o admin usa (RN28).
async function lerAReceber(db) {
  const notas = await financeiroModel.listarNotasAReceber(db);
  const creditos = await pagamentoModel.listarCreditos(db);
  const creditoDe = new Map(creditos.map(({ id, creditoCentavos }) => [id, creditoCentavos]));
  const clientes = new Map();
  for (const { clienteId, cliente, ativo, ...nota } of notas) {
    if (!clientes.has(clienteId)) clientes.set(clienteId, { id: clienteId, nome: cliente, ativo, saldoCentavos: 0, creditoCentavos: creditoDe.get(clienteId) ?? 0, notas: [] });
    const dele = clientes.get(clienteId);
    dele.notas.push(nota);
    dele.saldoCentavos += nota.saldoCentavos;
  }
  // As notas já vêm da mais antiga para a mais nova.
  const desde = ({ notas: [primeira] }) => primeira.dataEntrega;
  const emOrdem = [...clientes.values()].sort((a, b) => (desde(a) === desde(b) ? porNome(a, b) : desde(a) < desde(b) ? -1 : 1));
  return { totalCentavos: somar(notas, 'saldoCentavos'), creditoCentavos: somar(creditos, 'creditoCentavos'), clientes: emOrdem };
}

// O adiantado a um fornecedor não abate o que se deve a outro (RN62).
async function lerAPagar(db) {
  const despesas = (await lancamentoModel.listarAPagar(db)).map(paraTela);
  const fornecedores = (await fornecedorModel.listar(db))
    .filter(({ faltaPagarCentavos }) => faltaPagarCentavos > 0)
    .map(({ id, nome, faltaPagarCentavos, semPreco }) => ({ id, nome, faltaPagarCentavos, semPreco }))
    .sort(porNome);
  return { totalCentavos: somar(despesas, 'valorCentavos') + somar(fornecedores, 'faltaPagarCentavos'), despesas, fornecedores };
}

// A receber e a pagar são de hoje, de todos os meses, e saem das mesmas contas das duas listas.
async function verResumo({ pool, now }, usuarioId, pedido) {
  const hoje = diaEmSaoPaulo(now());
  const { anterior, ...atual } = lerPeriodo(pedido, hoje);
  return ler(pool, usuarioId, async (db) => ({
    hoje,
    atual: await lerNumeros(db, atual),
    anterior: await lerNumeros(db, anterior),
    semDespesa: !(await lancamentoModel.temDespesa(db, atual)),
    comprasSemPreco: await financeiroModel.contarComprasSemPreco(db, atual),
    retiradas: (await lancamentoModel.somarRetiradas(db, atual)).sort(porNome),
    aReceberCentavos: somar(await financeiroModel.listarNotasAReceber(db), 'saldoCentavos'),
    aPagarCentavos: (await lerAPagar(db)).totalCentavos,
  }));
}

const listarAReceber = ({ pool }, usuarioId) => ler(pool, usuarioId, lerAReceber);

async function listarAPagar({ pool, now }, usuarioId) {
  return { hoje: diaEmSaoPaulo(now()), ...(await ler(pool, usuarioId, lerAPagar)) };
}

const FORMAS = ['pixCentavos', 'dinheiroCentavos', 'cartaoCentavos', 'totalCentavos'];
const porForma = (conta) => Object.fromEntries(FORMAS.map((forma) => [forma, conta(forma)]));
const NADA = porForma(() => 0);
const juntar = (partes) => porForma((forma) => somar(partes, forma));
const tirar = (de, quanto) => porForma((forma) => de[forma] - quanto[forma]);

// Só o que veio de venda. O estornado sai de quem tinha recebido, à parte: o recebido do dia original não muda.
async function verRecebidoPorPessoa({ pool, now }, usuarioId, pedido) {
  const hoje = diaEmSaoPaulo(now());
  const { inicio, fim } = lerPeriodo(pedido, hoje);
  const linhas = await ler(pool, usuarioId, (db) => financeiroModel.somarRecebidoPorPessoa(db, { inicio, fim }));
  const pessoas = new Map();
  for (const { fonte, id, nome, ...formas } of linhas) {
    // Pelo id: duas pessoas podem ter o mesmo nome.
    if (!pessoas.has(id)) pessoas.set(id, { id, nome, notas: NADA, pedra: NADA, estornado: NADA });
    pessoas.get(id)[fonte] = formas;
  }
  const emOrdem = [...pessoas.values()].sort(porNome).map(({ estornado, ...pessoa }) => {
    const recebeu = juntar([pessoa.notas, pessoa.pedra]);
    return { ...pessoa, recebeu, estornado, fica: tirar(recebeu, estornado) };
  });
  const total = (campo) => juntar(emOrdem.map((pessoa) => pessoa[campo]));
  return { hoje, inicio, fim, pessoas: emOrdem, total: { recebeu: total('recebeu'), estornado: total('estornado'), fica: total('fica') } };
}

const ORIGENS = ['todas', 'notas', 'pedra'];

// Do maior valor para o menor. Quantidade não ordena: 100 molhos e 100 caixas não se comparam.
async function verMaisVendidos({ pool, now }, usuarioId, { origem: pedida, ...pedido }) {
  const origem = pedida || 'todas';
  if (!ORIGENS.includes(origem)) throw invalido('origem');
  const hoje = diaEmSaoPaulo(now());
  const { inicio, fim } = lerPeriodo(pedido, hoje);
  return ler(pool, usuarioId, async (db) => {
    const produtos = await financeiroModel.somarVendidos(db, { inicio, fim, origem });
    return {
      hoje, inicio, fim, origem,
      totalCentavos: somar(produtos, 'valorCentavos'),
      soComTotalCentavos: origem === 'notas' ? 0 : await financeiroModel.somarSoComTotal(db, { inicio, fim }),
      produtos: produtos.sort((a, b) => b.valorCentavos - a.valorCentavos || porNomeEUnidade(a, b)),
    };
  });
}

module.exports = { listarAPagar, listarAReceber, verMaisVendidos, verRecebidoPorPessoa, verResumo };
