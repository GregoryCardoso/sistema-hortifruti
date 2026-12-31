// A nota para o admin: achar, corrigir item com motivo, mudar a observação de um pedido ou cancelá-lo, emitir (que no banco é confirmar), reabrir e cancelar (RN04, RN07 a RN10, RN16 e RN66 e seção 4).
const { createHash } = require('crypto');
const { ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEMes, diaEmSaoPaulo, ehDia } = require('../lib/datas');
const { reais } = require('../lib/dinheiro');
const { juntarNomes, porNomeEUnidade } = require('../lib/ordem');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const enderecoModel = require('../models/enderecoModel');
const notaModel = require('../models/notaModel');
const pedidoModel = require('../models/pedidoModel');
const { cancelarTravado } = require('./cancelamentoDoPedido');
const { conferirDataDaEquipe } = require('./dataDeEntrega');
const { guardarAntes, itemNaoEncontrado, travarItem, travarPedido } = require('./itemDaNota');
const { conferirValor } = require('./precoService');
const { conferirQuantidades } = require('./quantidade');
const { pedidoMudou } = require('./versaoDoPedido');

const MAXIMO_DE_NOTAS = 100;
// Como a equipe lê.
const NOME_DO_STATUS = { aberta: 'aberta', confirmada: 'emitida', em_rota: 'em rota', entregue: 'entregue', cancelada: 'cancelada' };
const EM_ANDAMENTO = ['aberta', 'confirmada', 'em_rota'];
// O filtro `status` de cada escolha. Os outros valem por si. `atrasadas` são só as de dia passado.
const GRUPOS = { andamento: EM_ANDAMENTO, atrasadas: EM_ANDAMENTO, todas: null };
// O filtro `pagamento` de cada escolha.
const SITUACOES_DO_PAGAMENTO = { aberto: ['pendente', 'parcial'], pendente: ['pendente'], parcial: ['parcial'], pago: ['pago'] };
const PODE_EDITAR = [...EM_ANDAMENTO, 'entregue'];

const naoEncontrada = () => new NotFoundError('NOTA_NAO_ENCONTRADA', 'Nota não encontrada.');
const pedidoNaoEncontrado = () => new NotFoundError('PEDIDO_NAO_ENCONTRADO', 'Pedido não encontrado.');
const invalido = (field) => new ValidationError('CAMPO_INVALIDO', 'Os dados enviados estão com erro.', { field });
const semItens = () => new ConflictError('NOTA_SEM_ITENS', 'A nota não tem nenhum item para entregar. Se for o caso, cancele a nota.');
// O ano zero não existe no banco.
function conferirDia(data, field) {
  if (!ehDia(data) || data < '0001') throw invalido(field);
}
const limparMotivo = (motivo) => limparTexto(motivo, { field: 'motivo', maximo: 200 });

const itensEnviados = ({ pedidos }) => pedidos.filter((pedido) => pedido.status === 'enviado').flatMap((pedido) => pedido.itens);
// Nada aguardando nem com quantidade.
const estaSemItens = (nota) => !itensEnviados(nota).some((item) => item.situacao === 'aguardando' || (item.situacao === 'ok' && item.quantidade > 0));

// Resumo do que o admin precisa ver antes de emitir ou cancelar. Muda também com o preço preenchido em lote, que não muda a versão do pedido,
// e com a data: uma tela antiga desfaria sem querer a que outro admin mudou.
function marcaDe({ dataEntrega, pedidos }) {
  const porId = (a, b) => (a.id < b.id ? -1 : 1);
  const visto = pedidos
    .filter((pedido) => pedido.status === 'enviado')
    .sort(porId)
    .map(({ id, versao, itens }) => [id, versao, [...itens].sort(porId).map((item) => [item.id, item.situacao, item.quantidade, item.precoCentavos])]);
  return createHash('sha256').update(JSON.stringify([dataEntrega, visto])).digest('hex');
}

