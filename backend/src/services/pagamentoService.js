// Receber do cliente, usar o crédito dele e estornar (RN25 a RN30). O servidor divide o valor: a tela manda só as notas e o saldo que viu em cada uma.
// A trava do cliente é a fila do dinheiro dele. Ordem, igual à do resto: cliente, notas por número, e só então pagamento e aplicações.
const { ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEmSaoPaulo } = require('../lib/datas');
const { dividir } = require('../lib/dividir');
const { porNome } = require('../lib/ordem');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const pagamentoModel = require('../models/pagamentoModel');
const { invalido } = require('./notaService');
const { conferirDia } = require('./painelService');

// R$ 999.999,99
const VALOR_MAXIMO = 99_999_999;
const METODOS = ['pix', 'dinheiro', 'cartao'];
const MAXIMO_DE_NOTAS = 100;

const clienteNaoEncontrado = () => new NotFoundError('CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
const naoEncontrado = () => new NotFoundError('PAGAMENTO_NAO_ENCONTRADO', 'Pagamento não encontrado.');
const idUsado = () => new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
const numeroDe = (numero) => `nota ${String(numero).padStart(4, '0')}`;

// Uma resposta para a lista e para o formulário. O crédito, e quem só tem crédito, vão só para o admin (seção 2).
async function listarAReceber({ pool }, usuario) {
  const comCredito = usuario.papel === 'admin';
  const { saldos, creditos } = await lerComo(
    pool,
    usuario.id,
    async (db) => ({ saldos: await pagamentoModel.listarSaldosAReceber(db), creditos: comCredito ? await pagamentoModel.listarCreditos(db) : [] }),
    { mesmoInstante: true }
  );
  const clientes = new Map();
  const doCliente = (id, nome) => {
    if (!clientes.has(id)) clientes.set(id, { id, nome, saldoCentavos: 0, notas: [], ...(comCredito && { creditoCentavos: 0 }) });
    return clientes.get(id);
  };
  for (const { clienteId, cliente, notaId, numero, saldoCentavos } of saldos) {
    const dele = doCliente(clienteId, cliente);
    dele.notas.push({ id: notaId, numero, saldoCentavos });
    dele.saldoCentavos += saldoCentavos;
  }
  for (const { id, nome, creditoCentavos } of creditos) doCliente(id, nome).creditoCentavos = creditoCentavos;
  return { clientes: [...clientes.values()].sort(porNome) };
}

function limparNotas(digitadas) {
  const notas = digitadas.map(({ id, saldoVistoCentavos }) => ({ id: ehUuid(id) && id.toLowerCase(), saldoVistoCentavos }));
  const ids = new Set(notas.map(({ id }) => id));
  if (notas.length === 0 || notas.length > MAXIMO_DE_NOTAS || ids.has(false) || ids.size < notas.length) throw invalido('notas');
  return notas;
}

// Trava as notas e devolve o que falta em cada uma, da mais antiga para a mais nova. O cliente já está travado.
async function travarSaldos(db, clienteId, vistas) {
  const ids = vistas.map(({ id }) => id);
  const notas = await pagamentoModel.listarNotas(db, ids);
  if (notas.length < ids.length || notas.some((nota) => nota.clienteId !== clienteId)) throw new NotFoundError('NOTA_NAO_ENCONTRADA', 'Nota não encontrada.', { field: 'notas' });
  // Nota entregue não muda mais de status: não precisa conferir de novo depois da trava. RN29.
  if (notas.some(({ status }) => status !== 'entregue')) {
    throw new ConflictError('NOTA_NAO_ENTREGUE', 'Só dá para receber nota já entregue. Confira a lista.', { field: 'notas' });
  }
  await pagamentoModel.travarNotas(db, ids);
  const saldos = await pagamentoModel.listarSaldos(db, ids);
  const visto = new Map(vistas.map(({ id, saldoVistoCentavos }) => [id, saldoVistoCentavos]));
  const mudou = saldos.find(({ id, saldoCentavos }) => saldoCentavos <= 0 || visto.get(id) !== saldoCentavos);
  if (mudou) throw new ConflictError('SALDO_MUDOU', `O saldo da ${numeroDe(mudou.numero)} mudou depois que você abriu. Nada foi lançado. Confira e tente de novo.`, { field: 'notas' });
  return saldos;
}

const doMesmo = (gravado, { usuario, clienteId }) => gravado.autorId === usuario.id && gravado.clienteId === clienteId;

// O que aquele envio fez. Não muda depois, nem com uso de crédito ou estorno.
function feitoParaTela({ id, cliente, valorCentavos, metodo, recebidoEm, notas }) {
  const aplicado = notas.reduce((soma, nota) => soma + nota.valorCentavos, 0);
  return { id, cliente, valorCentavos, metodo, recebidoEm, notas, sobraCentavos: valorCentavos - aplicado };
}

// O `id` é procurado antes de qualquer regra: reenviar devolve o que está gravado, também o estornado, que não revive.
async function registrar({ pool, now }, usuario, { id: digitado, clienteId: cliente, valorCentavos, metodo, notas: digitadas }) {
  if (!ehUuid(digitado)) throw invalido('id');
  if (!ehUuid(cliente)) throw clienteNaoEncontrado();
  const id = digitado.toLowerCase();
  const dono = { usuario, clienteId: cliente.toLowerCase() };
  return escrever(pool, async (db) => {
    const existe = await pagamentoModel.travarCliente(db, dono.clienteId);
    const gravado = await pagamentoModel.buscarFeito(db, id);
    if (gravado) {
      if (!doMesmo(gravado, dono)) throw idUsado();
      return { pagamento: feitoParaTela(gravado), repetido: true };
    }
    if (!existe) throw clienteNaoEncontrado();
    if (valorCentavos < 1 || valorCentavos > VALOR_MAXIMO) throw new ValidationError('VALOR_INVALIDO', 'Use um valor de R$ 0,01 a R$ 999.999,99.', { field: 'valorCentavos' });
    if (!METODOS.includes(metodo)) throw new ValidationError('METODO_INVALIDO', 'Escolha Pix, dinheiro ou cartão.', { field: 'metodo' });
    const saldos = await travarSaldos(db, dono.clienteId, limparNotas(digitadas));
    // Lida depois da trava: a ordem dos pagamentos é a em que aconteceram.
    const passo = { usuarioId: usuario.id, agora: now() };
    if (!(await pagamentoModel.criar(db, { id, clienteId: dono.clienteId, valorCentavos, metodo, ...passo }))) throw idUsado();
    const { partes } = dividir(valorCentavos, saldos);
    await pagamentoModel.aplicar(db, { partes: partes.map((parte) => ({ ...parte, pagamentoId: id })), ...passo });
    return { pagamento: feitoParaTela(await pagamentoModel.buscarFeito(db, id)), repetido: false };
  });
}

// Gasta as sobras da mais antiga para a mais nova, nas notas na mesma ordem. Cada parte é de um pagamento em uma nota.
function dividirCredito(sobras, saldos) {
  const faltam = saldos.map((nota) => ({ ...nota }));
  return sobras.flatMap(({ id: pagamentoId, sobraCentavos }) => {
    const { partes } = dividir(sobraCentavos, faltam);
    for (const parte of partes) faltam.find(({ id }) => id === parte.notaId).saldoCentavos -= parte.valorCentavos;
    return partes.map((parte) => ({ ...parte, pagamentoId }));
  });
}

// Usa o que couber nas notas escolhidas (RN28). Não mexe no caixa: o dinheiro já entrou no pagamento.
async function usarCredito({ pool, now }, usuario, { id: digitado, clienteId: cliente, creditoVistoCentavos, notas: digitadas }) {
  if (!ehUuid(digitado)) throw invalido('id');
  if (!ehUuid(cliente)) throw clienteNaoEncontrado();
  const usoId = digitado.toLowerCase();
  const dono = { usuario, clienteId: cliente.toLowerCase() };
  return escrever(pool, async (db) => {
    const existe = await pagamentoModel.travarCliente(db, dono.clienteId);
    const gravado = await pagamentoModel.buscarUso(db, usoId);
    if (gravado) {
      if (!doMesmo(gravado, dono)) throw idUsado();
      return { uso: { notas: gravado.notas }, repetido: true };
    }
    if (!existe) throw clienteNaoEncontrado();
    const vistas = limparNotas(digitadas);
    const sobras = await pagamentoModel.listarSobras(db, dono.clienteId);
    const credito = sobras.reduce((soma, { sobraCentavos }) => soma + sobraCentavos, 0);
    if (credito !== creditoVistoCentavos) throw new ConflictError('CREDITO_MUDOU', 'O crédito deste cliente mudou depois que você abriu. Nada foi usado. Confira e tente de novo.');
    if (credito === 0) throw new ConflictError('SEM_CREDITO', 'Este cliente não tem crédito.');
    const saldos = await travarSaldos(db, dono.clienteId, vistas);
    await pagamentoModel.aplicar(db, { partes: dividirCredito(sobras, saldos), usoId, usuarioId: usuario.id, agora: now() });
    return { uso: { notas: (await pagamentoModel.buscarUso(db, usoId)).notas }, repetido: false };
  });
}

// Os do dia, em São Paulo. O funcionário recebe só os que ele lançou, sem autor nem motivo de estorno.
async function listar({ pool, now }, usuario, { data }) {
  if (data !== undefined) conferirDia(data);
  const hoje = diaEmSaoPaulo(now());
  const dia = data ?? hoje;
  const autorId = usuario.papel === 'admin' ? null : usuario.id;
  return { hoje, data: dia, pagamentos: await lerComo(pool, usuario.id, (db) => pagamentoModel.listarDoDia(db, { dia, autorId })) };
}

function paraTela({ estornadoPor, motivoEstorno, clienteId, ...pagamento }) {
  const { estornadoEm } = pagamento;
  return { ...pagamento, clienteId, estorno: estornadoEm && { por: estornadoPor, em: estornadoEm, motivo: motivoEstorno } };
}

async function buscar({ pool }, usuarioId, id) {
  const pagamento = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => pagamentoModel.buscar(db, id)));
  if (!pagamento) throw naoEncontrado();
  return paraTela(pagamento);
}

