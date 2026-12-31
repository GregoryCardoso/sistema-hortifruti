const { AppError, ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEMes, ehDia } = require('../lib/datas');
const { juntarNomes, porDescricao, porNome, porNomeEUnidade } = require('../lib/ordem');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const catalogoModel = require('../models/catalogoModel');
const clienteModel = require('../models/clienteModel');
const coletaModel = require('../models/coletaModel');
const configuracaoModel = require('../models/configuracaoModel');
const enderecoModel = require('../models/enderecoModel');
const notaModel = require('../models/notaModel');
const pagamentoModel = require('../models/pagamentoModel');
const pedidoModel = require('../models/pedidoModel');
const precoModel = require('../models/precoModel');
const unidadeModel = require('../models/unidadeModel');
const { cancelarTravado } = require('./cancelamentoDoPedido');
const { conferirData, conferirDataDaEquipe, listarDatas, pedirAte } = require('./dataDeEntrega');
const { reabrirTravada } = require('./notaService');
const { limparNome } = require('./produtoService');
const { conferirQuantidades } = require('./quantidade');
const { conteudoDaVersao, pedidoMudou } = require('./versaoDoPedido');

const REPETIDO = '23505';
const MAXIMO_DE_ITENS = 300;
const DIMINUIDO = 'Diminuído pelo cliente.';
const TIRADO = 'Tirado pelo cliente.';