// O que a equipe inteira vê: sem autores, histórico nem `marca`.
function paraEquipe(nota) {
  const { id, numero, cliente, endereco, dataEntrega, status, totalCentavos, pendencias, motivoCancelamento, entregueEm, fotos, saldoCentavos, pagoCentavos, situacaoPagamento } = nota;
  return {
    id, numero, cliente, endereco, dataEntrega, status, totalCentavos, pendencias, motivoCancelamento, entregueEm, fotos, saldoCentavos, pagoCentavos, situacaoPagamento,
    semItens: estaSemItens(nota),
    pedidos: nota.pedidos.map((pedido) => ({
      id: pedido.id, criadoEm: pedido.criadoEm, status: pedido.status, observacao: pedido.observacao, itens: [...pedido.itens].sort(porNomeEUnidade),
    })),
  };
}

function paraTela(nota) {
  const daEquipe = paraEquipe(nota);
  const pedidos = daEquipe.pedidos.map((pedido, i) => ({ ...pedido, criadoPor: nota.pedidos[i].criadoPor, versao: nota.pedidos[i].versao }));
  return { ...daEquipe, pedidos, historico: nota.historico, pagamentos: nota.pagamentos, marca: marcaDe(nota) };
}

function limparFiltros(digitados, agora) {
  const { data, clienteId, numero, pagamento } = digitados;
  // Só nota entregue tem o que receber.
  const { status = pagamento === undefined ? 'andamento' : 'todas' } = digitados;
  if (numero !== undefined) {
    // O número acha a nota em qualquer status, sozinho.
    if (Object.keys(digitados).length > 1 || !/^0*\d{1,15}$/.test(numero)) throw invalido('numero');
    return { numero: Number(numero), antigasPrimeiro: false };
  }
  if (![...Object.keys(GRUPOS), ...Object.keys(NOME_DO_STATUS)].includes(status)) throw invalido('status');
  if (data !== undefined) conferirDia(data, 'data');
  if (clienteId !== undefined && !ehUuid(clienteId)) throw invalido('clienteId');
  if (pagamento !== undefined && !Object.hasOwn(SITUACOES_DO_PAGAMENTO, pagamento)) throw invalido('pagamento');
  const antesDe = status === 'atrasadas' ? diaEmSaoPaulo(agora) : null;
  return { status: status in GRUPOS ? GRUPOS[status] : [status], data, antesDe, clienteId, pagamento: SITUACOES_DO_PAGAMENTO[pagamento], antigasPrimeiro: ['andamento', 'atrasadas'].includes(status) };
}

async function listar({ pool, now }, usuarioId, digitados) {
  const filtros = limparFiltros(digitados, now());
  // Uma a mais, só para saber se há outras.
  const notas = await lerComo(pool, usuarioId, (db) => notaModel.listar(db, { ...filtros, limite: MAXIMO_DE_NOTAS + 1 }));
  return { notas: notas.slice(0, MAXIMO_DE_NOTAS), temMais: notas.length > MAXIMO_DE_NOTAS };
}

async function buscar({ pool }, usuarioId, id) {
  const nota = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => notaModel.buscar(db, id)));
  if (!nota) throw naoEncontrada();
  return paraTela(nota);
}

// Para o admin ver, ao escolher outro dia, as notas que o cliente já tem nele.
async function listarOutras({ pool }, usuarioId, id, { data }) {
  conferirDia(data, 'data');
  if (!ehUuid(id)) throw naoEncontrada();
  return lerComo(pool, usuarioId, async (db) => {
    const lugar = await notaModel.buscarLugar(db, id);
    if (!lugar) throw naoEncontrada();
    return { notas: await notaModel.listarOutras(db, { id, ...lugar, dataEntrega: data }) };
  });
}

function conferirItem(item, { quantidade, quantidadeVista, precoCentavos, precoVisto }) {
  if (item.situacao === 'aguardando') throw new ConflictError('ITEM_AGUARDANDO', 'Resolva este item em Pedidos antes de mudar.');
  if (item.situacao === 'recusado') throw new ConflictError('ITEM_RECUSADO', 'Item não atendido não pode ser mudado.');
  if (item.quantidade !== quantidadeVista || item.precoCentavos !== precoVisto) {
    throw new ConflictError('ITEM_MUDOU', 'Este item mudou depois que você abriu. Veja como ficou antes de salvar.');
  }
  const mudouQuantidade = quantidade !== item.quantidade;
  if (!mudouQuantidade && precoCentavos === item.precoCentavos) {
    throw new ValidationError('SEM_MUDANCA', 'Mude a quantidade ou o preço.', { field: 'quantidade' });
  }
  if (mudouQuantidade) conferirQuantidades([{ ...item, quantidade }], 'quantidade');
}