// RN30: o pagamento inteiro, com tudo o que saiu dele, também pelo crédito. Repetir devolve o gravado, com o primeiro motivo.
// `aplicacoesVistas` só compara: se o crédito entrou em outra nota depois, o admin precisa ver que ela também volta a dever.
async function estornar({ pool, now }, usuarioId, digitado, { motivo: escrito, aplicacoesVistas }) {
  const motivo = limparTexto(escrito, { field: 'motivo', maximo: 200 });
  if (!ehUuid(digitado)) throw naoEncontrado();
  if (!aplicacoesVistas.every(ehUuid)) throw invalido('aplicacoesVistas');
  const vistas = new Set(aplicacoesVistas.map((id) => id.toLowerCase()));
  const id = digitado.toLowerCase();
  return escrever(pool, async (db) => {
    const lido = await pagamentoModel.buscar(db, id);
    if (!lido) throw naoEncontrado();
    await pagamentoModel.travarCliente(db, lido.clienteId);
    // Com o cliente travado, nada mais entra nem sai deste pagamento.
    const pagamento = await pagamentoModel.buscar(db, id);
    if (pagamento.estornadoEm) return paraTela(pagamento);
    const ativas = pagamento.aplicacoes.filter(({ desfeitaEm }) => !desfeitaEm);
    if (ativas.length !== vistas.size || ativas.some((uma) => !vistas.has(uma.id))) {
      throw new ConflictError('PAGAMENTO_MUDOU', 'Este pagamento mudou depois que você abriu. Nada foi estornado. Veja como ficou antes de estornar.');
    }
    // Põe em fila a correção da nota (RN10), que confere o pago e não trava o cliente.
    await pagamentoModel.travarNotas(db, ativas.map(({ notaId }) => notaId));
    await pagamentoModel.estornar(db, { id, motivo, usuarioId, agora: now() });
    return paraTela(await pagamentoModel.buscar(db, id));
  });
}

module.exports = { buscar, estornar, listar, listarAReceber, registrar, usarCredito };
