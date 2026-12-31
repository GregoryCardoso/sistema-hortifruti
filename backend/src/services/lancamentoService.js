// Despesa, outra receita e retirada (RN33 a RN40). Só o admin vê, lança, marca como paga e anula.
// Nota, venda na pedra, compra da Coleta e pagamento ao fornecedor não passam por aqui: `resumo_financeiro` já os soma sozinho.
const { ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEmSaoPaulo, ehDia } = require('../lib/datas');
const { porNome } = require('../lib/ordem');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const lancamentoModel = require('../models/lancamentoModel');
const { invalido } = require('./notaService');

// R$ 999.999,99
const VALOR_MAXIMO = 99_999_999;
const TIPOS = ['despesa', 'receita_avulsa', 'retirada'];
const METODOS = ['pix', 'dinheiro', 'cartao'];

const naoEncontrado = () => new NotFoundError('LANCAMENTO_NAO_ENCONTRADO', 'Lançamento não encontrado.');
const anulado = () => new ConflictError('LANCAMENTO_ANULADO', 'Este lançamento foi anulado.');
const mesDe = (dia) => dia.slice(0, 7);

const CAMPOS = ['id', 'tipo', 'categoria', 'descricao', 'valorCentavos', 'data', 'pagoEm', 'metodo', 'socio', 'temComprovante', 'criadoPor', 'criadoEm', 'pagoPor'];

const paraTela = (lancamento) => ({
  ...Object.fromEntries(CAMPOS.map((campo) => [campo, lancamento[campo]])),
  anulacao: lancamento.anuladoEm && { por: lancamento.anuladoPor, em: lancamento.anuladoEm, motivo: lancamento.motivoAnulacao },
});

// Todo admin ativo pode ter retirado.
async function verOpcoes({ pool, now }, usuarioId) {
  return lerComo(pool, usuarioId, async (db) => ({
    hoje: diaEmSaoPaulo(now()),
    categorias: (await lancamentoModel.listarCategorias(db)).sort(porNome),
    socios: (await lancamentoModel.listarSocios(db)).sort(porNome),
  }));
}

// Do mês em que aconteceram, com os anulados. Sem `mes`, vale o de hoje.
async function listar({ pool, now }, usuarioId, { mes: pedido }) {
  const hoje = diaEmSaoPaulo(now());
  const mes = pedido ?? mesDe(hoje);
  const inicio = `${mes}-01`;
  // O ano zero não existe no banco.
  if (!ehDia(inicio) || inicio < '0001') throw invalido('mes');
  return lerComo(
    pool,
    usuarioId,
    async (db) => {
      const meses = new Set([mesDe(hoje), ...(await lancamentoModel.listarMeses(db))]);
      const lancamentos = (await lancamentoModel.listar(db, inicio)).map(paraTela);
      return { hoje, mes, meses: [...meses].sort().reverse(), lancamentos };
    },
    { mesmoInstante: true }
  );
}

async function buscar({ pool, now }, usuarioId, id) {
  const lancamento = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => lancamentoModel.buscar(db, id)));
  if (!lancamento) throw naoEncontrado();
  return { hoje: diaEmSaoPaulo(now()), lancamento: paraTela(lancamento) };
}

function conferirData(dia, field, hoje) {
  if (!ehDia(dia) || dia < '0001') throw invalido(field);
  if (dia > hoje) throw new ValidationError('DATA_INVALIDA', 'Escolha até hoje.', { field });
}

function conferirMetodo(metodo) {
  if (metodo !== null && !METODOS.includes(metodo)) throw new ValidationError('METODO_INVALIDO', 'Escolha Pix, dinheiro ou cartão.', { field: 'metodo' });
}

// Só despesa fica a pagar (RN39). Outra receita e retirada já aconteceram: valem no dia informado.
function conferirPagamento({ tipo, data, pagoEm, metodo }, hoje) {
  conferirMetodo(metodo);
  if (tipo !== 'despesa') {
    if (pagoEm !== null) throw invalido('pagoEm');
    return data;
  }
  if (pagoEm !== null) conferirData(pagoEm, 'pagoEm', hoje);
  else if (metodo !== null) throw invalido('metodo');
  return pagoEm;
}

async function conferirSocio(db, { tipo, socioId }) {
  if (tipo !== 'retirada') {
    if (socioId !== null) throw invalido('socioId');
    return;
  }
  if (!ehUuid(socioId) || !(await lancamentoModel.socioVale(db, socioId))) throw new ValidationError('SOCIO_INVALIDO', 'Escolha quem retirou.', { field: 'socioId' });
}