const naoEncontrado = () => new NotFoundError('PEDIDO_NAO_ENCONTRADO', 'Pedido não encontrado.');
// O cliente foi desativado depois de a sessão ser conferida (RN52).
const semSessao = () => new AppError(401, 'SEM_SESSAO', 'Entre de novo para continuar.');
const clienteNaoEncontrado = () => new NotFoundError('CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
const clienteInativo = () => new ConflictError('CLIENTE_INATIVO', 'Este cliente está desativado. Reative o cadastro para pedir.');
const invalido = (field) => new ValidationError('CAMPO_INVALIDO', 'Os dados enviados estão com erro.', { field });

function indisponivel(nomes, oQueFazer) {
  const estao = nomes.length === 1 ? 'não está disponível' : 'não estão disponíveis';
  return new ConflictError('PRODUTO_INDISPONIVEL', `${juntarNomes(nomes)} ${estao} agora. ${oQueFazer}`, { field: 'itens' });
}

// `cancelado` se o pedido ou a nota foi cancelada. Senão, vale o status da nota.
function paraTela({ status, notaStatus, itens, ...pedido }) {
  const situacao = status === 'cancelado' || notaStatus === 'cancelada' ? 'cancelado' : notaStatus;
  // Pedido cancelado não tem entrega para mudar.
  const semEntrega = situacao === 'cancelado' && pedido.dataMudou;
  // Só ao abrir o pedido. O cancelado não foi entregue, mesmo que a nota tenha sido.
  const semFoto = situacao === 'cancelado' && pedido.fotos;
  // Só ao abrir o pedido. O cliente abre a nota só depois de entregue.
  const comNota = pedido.notaId !== undefined && { notaId: situacao === 'entregue' ? pedido.notaId : null };
  return { ...pedido, situacao, ...(semEntrega && { dataMudou: null }), ...(semFoto && { entregueEm: null, fotos: [] }), ...comNota, ...(itens && { itens: itens.sort(porNomeEUnidade) }) };
}

// RN04: enquanto a nota está `aberta` e antes do horário limite do dia dela.
const podeAlterar = ({ status, notaStatus, dataEntrega }, limite, agora) =>
  status === 'enviado' && notaStatus === 'aberta' && agora < pedirAte(dataEntrega, limite);

// Um pedido aberto, com até quando a pessoa pode mudar. Usar dentro da transação.
async function abrir(db, { id, clienteId, agora }) {
  const pedido = await pedidoModel.buscar(db, { id, clienteId });
  if (!pedido) return null;
  const limite = await configuracaoModel.buscar(db);
  return { ...paraTela(pedido), podeAlterar: podeAlterar(pedido, limite, agora), alterarAte: pedirAte(pedido.dataEntrega, limite) };
}

function limparItens(itens) {
  if (!itens.every((item) => ehUuid(item.produtoUnidadeId))) throw invalido('itens');
  // O mesmo id em maiúsculas é o mesmo produto.
  const limpos = itens.map((item) => ({ ...item, produtoUnidadeId: item.produtoUnidadeId.toLowerCase() }));
  if (new Set(limpos.map((item) => item.produtoUnidadeId)).size < limpos.length) {
    throw new ValidationError('ITEM_REPETIDO', 'Escolha cada produto uma vez só.', { field: 'itens' });
  }
  return limpos;
}

// RN21. O mesmo nome duas vezes são dois itens.
const limparDigitados = (itens) =>
  itens.map(({ nome, unidadeId, quantidade, observacao }) => {
    if (!ehUuid(unidadeId)) throw invalido('itensDigitados');
    return {
      nome: limparNome(nome, 'itensDigitados'),
      unidadeId: unidadeId.toLowerCase(),
      quantidade,
      observacao: limparTexto(observacao, { field: 'itensDigitados', maximo: 200, opcional: true }),
    };
  });

function limparDados({ id, dataEntrega, enderecoId, observacao, itens, itensDigitados = [] }) {
  if (!ehUuid(id)) throw invalido('id');
  if (!ehDia(dataEntrega)) throw invalido('dataEntrega');
  if (!ehUuid(enderecoId)) throw invalido('enderecoId');
  const quantos = itens.length + itensDigitados.length;
  if (quantos === 0) throw new ValidationError('PEDIDO_VAZIO', 'Escolha ao menos um produto.', { field: 'itens' });
  if (quantos > MAXIMO_DE_ITENS) throw invalido('itens');
  return {
    id: id.toLowerCase(),
    dataEntrega,
    enderecoId: enderecoId.toLowerCase(),
    observacao: limparTexto(observacao, { field: 'observacao', maximo: 200, opcional: true }),
    itens: limparItens(itens),
    digitados: limparDigitados(itensDigitados),
  };
}

// Os escritos à mão, prontos para gravar: sem produto e sem preço, esperando o admin.
async function montarDigitados(db, digitados) {
  const ids = [...new Set(digitados.map((item) => item.unidadeId))];
  const unidades = new Map((await unidadeModel.buscarVarias(db, ids)).map((u) => [u.id, u]));
  if (unidades.size < ids.length) throw invalido('itensDigitados');
  const inativa = [...unidades.values()].sort(porNome).find((u) => !u.ativo);
  if (inativa) {
    const nomes = new Set(digitados.filter((item) => item.unidadeId === inativa.id).map((item) => item.nome));
    const mensagem = `A unidade ${inativa.nome} não está mais disponível. Tire ${juntarNomes(nomes)} do pedido e escreva de novo.`;
    throw new ConflictError('UNIDADE_INDISPONIVEL', mensagem, { field: 'itensDigitados' });
  }
  return digitados.map(({ nome, unidadeId, quantidade, observacao }) => {
    const { nome: unidade, aceitaFracao } = unidades.get(unidadeId);
    return {
      situacao: 'aguardando', nome, nomeDigitado: nome, unidade, unidadeDigitadaId: unidadeId, aceitaFracao, quantidade, observacao, precoCentavos: null,
    };
  });
}

// O que será gravado: nome, unidade, conteúdo e preço de `horaDoPreco` (RN12, RN53). O preço enviado só compara.
async function montarItens(db, { itens, digitados, clienteId, horaDoPreco }) {
  const ids = itens.map((item) => item.produtoUnidadeId);
  const doBanco = new Map((await catalogoModel.buscarUnidades(db, { ids, clienteId, agora: horaDoPreco })).map((u) => [u.produtoUnidadeId, u]));
  if (doBanco.size < ids.length) throw invalido('itens');
  const prontos = itens.map(({ produtoUnidadeId, quantidade, precoCentavos = null }) => ({
    ...doBanco.get(produtoUnidadeId),
    situacao: 'ok',
    quantidade,
    precoVisto: precoCentavos,
  }));

  const escritos = await montarDigitados(db, digitados);
  conferirQuantidades([...prontos, ...escritos]);
  const produtos = (lista) => [...new Set(lista.map((item) => item.nome))];
  const faltando = produtos(prontos.filter((item) => !item.disponivel));
  if (faltando.length > 0) throw indisponivel(faltando, 'Tire do pedido para enviar.');
  const mudaram = produtos(prontos.filter((item) => item.precoVisto !== item.precoCentavos));
  if (mudaram.length > 0) {
    throw new ConflictError('PRECO_MUDOU', `O preço mudou: ${juntarNomes(mudaram)}. Confira o valor e envie de novo.`, { field: 'itens' });
  }
  return [...prontos, ...escritos];
}

// O cliente escolhido pela equipe: precisa existir e estar ativo. Devolve { id, nome }.
async function conferirCliente(db, clienteId) {
  const cliente = ehUuid(clienteId) && (await clienteModel.buscar(db, clienteId));
  if (!cliente) throw clienteNaoEncontrado();
  if (!cliente.ativo) throw clienteInativo();
  return { id: cliente.id, nome: cliente.nome };
}

// RN01 e RN02. Procurar antes de inserir é obrigatório: o índice `nota_unica_do_dia` não cobre nota em rota, entregue ou repetida no dia.
// RN05, só para a equipe: a confirmada volta para aberta e recebe o pedido. Se as que existem já saíram, nasce outra.
// RN66: com duas no mesmo status, vale a que já era do dia, e não a que o admin trouxe de outro.
async function acharOuCriarNota(db, { usuarioId, agora, daEquipe, ...lugarEDia }) {
  const achar = async () => {
    const notas = await notaModel.travarDoDia(db, lugarEDia);
    const com = (status) => {
      const dessas = notas.filter((nota) => nota.status === status);
      return dessas.find((nota) => !nota.repetidaNoDia) ?? dessas[0];
    };
    return com('aberta') ?? com('confirmada') ?? (daEquipe ? undefined : notas[0]);
  };
  let nota = await achar();
  if (!nota) {
    const notaId = await notaModel.criar(db, { ...lugarEDia, agora });
    if (notaId) {
      await notaModel.registrarStatus(db, { notaId, depois: 'aberta', feitoPor: usuarioId, agora });
      return { notaId, reabriu: false };
    }
    nota = await achar();
  }
  const reabriu = daEquipe && nota?.status === 'confirmada';
  if (reabriu) {
    await reabrirTravada(db, { notaId: nota.id, usuarioId, agora, automatico: true });
  } else if (nota?.status !== 'aberta') {
    throw new ConflictError('NOTA_FECHADA', `A entrega de ${diaEMes(lugarEDia.dataEntrega)} neste endereço já foi fechada. Escolha outra data.`, {
      field: 'dataEntrega',
    });
  }
  return { notaId: nota.id, reabriu };
}

// Ordem das travas, igual em todo o sistema: preços, endereço, cliente, nota, pedido e, por último, unidade e produto.
async function gravar(db, { usuarioId, clienteId, daEquipe, now, agora, dados }) {
  const { id, dataEntrega, enderecoId, observacao, itens, digitados } = dados;
  await precoModel.travarParaLer(db);
  // Lida depois da trava: com a hora de chegada, quem esperou um lançamento não veria o preço dele e o item ficaria vazio.
  const horaDoPreco = now();
  // A fila dos pedidos daquele lugar.
  const endereco = await enderecoModel.travarParaPedido(db, { id: enderecoId, clienteId });

  // Antes de qualquer outra conferência: o envio repetido devolve o que está gravado, mesmo que hoje fosse recusado.
  const usado = await pedidoModel.buscarAutor(db, id);
  if (usado && (usado.criadoPor !== usuarioId || usado.clienteId !== clienteId)) {
    throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  }
  if (usado) return { reabriu: false, repetido: true };

  if (!endereco && daEquipe) await conferirCliente(db, clienteId);
  if (!endereco) throw new NotFoundError('ENDERECO_NAO_ENCONTRADO', 'Endereço não encontrado.', { field: 'enderecoId' });
  if (!endereco.clienteAtivo) throw daEquipe ? clienteInativo() : semSessao();
  if (!endereco.ativo) {
    throw new ConflictError('ENDERECO_INATIVO', 'Este endereço não está mais disponível. Escolha outro.', { field: 'enderecoId' });
  }
  if (daEquipe) conferirDataDaEquipe(dataEntrega, agora);
  else conferirData(dataEntrega, await configuracaoModel.buscar(db), agora);

  const prontos = await montarItens(db, { itens, digitados, clienteId, horaDoPreco });
  const { notaId, reabriu } = await acharOuCriarNota(db, { clienteId, enderecoId, dataEntrega, usuarioId, agora, daEquipe });
  await pedidoModel.criar(db, { id, notaId, observacao, criadoPor: usuarioId, agora });
  await pedidoModel.criarItens(db, id, prontos);
  return { reabriu, repetido: false };
}

// `ler` monta a resposta na mesma transação, do pedido novo ou do que já estava gravado.
async function enviar({ pool, now }, quem, corpo, ler) {
  // A hora de chegada, lida antes de tudo: quem chegou antes do horário limite não o perde esperando a vez.
  const agora = now();
  const dados = limparDados(corpo);
  const tentar = () =>
    escrever(pool, async (db) => {
      const gravado = await gravar(db, { ...quem, now, agora, dados });
      return ler(db, { id: dados.id, agora, ...gravado });
    });
  try {
    return await tentar();
  } catch (err) {
    // O mesmo id em dois endereços ao mesmo tempo passa pela procura nos dois. Agora ele já está gravado.
    if (err.code === REPETIDO && err.constraint === 'pedidos_pkey') return tentar();
    throw err;
  }
}

// `usuarioId` e `clienteId` vêm da sessão, nunca do corpo. Devolve { pedido, repetido }.
const criar = (contexto, { usuarioId, clienteId }, corpo) =>
  enviar(contexto, { usuarioId, clienteId, daEquipe: false }, corpo, async (db, { id, agora, repetido }) => ({
    pedido: await abrir(db, { id, clienteId, agora }),
    repetido,
  }));

// `usuarioId` vem da sessão, e o cliente escolhido, do caminho.
async function criarPelaEquipe(contexto, { usuarioId, clienteId }, corpo) {
  if (!ehUuid(clienteId)) throw clienteNaoEncontrado();
  const quem = { usuarioId, clienteId: clienteId.toLowerCase(), daEquipe: true };
  return enviar(contexto, quem, corpo, async (db, { id, reabriu, repetido }) => {
    const { pedidoId, notaId, notaNumero, dataEntrega } = await pedidoModel.buscarOnde(db, id);
    return { pedidoId, notaId, notaNumero, dataEntrega, reabriu, repetido };
  });
}

// Trava a nota e depois o pedido, e só então lê: quem esperou decide pelo que vale agora.
// Não trava o endereço: quem envia um pedido o trava antes da nota, e os dois se encontram na trava da nota.
async function travarParaMudar(db, { id, clienteId }) {
  const nota = await pedidoModel.buscarNota(db, { id, clienteId });
  if (!nota) throw naoEncontrado();
  if (!nota.clienteAtivo) throw semSessao();
  await notaModel.travar(db, nota.notaId);
  await pedidoModel.travar(db, id);
  return { notaId: nota.notaId, pedido: await pedidoModel.buscar(db, { id, clienteId }) };
}

async function conferirSePodeAlterar(db, pedido, agora) {
  if (podeAlterar(pedido, await configuracaoModel.buscar(db), agora)) return;
  throw new ConflictError('PEDIDO_FECHADO', 'Este pedido não pode mais ser mudado.');
}

function limparAlteracao({ versao, observacao, itens }) {
  if (itens.length === 0) throw new ValidationError('PEDIDO_VAZIO', 'Para tirar tudo, cancele o pedido.', { field: 'itens' });
  if (!itens.every((item) => ehUuid(item.id))) throw invalido('itens');
  const quantidades = new Map(itens.map(({ id, quantidade }) => [id.toLowerCase(), quantidade]));
  if (quantidades.size < itens.length) throw invalido('itens');
  // Sem o campo, a observação fica como está. Texto vazio apaga.
  const texto = observacao === undefined ? undefined : limparTexto(observacao, { field: 'observacao', maximo: 200, opcional: true });
  return { versao, observacao: texto, quantidades };
}

// Item que o admin já ajustou: o cliente diminui ou tira, mas não aumenta (RN04). A regra inteira é esta função.
function conferirAjustados(mudados) {
  const aumentados = mudados.filter((item) => item.editado && item.quantidade > item.antes);
  if (aumentados.length === 0) return;
  const nomes = juntarNomes(new Set(aumentados.map((item) => item.nome)));
  const mensagem = `Já ajustado por nós: ${nomes}. Dá para diminuir, mas não aumentar. Se precisar de mais, faça outro pedido.`;
  throw new ConflictError('ITEM_AJUSTADO', mensagem, { field: 'itens' });
}

// Só o que mudou é conferido. Produto indisponível pode ficar como está ou diminuir, mas não aumentar.
async function conferirMudancas(db, mudados, { clienteId, agora }) {
  conferirQuantidades(mudados);
  conferirAjustados(mudados);
  const aumentados = mudados.filter((item) => item.quantidade > item.antes && item.produtoUnidadeId);
  if (aumentados.length === 0) return;
  const unidades = await catalogoModel.buscarUnidades(db, { ids: aumentados.map((item) => item.produtoUnidadeId), clienteId, agora });
  const disponiveis = new Set(unidades.filter((u) => u.disponivel).map((u) => u.produtoUnidadeId));
  const faltando = [...new Set(aumentados.filter((item) => !disponiveis.has(item.produtoUnidadeId)).map((item) => item.nome))];
  if (faltando.length > 0) throw indisponivel(faltando, 'Não dá para aumentar a quantidade.');
}

// RN04: muda quantidade, tira item e muda a observação, também do escrito à mão, resolvido ou não.
// O recusado e o removido não contam: não podem vir no corpo e continuam no pedido, com o motivo. Preço e nome continuam os de quando foi pedido (RN12, RN53).
async function alterar({ pool, now }, { usuarioId, clienteId }, id, corpo) {
  if (!ehUuid(id)) throw naoEncontrado();
  const agora = now();
  const { versao, quantidades, ...limpo } = limparAlteracao(corpo);
  return escrever(pool, async (db) => {
    const { notaId, pedido } = await travarParaMudar(db, { id, clienteId });
    await conferirSePodeAlterar(db, pedido, agora);
    if (pedido.versao !== versao) throw pedidoMudou();
    const observacao = limpo.observacao === undefined ? pedido.observacao : limpo.observacao;
    // Lida depois da trava: `nota_edicoes` segue a ordem em que as mudanças aconteceram.
    const horaDaMudanca = now();
    const mudaveis = pedido.itens.filter((item) => item.situacao !== 'recusado' && item.quantidade > 0);
    const ficam = mudaveis
      .filter((item) => quantidades.has(item.id))
      .map((item) => ({ ...item, antes: item.quantidade, quantidade: quantidades.get(item.id) }));
    if (ficam.length < quantidades.size) throw invalido('itens');
    const mudados = ficam.filter((item) => item.quantidade !== item.antes);
    await conferirMudancas(db, mudados, { clienteId, agora });

    if (mudados.length > 0 || ficam.length < mudaveis.length || observacao !== pedido.observacao) {
      await pedidoModel.guardarVersao(db, { pedidoId: id, conteudo: conteudoDaVersao(pedido), alteradoPor: usuarioId, agora });
      await pedidoModel.alterar(db, { id, observacao });
      // O editado que o cliente tira fica como removido (RN07), e toda mudança nele é registrada: o motivo do admin não explica o que o cliente fez.
      // O já marcado na coleta também fica: a mercadoria pode ter sido comprada.
      const marcados = new Set(await coletaModel.listarMarcados(db, id));
      const tirados = mudaveis
        .filter((item) => (item.editado || marcados.has(item.id)) && !quantidades.has(item.id))
        .map((item) => ({ ...item, antes: item.quantidade, quantidade: 0 }));
      // Antes de trocar: é o registro que faz o tirado guardar `qtd_pedida`.
      for (const item of [...mudados.filter((mudado) => mudado.editado), ...tirados]) {
        await notaModel.registrarEdicao(db, {
          notaId, itemId: item.id, qtdAntes: item.antes, qtdDepois: item.quantidade, precoAntesCentavos: item.precoCentavos, precoDepoisCentavos: item.precoCentavos,
          motivo: item.quantidade === 0 ? TIRADO : DIMINUIDO, editadoPor: usuarioId, agora: horaDaMudanca,
        });
      }
      await pedidoModel.trocarItens(db, id, [...ficam, ...tirados]);
    }
    return abrir(db, { id, clienteId, agora });
  });
}

// Repetir devolve o mesmo resultado.
async function cancelar({ pool, now }, { usuarioId, clienteId }, id) {
  if (!ehUuid(id)) throw naoEncontrado();
  const agora = now();
  return escrever(pool, async (db) => {
    const { notaId, pedido } = await travarParaMudar(db, { id, clienteId });
    if (pedido.status !== 'cancelado') {
      await conferirSePodeAlterar(db, pedido, agora);
      await cancelarTravado(db, { id: pedido.id, notaId, usuarioId, agora });
    }
    return abrir(db, { id, clienteId, agora });
  });
}

async function listar({ pool }, { usuarioId, clienteId }) {
  return (await lerComo(pool, usuarioId, (db) => pedidoModel.listar(db, clienteId))).map(paraTela);
}

async function buscar({ pool, now }, { usuarioId, clienteId }, id) {
  const agora = now();
  const pedido = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => abrir(db, { id, clienteId, agora })));
  if (!pedido) throw naoEncontrado();
  return pedido;
}

// A próxima entrega: as notas ativas do dia mais próximo, inclusive atrasado. E o que falta pagar do que já foi entregue, sem descontar o crédito.
async function verInicio({ pool }, { usuarioId, clienteId }) {
  return lerComo(
    pool,
    usuarioId,
    async (db) => ({ proximasEntregas: await notaModel.listarProximas(db, clienteId), ...(await pagamentoModel.somarDoCliente(db, clienteId)) }),
    { mesmoInstante: true }
  );
}

async function opcoesDeEntrega({ pool, now }, { usuarioId, clienteId }) {
  const agora = now();
  const { limite, enderecos } = await lerComo(pool, usuarioId, async (db) => ({
    limite: await configuracaoModel.buscar(db),
    enderecos: await enderecoModel.listarAtivos(db, clienteId),
  }));
  return { datas: listarDatas(limite, agora), enderecos: enderecos.sort(porDescricao) };
}

module.exports = { alterar, buscar, cancelar, conferirCliente, criar, criarPelaEquipe, listar, opcoesDeEntrega, verInicio };
