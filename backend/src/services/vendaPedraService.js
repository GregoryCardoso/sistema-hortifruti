// A venda na pedra (RN42 a RN48): na hora, sem cliente e sem nota. Com itens ou só com o total. O preço é livre e não muda `precos`.
// Uma venda não disputa nada com outra: por isso não há trava.
const { ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEmSaoPaulo } = require('../lib/datas');
const { reais, subtotal } = require('../lib/dinheiro');
const { porNomeEUnidade } = require('../lib/ordem');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const vendaPedraModel = require('../models/vendaPedraModel');
const { comNomeDaEpoca, conferirMudanca, corrigir: trocar, mesmosItens } = require('./correcao');
const { horaDoToque } = require('./horaDoToque');
const { invalido } = require('./notaService');
const { conferirDia } = require('./painelService');
const { conferirValor } = require('./precoService');
const { lerProduto } = require('./produtoEscolhido');
const { conferirQuantidades } = require('./quantidade');

// O limite do pedido.
const MAXIMO_DE_ITENS = 300;
const VALORES = ['totalCentavos', 'pixCentavos', 'dinheiroCentavos', 'cartaoCentavos'];

const naoEncontrada = () => new NotFoundError('VENDA_NAO_ENCONTRADA', 'Venda não encontrada.');

// O único lugar que escolhe o dia da venda: o do calendário, em São Paulo.
const diaDaVenda = (vendidaEm) => diaEmSaoPaulo(vendidaEm);

const somar = (valores) => valores.reduce((soma, valor) => soma + valor, 0);

// Quem vendeu e quem anulou, só para o admin. `unidadeId` do item é a do escrito à mão.
function paraTela({ autorId, vendidoPor, anuladaPor, anuladaEm, motivoAnulacao, ...venda }, { id: usuarioId, papel }) {
  const admin = papel === 'admin';
  return {
    ...venda,
    itens: venda.itens.map(({ unidadeDigitadaId, ...item }) => ({ ...item, unidadeId: unidadeDigitadaId })).sort(porNomeEUnidade),
    minha: autorId === usuarioId,
    ...(admin && { vendidoPor }),
    anulacao: anuladaEm && { motivo: motivoAnulacao, em: anuladaEm, ...(admin && { por: anuladaPor }) },
  };
}

// Sem `data`, vale hoje. O RLS é a segunda barreira do funcionário.
function limparData(data, papel, hoje) {
  if (data === undefined) return hoje;
  conferirDia(data);
  if (papel === 'funcionario' && data !== hoje) throw new ValidationError('DATA_INVALIDA', 'Você só vê as vendas de hoje.', { field: 'data' });
  if (data > hoje) throw new ValidationError('DATA_INVALIDA', 'Escolha até hoje.', { field: 'data' });
  return data;
}

// Sem limite de linhas: é um dia só. Os totais somam só o que a pessoa pode ver, sem as anuladas.
async function listar({ pool, now }, usuario, { data: digitada }) {
  const hoje = diaDaVenda(now());
  const data = limparData(digitada, usuario.papel, hoje);
  const vendas = await lerComo(pool, usuario.id, (db) => vendaPedraModel.listar(db, { data, comAutores: usuario.papel === 'admin' }));
  const valendo = vendas.filter(({ anuladaEm }) => !anuladaEm);
  const totais = Object.fromEntries(VALORES.map((campo) => [campo, somar(valendo.map((venda) => venda[campo]))]));
  return { hoje, data, totais, vendas: vendas.map((venda) => paraTela(venda, usuario)) };
}

function doMesmoAutor(venda, usuario) {
  if (venda.autorId !== usuario.id) throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  return paraTela(venda, usuario);
}

// Ausente é só o total. Vazia é defeito da tela, e não outro modo.
async function lerItens(db, digitados) {
  if (digitados === undefined) return [];
  if (digitados.length === 0) throw new ValidationError('SEM_ITENS', 'Adicione ao menos um produto.', { field: 'itens' });
  if (digitados.length > MAXIMO_DE_ITENS) throw invalido('itens');
  const itens = [];
  for (const { quantidade, precoCentavos, ...qual } of digitados) {
    conferirValor(precoCentavos, 'itens');
    itens.push({ ...(await lerProduto(db, qual)), quantidade, precoCentavos });
  }
  conferirQuantidades(itens);
  return itens;
}