// `nota` é a lida depois da mudança: se algo não vale, a transação inteira é desfeita.
function conferirDepoisDaEdicao(nota) {
  if (nota.status !== 'aberta' && nota.pendencias > 0) {
    throw new ConflictError('PRECO_OBRIGATORIO', 'Esta nota já foi emitida. Ponha também o preço.', { field: 'precoCentavos' });
  }
  if (['confirmada', 'em_rota'].includes(nota.status) && estaSemItens(nota)) throw semItens();
  // RN29.
  if (nota.totalCentavos < nota.pagoCentavos) {
    throw new ConflictError('TOTAL_ABAIXO_DO_PAGO', `O cliente já pagou ${reais(nota.pagoCentavos)} desta nota. O total não pode ficar menor.`);
  }
}

// RN07 a RN10. Zero é remover. O que foi visto só compara; sem `precoCentavos`, o preço fica como está. Não lê a tabela de preços.
async function editarItem({ pool, now }, usuarioId, itemId, corpo) {
  const { quantidade, quantidadeVista, precoVistoCentavos: precoVisto = null } = corpo;
  if (corpo.precoCentavos !== undefined) conferirValor(corpo.precoCentavos, 'precoCentavos');
  const motivo = limparMotivo(corpo.motivo);
  if (!ehUuid(itemId)) throw itemNaoEncontrado();
  return escrever(pool, async (db) => {
    const { notaId, pedido, item } = await travarItem(db, itemId.toLowerCase(), PODE_EDITAR);
    const precoCentavos = corpo.precoCentavos ?? item.precoCentavos;
    conferirItem(item, { quantidade, quantidadeVista, precoCentavos, precoVisto });
    // Lida depois da trava: `editado_em` segue a ordem em que as mudanças aconteceram.
    const agora = now();
    await guardarAntes(db, { pedido, usuarioId, agora });
    await pedidoModel.editarItem(db, item.id, { quantidade, precoCentavos });
    await notaModel.registrarEdicao(db, {
      notaId, itemId: item.id, qtdAntes: item.quantidade, qtdDepois: quantidade, precoAntesCentavos: item.precoCentavos, precoDepoisCentavos: precoCentavos,
      motivo, editadoPor: usuarioId, agora,
    });
    const nota = await notaModel.buscar(db, notaId);
    conferirDepoisDaEdicao(nota);
    return paraTela(nota);
  });
}

// O pedido de qualquer cliente, com a nota e ele travados.
async function travarPeloId(db, id) {
  const onde = await pedidoModel.buscarOnde(db, id);
  if (!onde) throw pedidoNaoEncontrado();
  return { notaId: onde.notaId, pedido: await travarPedido(db, onde) };
}

function conferirSePodeMudar(pedido, versao, acao) {
  if (pedido.status === 'cancelado') throw new ConflictError('PEDIDO_FECHADO', 'Este pedido já foi cancelado.');
  if (pedido.notaStatus !== 'aberta') {
    throw new ConflictError('PEDIDO_FECHADO', 'Só dá para mudar pedido de nota aberta. Se ela estiver emitida, reabra antes.');
  }
  if (pedido.versao !== versao) throw pedidoMudou(acao);
}

