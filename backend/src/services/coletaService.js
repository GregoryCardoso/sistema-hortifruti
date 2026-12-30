// A coleta: o que foi pego em cada dia, por produto, unidade e fornecedor (RN31, RN32, RN58 e RN59). Não lê nem trava nota ou pedido.
const { ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { diaEmSaoPaulo, somarDias } = require('../lib/datas');
const { porNome, porNomeEUnidade } = require('../lib/ordem');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const coletaModel = require('../models/coletaModel');
const fornecedorModel = require('../models/fornecedorModel');
const unidadeModel = require('../models/unidadeModel');
const { lerProdutos, lerUnidades } = require('./catalogoService');
const { invalido } = require('./notaService');
const { conferirDia } = require('./painelService');
const { conferirQuantidades } = require('./quantidade');

const TRINTA_DIAS = 30 * 24 * 60 * 60;

const naoEncontrado = () => new NotFoundError('LANCAMENTO_NAO_ENCONTRADO', 'Lançamento não encontrado.');

// Vale só o relógio da API. Ontem entra porque a coleta da tarde é conferida de madrugada.
function diasDe(agora) {
  const hoje = diaEmSaoPaulo(agora);
  return { hoje, ontem: somarDias(hoje, -1) };
}

const funcionarioVe = (dia, { hoje, ontem }) => [hoje, ontem].includes(dia);

// Sem `data`, vale hoje.
function limparData(data, papel, dias) {
  if (data === undefined) return dias.hoje;
  conferirDia(data);
  if (papel === 'funcionario' && !funcionarioVe(data, dias)) throw new ValidationError('DATA_INVALIDA', 'Escolha hoje ou ontem.', { field: 'data' });
  if (data > dias.hoje) throw new ValidationError('DATA_INVALIDA', 'Escolha até hoje.', { field: 'data' });
  return data;
}

async function ver({ pool, now }, { id: usuarioId, papel }, digitados) {
  const dias = diasDe(now());
  const data = limparData(digitados.data, papel, dias);
  const linhas = await lerComo(pool, usuarioId, (db) => coletaModel.listar(db, { data, usuarioId, comAutores: papel === 'admin' }));
  return { ...dias, data, linhas: linhas.sort((a, b) => porNomeEUnidade(a, b) || (a.id < b.id ? -1 : 1)) };
}

// O que está ativo. Produto em falta também: a falta é para quem compra. Nada de preço, telefone ou documento.
const opcoes = ({ pool, now }, { id: usuarioId }) =>
  lerComo(pool, usuarioId, async (db) => ({
    produtos: (await lerProdutos(db, { clienteId: null, agora: now() })).map(({ id, nome, unidades }) => ({
      id,
      nome,
      unidades: unidades.map(({ produtoUnidadeId, nome: unidade, conteudo, aceitaFracao }) => ({ produtoUnidadeId, nome: unidade, conteudo, aceitaFracao })),
    })),
    unidades: await lerUnidades(db),
    fornecedores: (await coletaModel.listarFornecedores(db)).sort(porNome),
  }));

// Quem lançou, só para o admin. Nunca a soma do dia: quem está sem a lista não pode contar com ela.
const paraTela = ({ id, nome, unidade, conteudo, fornecedor, quantidade, lancadoEm, autorId, autor, motivoAnulacao }, { id: usuarioId, papel }) => ({
  id, nome, unidade, conteudo, fornecedor, quantidade, lancadoEm, meu: autorId === usuarioId, motivoAnulacao, ...(papel === 'admin' && { lancadoPor: autor }),
});

function doMesmoAutor(lancamento, usuario) {
  if (lancamento.autorId !== usuario.id) throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  return paraTela(lancamento, usuario);
}

// Do catálogo ou escrito à mão. O desativado depois de a pessoa ver a lista também vale: a mercadoria já foi pega.
async function lerProduto(db, { produtoUnidadeId, nome: digitado, unidadeId }) {
  if (produtoUnidadeId !== undefined) {
    if (digitado !== undefined || unidadeId !== undefined) throw invalido('produtoUnidadeId');
    const produto = ehUuid(produtoUnidadeId) && (await coletaModel.buscarProduto(db, produtoUnidadeId));
    if (!produto) throw new NotFoundError('ITEM_NAO_ENCONTRADO', 'Este produto não existe mais no cadastro.', { field: 'produtoUnidadeId' });
    return { produtoUnidadeId, ...produto };
  }
  const nome = limparTexto(digitado, { field: 'nome', maximo: 80, comLetra: true });
  if (!unidadeId) throw new ValidationError('CAMPO_OBRIGATORIO', 'Preencha este campo.', { field: 'unidadeId' });
  const [unidade] = ehUuid(unidadeId) ? await unidadeModel.buscarVarias(db, [unidadeId]) : [];
  if (!unidade) throw invalido('unidadeId');
  return { unidadeDigitadaId: unidadeId, nome, unidade: unidade.nome, aceitaFracao: unidade.aceitaFracao };
}

// `pessoaId` é de quem estava no aparelho ao lançar: se a conta mudou, nada é gravado no nome de outra pessoa.
// Reenviar com o mesmo `id` devolve o que está gravado, mesmo anulado, antes de conferir qualquer regra.
async function lancar({ pool, now }, usuario, { id, pessoaId, fornecedorId, quantidade, haSegundos, ...qual }) {
  if (pessoaId !== usuario.id) throw new ConflictError('OUTRA_PESSOA', 'A conta mudou neste aparelho. Entre de novo com a sua.');
  if (!ehUuid(id)) throw invalido('id');
  const agora = now();
  return escrever(pool, async (db) => {
    const gravado = await coletaModel.buscar(db, id);
    if (gravado) return { lancamento: doMesmoAutor(gravado, usuario), repetido: true };
    if (haSegundos < 0 || haSegundos > TRINTA_DIAS) throw invalido('haSegundos');
    const produto = await lerProduto(db, qual);
    conferirQuantidades([{ ...produto, quantidade }], 'quantidade');
    if (!ehUuid(fornecedorId) || !(await fornecedorModel.buscar(db, fornecedorId))) {
      throw new NotFoundError('FORNECEDOR_NAO_ENCONTRADO', 'Fornecedor não encontrado. Escolha outro na lista.', { field: 'fornecedorId' });
    }
    const lancadoEm = new Date(agora.getTime() - haSegundos * 1000);
    const novo = await coletaModel.lancar(db, { id, ...produto, fornecedorId, quantidade, usuarioId: usuario.id, lancadoEm, agora });
    const lancamento = await coletaModel.buscar(db, id);
    // Só a marcação antiga zerada, que não aparece, tem o `id` e não é encontrada.
    if (!lancamento) throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
    return { lancamento: doMesmoAutor(lancamento, usuario), repetido: !novo };
  });
}

// Repetir não muda nada. O funcionário só alcança o próprio, de hoje ou ontem: o resto é como se não existisse.
async function anular({ pool, now }, usuario, id, { motivo: digitado }) {
  if (!ehUuid(id)) throw naoEncontrado();
  const motivo = limparTexto(digitado, { field: 'motivo', maximo: 200 });
  const agora = now();
  return escrever(pool, async (db) => {
    const atual = await coletaModel.buscar(db, id);
    const alcanca = atual && (usuario.papel === 'admin' || (atual.autorId === usuario.id && funcionarioVe(diaEmSaoPaulo(atual.lancadoEm), diasDe(agora))));
    if (!alcanca) throw naoEncontrado();
    await coletaModel.anular(db, { id, motivo, usuarioId: usuario.id, agora });
    return paraTela(await coletaModel.buscar(db, id), usuario);
  });
}

module.exports = { anular, lancar, opcoes, ver };