// RN44: soma os totais já arredondados de cada item.
function conferirSoma(itens, recebido) {
  const total = somar(itens.map(({ quantidade, precoCentavos }) => subtotal(quantidade, precoCentavos)));
  if (total === recebido) return;
  throw new ValidationError('SOMA_DIFERENTE', `Os produtos somam ${reais(total)}, e o recebido soma ${reais(recebido)}. Confira e salve de novo.`, { field: 'formas' });
}

async function lerVenda(db, { itens: digitados, pixCentavos = 0, dinheiroCentavos = 0, cartaoCentavos = 0 }) {
  const formas = { pixCentavos, dinheiroCentavos, cartaoCentavos };
  for (const [campo, valor] of Object.entries(formas)) conferirValor(valor, campo);
  const recebido = somar(Object.values(formas));
  if (recebido === 0) throw new ValidationError('SEM_VALOR', 'Digite quanto recebeu.', { field: 'formas' });
  const itens = await lerItens(db, digitados);
  if (itens.length > 0) conferirSoma(itens, recebido);
  return { formas, itens };
}

// Diz se gravou. Com o mesmo `id` ao mesmo tempo, só a primeira.
async function gravar(db, { formas, itens, ...venda }) {
  const nova = await vendaPedraModel.criar(db, { ...venda, ...formas });
  if (nova && itens.length > 0) await vendaPedraModel.criarItens(db, venda.id, itens);
  return nova;
}

function conferirPessoa(pessoaId, usuario) {
  if (pessoaId !== usuario.id) throw new ConflictError('OUTRA_PESSOA', 'A conta mudou neste aparelho. Entre de novo com a sua.');
}

// `pessoaId` é de quem estava no aparelho ao salvar: se a conta mudou, nada é gravado no nome de outra pessoa.
// Reenviar com o mesmo `id` devolve o que está gravado, mesmo anulado, antes de conferir qualquer regra.
async function registrar({ pool, now }, usuario, { id, pessoaId, haSegundos, ...digitada }) {
  conferirPessoa(pessoaId, usuario);
  if (!ehUuid(id)) throw invalido('id');
  const agora = now();
  return escrever(pool, async (db) => {
    const gravada = await vendaPedraModel.buscar(db, id);
    if (gravada) return { venda: doMesmoAutor(gravada, usuario), repetido: true };
    const vendidaEm = horaDoToque(agora, haSegundos);
    const nova = await gravar(db, { ...(await lerVenda(db, digitada)), id, data: diaDaVenda(vendidaEm), usuarioId: usuario.id, vendidaEm, agora });
    return { venda: doMesmoAutor(await vendaPedraModel.buscar(db, id), usuario), repetido: !nova };
  });
}

// Só o admin, de qualquer dia (RN47). Repetir devolve a gravada, com o primeiro motivo.
async function anular({ pool, now }, usuario, id, { motivo: digitado }) {
  const motivo = limparTexto(digitado, { field: 'motivo', maximo: 200 });
  if (!ehUuid(id)) throw naoEncontrada();
  return escrever(pool, async (db) => {
    await vendaPedraModel.anular(db, { id, motivo, usuarioId: usuario.id, agora: now() });
    const venda = await vendaPedraModel.buscar(db, id);
    if (!venda) throw naoEncontrada();
    return paraTela(venda, usuario);
  });
}

// RN68. O dia, a hora e o autor são os da errada: o dinheiro continua com quem recebeu.
async function corrigir({ pool, now }, usuario, id, { id: novoId, pessoaId, ...digitada }) {
  conferirPessoa(pessoaId, usuario);
  return escrever(pool, async (db) => {
    const { gravado, repetido } = await trocar(db, {
      model: vendaPedraModel, id, novoId, usuarioId: usuario.id, agora: now(), naoEncontrado: naoEncontrada,
      jaAnulado: 'Esta venda já foi anulada ou corrigida. Confira na lista.',
      async preparar(errada) {
        const { formas, itens } = await lerVenda(db, digitada);
        conferirMudanca(Object.entries(formas).some(([campo, valor]) => valor !== errada[campo]) || !mesmosItens(errada.itens, itens));
        return { formas, itens: itens.map((item) => comNomeDaEpoca(item, errada.itens)) };
      },
      gravar: (errada, dados) => gravar(db, { ...dados, data: errada.data, vendidaEm: errada.vendidaEm }),
    });
    return { venda: paraTela(gravado, usuario), repetido };
  });
}

module.exports = { anular, corrigir, listar, registrar };