// RN04: o admin muda a observação sem horário limite, também com o cliente desativado. Quantidade é em `editarItem`, com motivo (RN08).
async function alterarPedido({ pool, now }, usuarioId, id, { versao, observacao: digitada }) {
  // Sem o campo, a observação fica como está. Texto vazio apaga.
  const nova = digitada === undefined ? undefined : limparTexto(digitada, { field: 'observacao', maximo: 200, opcional: true });
  if (!ehUuid(id)) throw pedidoNaoEncontrado();
  return escrever(pool, async (db) => {
    const { notaId, pedido } = await travarPeloId(db, id);
    conferirSePodeMudar(pedido, versao);
    const observacao = nova === undefined ? pedido.observacao : nova;
    if (observacao !== pedido.observacao) await guardarAntes(db, { pedido, observacao, usuarioId, agora: now() });
    return paraTela(await notaModel.buscar(db, notaId));
  });
}

// RN04: sem horário limite. O cliente vê o motivo. Repetir devolve a nota sem gravar, com qualquer versão.
async function cancelarPedido({ pool, now }, usuarioId, id, { versao, motivo: digitado }) {
  const motivo = limparMotivo(digitado);
  if (!ehUuid(id)) throw pedidoNaoEncontrado();
  return escrever(pool, async (db) => {
    const { notaId, pedido } = await travarPeloId(db, id);
    if (pedido.status !== 'cancelado') {
      conferirSePodeMudar(pedido, versao, 'cancelar');
      await cancelarTravado(db, { id: pedido.id, notaId, motivo, usuarioId, agora: now() });
    }
    return paraTela(await notaModel.buscar(db, notaId));
  });
}

// Trava a nota e só então lê: quem esperou decide pelo que vale agora. Já no status pedido, devolve a nota sem gravar nada, se `conferirRepetida` deixar.
// `travarAntes` é para o que vem antes da nota na ordem das travas.
async function mudarStatus({ pool, now }, id, { para, de, travarAntes, conferirRepetida, gravar }) {
  if (!ehUuid(id)) throw naoEncontrada();
  return escrever(pool, async (db) => {
    await travarAntes?.(db);
    await notaModel.travar(db, id);
    const nota = await notaModel.buscar(db, id);
    if (!nota) throw naoEncontrada();
    if (nota.status === para) {
      conferirRepetida?.(nota);
      return paraTela(nota);
    }
    if (!de.includes(nota.status)) {
      const acao = para === 'aberta' ? 'reaberta' : NOME_DO_STATUS[para];
      throw new ConflictError('STATUS_NAO_PERMITE', `Esta nota está ${NOME_DO_STATUS[nota.status]} e não pode ser ${acao}.`);
    }
    await gravar(db, nota, now());
    return paraTela(await notaModel.buscar(db, nota.id));
  });
}

function conferirMarca(nota, marca) {
  if (marcaDe(nota) !== marca) throw new ConflictError('NOTA_MUDOU', 'Esta nota mudou depois que você abriu. Veja como ficou antes de continuar.');
}

// RN16.
function conferirSePodeConfirmar(nota) {
  if (nota.pendencias > 0) {
    const itens = itensEnviados(nota);
    const nomes = (quais) => juntarNomes(new Set(quais.map((item) => item.nome)));
    const aguardando = itens.filter((item) => item.situacao === 'aguardando');
    const semPreco = itens.filter((item) => item.situacao === 'ok' && item.quantidade > 0 && item.precoCentavos === null);
    const partes = [aguardando.length > 0 && `Falta resolver: ${nomes(aguardando)}.`, semPreco.length > 0 && `Falta preço: ${nomes(semPreco)}.`];
    throw new ConflictError('NOTA_COM_PENDENCIA', partes.filter(Boolean).join(' '));
  }
  if (estaSemItens(nota)) throw semItens();
}

// RN66: com outra nota no dia novo, só se o admin confirmou todas as que há agora. A cancelada desde então não atrapalha. Diz se há alguma.
async function conferirOutras(db, { nota, lugar, dataEntrega, vistas }) {
  const outras = await notaModel.listarOutras(db, { id: nota.id, ...lugar, dataEntrega });
  if (outras.some(({ id }) => !vistas.includes(id))) {
    throw new ConflictError('OUTRA_NOTA_NO_DIA', `Este cliente já tem outra nota para ${diaEMes(dataEntrega)} neste endereço. Veja antes de emitir.`, { field: 'dataEntrega' });
  }
  return outras.length > 0;
}