// O que vai para o banco, já conferido.
async function conferir(db, { tipo, categoriaId, valorCentavos, data, descricao, pagoEm, metodo, socioId }, hoje) {
  // Vazio é o mesmo que não mandar.
  const dados = { tipo, categoriaId, valorCentavos, data, pagoEm: pagoEm || null, metodo: metodo || null, socioId: socioId || null };
  if (!TIPOS.includes(tipo)) throw new ValidationError('TIPO_INVALIDO', 'Escolha despesa, outra receita ou retirada.', { field: 'tipo' });
  if (valorCentavos < 1 || valorCentavos > VALOR_MAXIMO) throw new ValidationError('VALOR_INVALIDO', 'Use um valor de R$ 0,01 a R$ 999.999,99.', { field: 'valorCentavos' });
  if (!ehUuid(categoriaId) || !(await lancamentoModel.categoriaVale(db, dados))) throw new ValidationError('CATEGORIA_INVALIDA', 'Escolha uma categoria da lista.', { field: 'categoriaId' });
  conferirData(data, 'data', hoje);
  await conferirSocio(db, dados);
  return { ...dados, pagoEm: conferirPagamento(dados, hoje), descricao: limparTexto(descricao, { field: 'descricao', maximo: 200, opcional: true }) };
}

function doMesmoAutor(lancamento, usuarioId) {
  if (lancamento.autorId !== usuarioId) throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  return paraTela(lancamento);
}

// O `id` é procurado antes de qualquer regra: reenviar devolve o que está gravado, também o anulado.
async function lancar({ pool, now }, usuarioId, { id, ...digitados }) {
  if (!ehUuid(id)) throw invalido('id');
  const agora = now();
  return escrever(pool, async (db) => {
    const gravado = await lancamentoModel.buscar(db, id);
    if (gravado) return { lancamento: doMesmoAutor(gravado, usuarioId), repetido: true };
    const dados = await conferir(db, digitados, diaEmSaoPaulo(agora));
    const novo = await lancamentoModel.criar(db, { id, ...dados, usuarioId, agora });
    return { lancamento: doMesmoAutor(await lancamentoModel.buscar(db, id), usuarioId), repetido: !novo };
  });
}

// Lido depois da trava: quem esperou decide pelo que vale agora.
async function travarEBuscar(db, id) {
  await lancamentoModel.travar(db, id);
  const lancamento = await lancamentoModel.buscar(db, id);
  if (!lancamento) throw naoEncontrado();
  return lancamento;
}

// A que já foi paga volta como está, sem trocar a data. Data errada: anula e lança de novo.
async function pagar({ pool, now }, usuarioId, id, { pagoEm, metodo: digitado }) {
  if (!ehUuid(id)) throw naoEncontrado();
  const metodo = digitado || null;
  return escrever(pool, async (db) => {
    const lancamento = await travarEBuscar(db, id);
    if (lancamento.anuladoEm) throw anulado();
    if (lancamento.tipo !== 'despesa') throw new ConflictError('SO_DESPESA', 'Só despesa fica a pagar.');
    if (lancamento.pagoEm) return { lancamento: paraTela(lancamento), repetido: true };
    conferirData(pagoEm, 'pagoEm', diaEmSaoPaulo(now()));
    conferirMetodo(metodo);
    await lancamentoModel.pagar(db, { id, pagoEm, metodo, usuarioId });
    return { lancamento: paraTela(await lancamentoModel.buscar(db, id)), repetido: false };
  });
}

// De qualquer admin, também o já pago (RN40). Repetir devolve o gravado, com o primeiro motivo.
async function anular({ pool, now }, usuarioId, id, { motivo: digitado }) {
  const motivo = limparTexto(digitado, { field: 'motivo', maximo: 200 });
  if (!ehUuid(id)) throw naoEncontrado();
  return escrever(pool, async (db) => {
    await lancamentoModel.anular(db, { id, motivo, usuarioId, agora: now() });
    const lancamento = await lancamentoModel.buscar(db, id);
    if (!lancamento) throw naoEncontrado();
    return paraTela(lancamento);
  });
}

module.exports = { anulado, anular, buscar, lancar, listar, naoEncontrado, pagar, paraTela, travarEBuscar, verOpcoes };
