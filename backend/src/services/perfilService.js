const { ConflictError, NotFoundError, ValidationError, semPermissao } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { porNome } = require('../lib/ordem');
const { normalizarTelefone } = require('../lib/telefone');
const { limparTexto } = require('../lib/texto');
const { ehUuid } = require('../lib/uuid');
const clienteModel = require('../models/clienteModel');
const conviteModel = require('../models/conviteModel');
const fornecedorModel = require('../models/fornecedorModel');
const perfilModel = require('../models/perfilModel');
const sessaoModel = require('../models/sessaoModel');
const { naoEncontrado: clienteNaoEncontrado } = require('./clienteService');
const { naoEncontrado: fornecedorNaoEncontrado } = require('./fornecedorService');

const MAXIMO_DO_NOME = 60;
// Os papéis de quem é da equipe. De um para o outro, só outro admin troca.
const PAPEIS_DA_EQUIPE = ['admin', 'funcionario'];

const naoEncontrado = () => new NotFoundError('PERFIL_NAO_ENCONTRADO', 'Pessoa não encontrada.');
const proprioAcesso = (acao) => new ConflictError('PROPRIO_ACESSO', `Você não pode ${acao}. Peça a outro administrador.`);

function deOnde({ clienteNome, fornecedorNome }) {
  if (clienteNome !== null) return `do cliente ${clienteNome}`;
  return fornecedorNome === null ? 'da equipe' : `do fornecedor ${fornecedorNome}`;
}

// Com o telefone travado. `menosId` é a pessoa que está sendo editada.
async function recusarTelefoneRepetido(db, telefone, menosId) {
  const dono = await perfilModel.buscarDono(db, telefone);
  if (!dono || dono.id === menosId) return;
  const situacao = dono.ativo ? '' : ' A pessoa está desativada.';
  throw new ConflictError('TELEFONE_JA_CADASTRADO', `Este telefone já é de ${dono.nome}, ${deOnde(dono)}.${situacao}`, { field: 'telefone' });
}

// Junta às pessoas se têm senha e até quando vale o link aberto. `db` é do papel dono: o RLS esconde isso de todos.
async function comSituacao(db, pessoas, agora) {
  const situacoes = await perfilModel.buscarSituacoes(db, { ids: pessoas.map(({ id }) => id), agora });
  const porId = new Map(situacoes.map(({ id, ...situacao }) => [id, situacao]));
  return pessoas.map((pessoa) => ({ ...pessoa, ...porId.get(pessoa.id) }));
}

async function listarEquipe({ pool, now }, usuarioId) {
  const pessoas = await lerComo(pool, usuarioId, (db) => perfilModel.listarEquipe(db));
  return comSituacao(pool, pessoas.sort(porNome), now());
}

async function listarDoCliente({ pool, now }, usuarioId, clienteId) {
  if (!ehUuid(clienteId)) throw clienteNaoEncontrado();
  const pessoas = await lerComo(pool, usuarioId, async (db) => {
    if (!(await clienteModel.buscar(db, clienteId))) throw clienteNaoEncontrado();
    return perfilModel.listarDoCliente(db, clienteId);
  });
  return comSituacao(pool, pessoas.sort(porNome), now());
}

async function listarDoFornecedor({ pool, now }, usuarioId, fornecedorId) {
  if (!ehUuid(fornecedorId)) throw fornecedorNaoEncontrado();
  const pessoas = await lerComo(pool, usuarioId, async (db) => {
    if (!(await fornecedorModel.buscar(db, fornecedorId))) throw fornecedorNaoEncontrado();
    return perfilModel.listarDoFornecedor(db, fornecedorId);
  });
  return comSituacao(pool, pessoas.sort(porNome), now());
}

async function buscar({ pool, now }, usuarioId, id) {
  const pessoa = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => perfilModel.buscar(db, id)));
  if (!pessoa) throw naoEncontrado();
  return (await comSituacao(pool, [pessoa], now()))[0];
}