// Na tela, "Emitir nota". Com `dataEntrega`, pode mudar o dia da entrega, e só aqui. `outrasVistas` são as notas do dia novo que o admin viu ao confirmar.
async function confirmar(contexto, usuarioId, id, { marca, dataEntrega, outrasVistas = [] }) {
  if (dataEntrega !== undefined) conferirDia(dataEntrega, 'dataEntrega');
  if (!outrasVistas.every(ehUuid)) throw invalido('outrasVistas');
  const vistas = outrasVistas.map((vista) => vista.toLowerCase());
  // A hora de chegada: quem emitiu para hoje antes da meia-noite não perde o dia esperando a vez.
  const chegada = contexto.now();
  let lugar;
  return mudarStatus(contexto, id, {
    para: 'confirmada',
    de: ['aberta'],
    // Ordem das travas: endereço, cliente, nota. Quem cria nota também passa pelo endereço. Desativados não impedem.
    travarAntes: async (db) => {
      if (dataEntrega === undefined) return;
      lugar = await notaModel.buscarLugar(db, id);
      if (!lugar) throw naoEncontrada();
      await enderecoModel.travarParaPedido(db, { id: lugar.enderecoId, clienteId: lugar.clienteId });
    },
    conferirRepetida: (nota) => {
      if (dataEntrega === undefined || dataEntrega === nota.dataEntrega) return;
      throw new ConflictError('NOTA_JA_EMITIDA', `Esta nota já foi emitida para ${diaEMes(nota.dataEntrega)}. Veja como ficou.`);
    },
    gravar: async (db, nota, agora) => {
      conferirMarca(nota, marca);
      conferirSePodeConfirmar(nota);
      const mudou = dataEntrega !== undefined && dataEntrega !== nota.dataEntrega;
      const emissao = { id: nota.id, confirmadaPor: usuarioId, agora };
      const registro = { notaId: nota.id, antes: nota.status, depois: 'confirmada', feitoPor: usuarioId, agora };
      if (mudou) {
        conferirDataDaEquipe(dataEntrega, chegada);
        const repetidaNoDia = await conferirOutras(db, { nota, lugar, dataEntrega, vistas });
        Object.assign(emissao, { dataEntrega, repetidaNoDia });
        Object.assign(registro, { dataAntes: nota.dataEntrega, dataDepois: dataEntrega });
      }
      await notaModel.confirmar(db, emissao);
      await notaModel.registrarStatus(db, registro);
    },
  });
}

// A parte de dentro da transação, com a nota já travada e `confirmada`. `automatico` quando é consequência de outra ação (RN05).
async function reabrirTravada(db, { notaId, usuarioId, agora, automatico = false }) {
  await notaModel.reabrir(db, notaId);
  await notaModel.registrarStatus(db, { notaId, antes: 'confirmada', depois: 'aberta', automatico, feitoPor: usuarioId, agora });
}

const reabrir = (contexto, usuarioId, id) =>
  mudarStatus(contexto, id, {
    para: 'aberta',
    de: ['confirmada'],
    gravar: (db, nota, agora) => reabrirTravada(db, { notaId: nota.id, usuarioId, agora }),
  });

// Os pedidos continuam `enviado` no banco: a tela já os mostra como cancelados, porque a nota foi.
async function cancelar(contexto, usuarioId, id, { marca, motivo: digitado }) {
  const motivo = limparMotivo(digitado);
  return mudarStatus(contexto, id, {
    para: 'cancelada',
    de: EM_ANDAMENTO,
    gravar: async (db, nota, agora) => {
      conferirMarca(nota, marca);
      await notaModel.cancelar(db, { id: nota.id, motivo });
      await notaModel.registrarStatus(db, { notaId: nota.id, antes: nota.status, depois: 'cancelada', motivo, feitoPor: usuarioId, agora });
    },
  });
}

module.exports = { alterarPedido, buscar, cancelar, cancelarPedido, confirmar, editarItem, invalido, listar, listarOutras, marcaDe, naoEncontrada, paraEquipe, reabrir, reabrirTravada };
