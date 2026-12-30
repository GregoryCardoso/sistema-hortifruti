// A nota para o admin: achar, corrigir item com motivo, mudar a observação de um pedido ou cancelá-lo, confirmar, reabrir e cancelar (RN04, RN07 a RN10, RN16 e seção 4).
const { createHash } = require('crypto');
const { ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEmSaoPaulo, ehDia } = require('../lib/datas');
const { reais } = require('../lib/dinheiro');
const { juntarNomes, porNomeEUnidade } = require('../lib/ordem');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const notaModel = require('../models/notaModel');
const pedidoModel = require('../models/pedidoModel');
const { cancelarTravado } = require('./cancelamentoDoPedido');
const { guardarAntes, itemNaoEncontrado, travarItem, travarPedido } = require('./itemDaNota');
const { conferirValor } = require('./precoService');
const { conferirQuantidades } = require('./quantidade');
const { pedidoMudou } = require('./versaoDoPedido');

const MAXIMO_DE_NOTAS = 100;
const NOME_DO_STATUS = { aberta: 'aberta', confirmada: 'confirmada', em_rota: 'em rota', entregue: 'entregue', cancelada: 'cancelada' };
const EM_ANDAMENTO = ['aberta', 'confirmada', 'em_rota'];
// O filtro `status` de cada escolha. Os outros valem por si. `atrasadas` são só as de dia passado.
const GRUPOS = { andamento: EM_ANDAMENTO, atrasadas: EM_ANDAMENTO, todas: null };
const PODE_EDITAR = [...EM_ANDAMENTO, 'entregue'];

const naoEncontrada = () => new NotFoundError('NOTA_NAO_ENCONTRADA', 'Nota não encontrada.');
const pedidoNaoEncontrado = () => new NotFoundError('PEDIDO_NAO_ENCONTRADO', 'Pedido não encontrado.');
const invalido = (field) => new ValidationError('CAMPO_INVALIDO', 'Os dados enviados estão com erro.', { field });
const semItens = () => new ConflictError('NOTA_SEM_ITENS', 'A nota não tem nenhum item para entregar. Se for o caso, cancele a nota.');
const limparMotivo = (motivo) => limparTexto(motivo, { field: 'motivo', maximo: 200 });

const itensEnviados = ({ pedidos }) => pedidos.filter((pedido) => pedido.status === 'enviado').flatMap((pedido) => pedido.itens);
// Nada aguardando nem com quantidade.
const estaSemItens = (nota) => !itensEnviados(nota).some((item) => item.situacao === 'aguardando' || (item.situacao === 'ok' && item.quantidade > 0));

// Resumo do que o admin precisa ver antes de confirmar ou cancelar. Muda também com o preço preenchido em lote, que não muda a versão do pedido.
function marcaDe({ pedidos }) {
  const porId = (a, b) => (a.id < b.id ? -1 : 1);
  const visto = pedidos
    .filter((pedido) => pedido.status === 'enviado')
    .sort(porId)
    .map(({ id, versao, itens }) => [id, versao, [...itens].sort(porId).map((item) => [item.id, item.situacao, item.quantidade, item.precoCentavos])]);
  return createHash('sha256').update(JSON.stringify(visto)).digest('hex');
}

// O que a equipe inteira vê: sem autores, histórico nem `marca`.
function paraEquipe(nota) {
  const { id, numero, cliente, endereco, dataEntrega, status, totalCentavos, pendencias, motivoCancelamento } = nota;
  return {
    id, numero, cliente, endereco, dataEntrega, status, totalCentavos, pendencias, motivoCancelamento,
    semItens: estaSemItens(nota),
    pedidos: nota.pedidos.map((pedido) => ({
      id: pedido.id, criadoEm: pedido.criadoEm, status: pedido.status, observacao: pedido.observacao, itens: [...pedido.itens].sort(porNomeEUnidade),
    })),
  };
}

function paraTela(nota) {
  const daEquipe = paraEquipe(nota);
  const pedidos = daEquipe.pedidos.map((pedido, i) => ({ ...pedido, criadoPor: nota.pedidos[i].criadoPor, versao: nota.pedidos[i].versao }));
  return { ...daEquipe, pedidos, historico: nota.historico, marca: marcaDe(nota) };
}

function limparFiltros(digitados, agora) {
  const { status = 'andamento', data, clienteId, numero } = digitados;
  if (numero !== undefined) {
    // O número acha a nota em qualquer status, sozinho.
    if (Object.keys(digitados).length > 1 || !/^0*\d{1,15}$/.test(numero)) throw invalido('numero');
    return { numero: Number(numero), antigasPrimeiro: false };
  }
  if (![...Object.keys(GRUPOS), ...Object.keys(NOME_DO_STATUS)].includes(status)) throw invalido('status');
  // O ano zero não existe no banco.
  if (data !== undefined && (!ehDia(data) || data < '0001')) throw invalido('data');
  if (clienteId !== undefined && !ehUuid(clienteId)) throw invalido('clienteId');
  const antesDe = status === 'atrasadas' ? diaEmSaoPaulo(agora) : null;
  return { status: status in GRUPOS ? GRUPOS[status] : [status], data, antesDe, clienteId, antigasPrimeiro: ['andamento', 'atrasadas'].includes(status) };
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
    throw new ConflictError('PRECO_OBRIGATORIO', 'Esta nota já foi confirmada. Ponha também o preço.', { field: 'precoCentavos' });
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
    throw new ConflictError('PEDIDO_FECHADO', 'Só dá para mudar pedido de nota aberta. Se ela estiver confirmada, reabra antes.');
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

// Trava a nota e só então lê: quem esperou decide pelo que vale agora. Já no status pedido, devolve a nota sem gravar nada.
async function mudarStatus({ pool, now }, id, { para, de, gravar }) {
  if (!ehUuid(id)) throw naoEncontrada();
  return escrever(pool, async (db) => {
    await notaModel.travar(db, id);
    const nota = await notaModel.buscar(db, id);
    if (!nota) throw naoEncontrada();
    if (nota.status === para) return paraTela(nota);
    if (!de.includes(nota.status)) {
      const acao = para === 'aberta' ? 'reaberta' : para;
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

const confirmar = (contexto, usuarioId, id, { marca }) =>
  mudarStatus(contexto, id, {
    para: 'confirmada',
    de: ['aberta'],
    gravar: async (db, nota, agora) => {
      conferirMarca(nota, marca);
      conferirSePodeConfirmar(nota);
      await notaModel.confirmar(db, { id: nota.id, confirmadaPor: usuarioId, agora });
      await notaModel.registrarStatus(db, { notaId: nota.id, antes: nota.status, depois: 'confirmada', feitoPor: usuarioId, agora });
    },
  });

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

module.exports = { alterarPedido, buscar, cancelar, cancelarPedido, confirmar, editarItem, invalido, listar, naoEncontrada, paraEquipe, reabrir, reabrirTravada };