// Primeira coisa de toda transação que muda pessoa ou gera link. A ordem das travas é sempre esta:
// admins, telefones em ordem e, só depois, as linhas.
// Por isso a transação abre com `semConferir`: a linha de quem pede travada antes dos admins daria impasse.
// Outro admin pode ter tirado o acesso de quem pede enquanto esperava. Assim sempre sobra um admin.
async function travarComoAdmin(db, usuarioId) {
  await perfilModel.travarAdmins(db);
  const quemPede = await perfilModel.buscarAcessoPorId(db, usuarioId);
  if (!quemPede?.podeEntrar || quemPede.papel !== 'admin') throw semPermissao();
}

// Editar e desativar.
// `mudar` recebe a pessoa já travada, grava e devolve se ela perde os links e as sessões (RN54).
async function mexer({ pool, now }, { usuarioId, sessaoId, id, telefoneNovo }, mudar) {
  if (!ehUuid(id)) throw naoEncontrado();
  return escrever(pool, async (db) => {
    await travarComoAdmin(db, usuarioId);
    const encontrada = await perfilModel.buscar(db, id);
    if (!encontrada) throw naoEncontrado();
    const telefones = [...new Set([encontrada.telefone, telefoneNovo ?? encontrada.telefone])].sort();
    for (const telefone of telefones) await perfilModel.travarTelefone(db, telefone);
    const pessoa = await perfilModel.buscar(db, id);

    const perdeAcesso = await mudar(db, pessoa);
    // Depois das travas: o link gerado durante a espera também precisa vencer.
    const agora = now();
    if (perdeAcesso) {
      for (const telefone of telefones) await conviteModel.expirarAbertos(db, { telefone, agora });
      // O admin que muda o próprio telefone continua dentro só neste aparelho: se errou um número, ainda consegue corrigir.
      const menosId = pessoa.id === usuarioId ? sessaoId : null;
      await sessaoModel.revogar(db, { perfilId: pessoa.id, menosId, agora });
    }
    return (await comSituacao(db, [await perfilModel.buscar(db, id)], agora))[0];
  }, { semConferir: true });
}

function conferirPapel(pessoa, papel, usuarioId) {
  if (papel === undefined) return pessoa.papel;
  if (!PAPEIS_DA_EQUIPE.includes(pessoa.papel) || !PAPEIS_DA_EQUIPE.includes(papel)) {
    throw new ValidationError('CAMPO_INVALIDO', 'Os dados enviados estão com erro.', { field: 'papel' });
  }
  if (pessoa.id === usuarioId && papel !== pessoa.papel) throw proprioAcesso('mudar o próprio papel');
  return papel;
}

// `sessaoId` é a de quem pede, para ele continuar dentro ao mudar o próprio telefone.
async function alterar(contexto, usuarioId, id, { nome: digitado, telefone: comMascara, papel: pedido, versao }, sessaoId) {
  const nome = limparTexto(digitado, { field: 'nome', maximo: MAXIMO_DO_NOME, comLetra: true });
  const telefone = normalizarTelefone(comMascara);
  return mexer(contexto, { usuarioId, sessaoId, id, telefoneNovo: telefone }, async (db, pessoa) => {
    if (pessoa.versao !== versao) {
      throw new ConflictError('PESSOA_MUDOU', 'Este cadastro mudou depois que você abriu. Veja como ficou antes de salvar.');
    }
    const papel = conferirPapel(pessoa, pedido, usuarioId);
    await recusarTelefoneRepetido(db, telefone, pessoa.id);
    await perfilModel.alterar(db, { id: pessoa.id, nome, telefone, papel });
    return telefone !== pessoa.telefone || papel !== pessoa.papel;
  });
}

// Não muda a versão. Repetir com o mesmo valor não é erro. Reativar não devolve link nem sessão.
async function mudarAtivo(contexto, usuarioId, id, ativo) {
  return mexer(contexto, { usuarioId, id }, async (db, pessoa) => {
    if (!ativo && pessoa.id === usuarioId) throw proprioAcesso('desativar o próprio acesso');
    await perfilModel.mudarAtivo(db, pessoa.id, ativo);
    return !ativo;
  });
}

module.exports = {
  MAXIMO_DO_NOME, alterar, buscar, listarDoCliente, listarDoFornecedor, listarEquipe, mudarAtivo, naoEncontrado, proprioAcesso, recusarTelefoneRepetido, travarComoAdmin,
};
