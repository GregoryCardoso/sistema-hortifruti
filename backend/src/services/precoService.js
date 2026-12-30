// Preços do dia: o admin lança o preço geral, e os itens sem preço das notas abertas o recebem na mesma hora (RN13).
const { ConflictError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { juntarNomes, porNome } = require('../lib/ordem');
const { ehUuid } = require('../lib/uuid');
const pedidoModel = require('../models/pedidoModel');
const precoModel = require('../models/precoModel');
const { guardarAntes, itemNaoEncontrado, itemResolvido, travarItem } = require('./itemDaNota');

const MAXIMO_DE_LINHAS = 500;
const VALOR_MAXIMO = 9_999_999;

const invalido = () => new ValidationError('CAMPO_INVALIDO', 'Os dados enviados estão com erro.', { field: 'precos' });

function conferirValor(centavos, field) {
  if (centavos < 0 || centavos > VALOR_MAXIMO) throw new ValidationError('PRECO_INVALIDO', 'Use um valor até R$ 99.999,99.', { field });
}

const porProdutoEUnidade = (a, b) => porNome(a, b) || Number(b.principal) - Number(a.principal) || porNome({ nome: a.unidade }, { nome: b.unidade });

// Entra também o desativado que ainda tem item sem preço: sem isso, a nota dele nunca poderia ser confirmada (RN16).
async function listar({ pool, now }, usuarioId) {
  const agora = now();
  const { semPreco, gerais, avulsos } = await lerComo(pool, usuarioId, async (db) => {
    const contados = await pedidoModel.contarSemPreco(db);
    return {
      semPreco: new Map(contados.map(({ produtoUnidadeId, quantos }) => [produtoUnidadeId, quantos])),
      gerais: await precoModel.listarGerais(db, { ids: contados.map((item) => item.produtoUnidadeId), agora }),
      avulsos: await pedidoModel.listarAvulsosSemPreco(db),
    };
  });
  const precos = gerais.sort(porProdutoEUnidade).map(({ produtoUnidadeId, nome, categoria, unidade, conteudo, disponivel, ativo, precoCentavos, desde }) => ({
    produtoUnidadeId, nome, categoria, unidade, conteudo, disponivel, ativo, precoCentavos, desde, itensSemPreco: semPreco.get(produtoUnidadeId) ?? 0,
  }));
  return { precos, avulsos };
}

function limparPrecos(precos) {
  if (precos.length === 0) throw new ValidationError('SEM_PRECO_NOVO', 'Digite ao menos um preço.', { field: 'precos' });
  if (precos.length > MAXIMO_DE_LINHAS || !precos.every((preco) => ehUuid(preco.produtoUnidadeId))) throw invalido();
  const limpos = precos.map(({ produtoUnidadeId, valorCentavos, vistoCentavos = null }) => {
    conferirValor(valorCentavos, 'precos');
    // O mesmo id em maiúsculas é o mesmo produto.
    return { produtoUnidadeId: produtoUnidadeId.toLowerCase(), valorCentavos, vistoCentavos };
  });
  if (new Set(limpos.map((preco) => preco.produtoUnidadeId)).size < limpos.length) throw invalido();
  return limpos;
}

// Preço igual ao vigente não vira linha nova, mas ainda preenche: repetir depois de uma resposta perdida não duplica.
async function lancar({ pool, now }, usuarioId, corpo) {
  const precos = limparPrecos(corpo.precos);
  const ids = precos.map((preco) => preco.produtoUnidadeId);
  return escrever(pool, async (db) => {
    await precoModel.travarParaLancar(db);
    // Lida depois da trava: o preço de quem lançou por último é sempre o mais novo.
    const agora = now();
    const atuais = new Map((await precoModel.buscarGerais(db, { ids, agora })).map((atual) => [atual.produtoUnidadeId, atual]));
    if (atuais.size < ids.length) throw invalido();
    const novos = precos.filter((preco) => preco.valorCentavos !== atuais.get(preco.produtoUnidadeId).precoCentavos);
    const mudaram = novos.filter((preco) => preco.vistoCentavos !== atuais.get(preco.produtoUnidadeId).precoCentavos);
    if (mudaram.length > 0) {
      const nomes = juntarNomes(new Set(mudaram.map((preco) => atuais.get(preco.produtoUnidadeId).nome)));
      throw new ConflictError('PRECO_JA_MUDOU', `Outra pessoa mudou o preço: ${nomes}. Confira e salve de novo.`, { field: 'precos' });
    }
    // Se o relógio do servidor voltou, há preço com hora à frente, que venceria o de agora quando ela chegasse.
    // O valor entra também logo depois dele: vale já e continua valendo.
    const adiantados = new Map((await precoModel.listarAdiantados(db, { ids, agora })).map((adiantado) => [adiantado.produtoUnidadeId, adiantado]));
    const depois = precos.flatMap((preco) => {
      const adiantado = adiantados.get(preco.produtoUnidadeId);
      return adiantado && adiantado.precoCentavos !== preco.valorCentavos ? [{ ...preco, desde: new Date(new Date(adiantado.desde).getTime() + 1) }] : [];
    });
    const linhas = [...novos.map((preco) => ({ ...preco, desde: agora })), ...depois];
    if (linhas.length > 0) await precoModel.criarGerais(db, { precos: linhas, definidoPor: usuarioId });

    const notaIds = await pedidoModel.travarNotasSemPreco(db, ids);
    const itensPreenchidos = notaIds.length > 0 ? await pedidoModel.preencherPrecos(db, { notaIds, produtoUnidadeIds: ids, agora }) : 0;
    return { precosSalvos: novos.length, itensPreenchidos };
  });
}

// O item aceito "só desta vez" não tem preço no catálogo: recebe o valor direto. Não lê a tabela de preços, e por isso não pega a trava dela.
async function definirDoItem({ pool, now }, usuarioId, itemId, { valorCentavos }) {
  conferirValor(valorCentavos, 'valorCentavos');
  if (!ehUuid(itemId)) throw itemNaoEncontrado();
  const agora = now();
  return escrever(pool, async (db) => {
    const { pedido, item } = await travarItem(db, itemId.toLowerCase());
    if (item.situacao === 'aguardando') throw new ConflictError('ITEM_AGUARDANDO', 'Resolva este item em Pedidos antes de pôr o preço.');
    if (item.situacao === 'recusado') throw itemResolvido();
    if (item.precoCentavos !== null) throw new ConflictError('ITEM_COM_PRECO', 'Este item já tem preço.');
    if (item.produtoUnidadeId) {
      throw new ConflictError('ITEM_DO_CATALOGO', 'Este produto está no catálogo. Ponha o preço em Preços do dia.');
    }
    // Removido da nota (RN07): não é pendência e não aparece na lista.
    if (item.quantidade === 0) throw itemNaoEncontrado();
    await guardarAntes(db, { pedido, usuarioId, agora });
    await pedidoModel.definirPreco(db, item.id, valorCentavos);
    return { id: item.id, nome: item.nome, precoCentavos: valorCentavos };
  });
}

module.exports = { conferirValor, definirDoItem, lancar, listar };
