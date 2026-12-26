const { AppError, ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever } = require('../config/transacao');
const { PAPEIS } = require('../lib/papeis');
const { gerarHash, validarSenha } = require('../lib/senha');
const { normalizarTelefone } = require('../lib/telefone');
const { gerarToken, hashDoToken } = require('../lib/token');
const clienteModel = require('../models/clienteModel');
const conviteModel = require('../models/conviteModel');
const credencialModel = require('../models/credencialModel');
const perfilModel = require('../models/perfilModel');
const sessaoModel = require('../models/sessaoModel');
const { abrirSessao, paraTela } = require('./sessaoService');

const VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const conviteUsado = () => new AppError(410, 'CONVITE_USADO', 'Este link já foi usado. Entre com seu telefone e senha.');
const conviteInvalido = () => new AppError(410, 'CONVITE_INVALIDO', 'Este link não vale mais. Peça um novo para quem enviou.');
const campoInvalido = (field) => new ValidationError('CAMPO_INVALIDO', 'Os dados enviados estão com erro.', { field });
const campoObrigatorio = (field) => new ValidationError('CAMPO_OBRIGATORIO', 'Preencha este campo.', { field });

function limparNome(texto) {
  const nome = texto.trim();
  if (!nome) throw campoObrigatorio('nome');
  if (/\p{Cc}/u.test(nome)) throw campoInvalido('nome');
  return nome;
}

// Com o telefone já travado. Expira os links abertos do mesmo telefone: só o último vale.
async function criarConvite(db, { nome, telefone, papel, clienteId, criadoPor, agora }) {
  const token = gerarToken();
  const expiraEm = new Date(agora.getTime() + VALIDADE_MS);
  await conviteModel.expirarAbertos(db, { telefone, agora });
  await conviteModel.criar(db, { tokenHash: hashDoToken(token), nome, telefone, papel, clienteId, criadoPor, expiraEm });
  // Depois do #, o navegador não manda o token para o servidor: ele não aparece em log nem em Referer.
  return { nome, telefone, papel, expiraEm, caminho: `/convite/#${token}` };
}

// Para quem ainda não tem acesso.
async function gerarConvite({ pool, now }, { nome: digitado, telefone: comMascara, papel, clienteId = null }, criadoPor) {
  const nome = limparNome(digitado);
  const telefone = normalizarTelefone(comMascara);
  if (!PAPEIS.includes(papel)) throw campoInvalido('papel');
  if (papel === 'cliente' && !clienteId) throw campoObrigatorio('clienteId');
  if (papel !== 'cliente' && clienteId !== null) throw campoInvalido('clienteId');
  if (clienteId !== null && !UUID.test(clienteId)) throw campoInvalido('clienteId');

  return escrever(pool, async (db) => {
    await perfilModel.travarTelefone(db, telefone);
    if (clienteId) {
      const cliente = await clienteModel.buscar(db, clienteId);
      if (!cliente) throw new NotFoundError('CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
      if (!cliente.ativo) {
        throw new ConflictError('CLIENTE_INATIVO', 'Este cliente está desativado. Reative o cadastro para enviar o link.');
      }
    }
    if (await perfilModel.buscarAcessoPorTelefone(db, telefone)) {
      throw new ConflictError('TELEFONE_JA_CADASTRADO', 'Este telefone já tem acesso. Gere um novo link de senha.');
    }
    return criarConvite(db, { nome, telefone, papel, clienteId, criadoPor, agora: now() });
  });
}

// Novo link para quem já tem perfil, com ou sem senha. Encerra as sessões da pessoa.
// Dentro da transação de quem chama: a rota e os comandos do terminal.
async function criarLinkDoPerfil(db, { perfilId, criadoPor, now }) {
  const naoEncontrado = () => new NotFoundError('PERFIL_NAO_ENCONTRADO', 'Pessoa não encontrada.');
  const encontrado = await perfilModel.buscarAcessoPorId(db, perfilId);
  if (!encontrado) throw naoEncontrado();
  await perfilModel.travarTelefone(db, encontrado.telefone);
  // Lê de novo: algo pode ter mudado enquanto esperava a trava.
  const { nome, telefone, papel, clienteId, podeEntrar } = await perfilModel.buscarAcessoPorId(db, perfilId);
  if (!podeEntrar) throw new ConflictError('PERFIL_INATIVO', 'Esta pessoa está desativada.');
  const agora = now();
  await sessaoModel.revogar(db, { perfilId, agora });
  return criarConvite(db, { nome, telefone, papel, clienteId, criadoPor, agora });
}

async function gerarNovoLink({ pool, now }, perfilId, criadoPor) {
  if (!UUID.test(perfilId)) throw new NotFoundError('PERFIL_NAO_ENCONTRADO', 'Pessoa não encontrada.');
  return escrever(pool, (db) => criarLinkDoPerfil(db, { perfilId, criadoPor, now }));
}

// Comando do terminal: cria o primeiro admin ou gera novo link para um admin que já existe.
async function gerarLinkDoAdmin({ pool, now }, { telefone: digitado, nome }) {
  const telefone = normalizarTelefone(digitado);
  return escrever(pool, async (db) => {
    await perfilModel.travarPrimeiroAdmin(db);
    await perfilModel.travarTelefone(db, telefone);
    let perfil = await perfilModel.buscarAcessoPorTelefone(db, telefone);
    if (perfil && perfil.papel !== 'admin') throw new ConflictError('NAO_E_ADMIN', 'Este telefone é de uma pessoa que não é administradora.');
    if (perfil && !perfil.podeEntrar) throw new ConflictError('PERFIL_INATIVO', 'Esta pessoa está desativada.');
    if (!perfil) {
      if (await perfilModel.existeAdmin(db)) {
        throw new ConflictError('JA_HA_ADMIN', 'Já existe um administrador. Use o telefone dele para gerar um novo link.');
      }
      if (!nome?.trim()) throw new ValidationError('CAMPO_OBRIGATORIO', 'Informe também o nome, entre aspas.', { field: 'nome' });
      perfil = await perfilModel.criar(db, { nome: limparNome(nome), telefone, papel: 'admin', clienteId: null });
    }
    return criarLinkDoPerfil(db, { perfilId: perfil.id, criadoPor: perfil.id, now });
  });
}

// Se já há perfil, o convite só serve para a mesma pessoa, no mesmo papel, e ativa.
function serveParaPerfil(convite, acesso) {
  return !acesso || (acesso.podeEntrar && acesso.papel === convite.papel && acesso.clienteId === convite.clienteId);
}

async function buscarAberto(db, tokenHash, agora) {
  const convite = await conviteModel.buscarPorToken(db, tokenHash);
  if (convite?.usadoEm) throw conviteUsado();
  // Com o cliente desativado o convite não é gasto: volta a valer se o cadastro for reativado no prazo.
  if (!convite || convite.expiraEm <= agora || !convite.clienteAtivo) throw conviteInvalido();
  const acesso = await perfilModel.buscarAcessoPorTelefone(db, convite.telefone);
  if (!serveParaPerfil(convite, acesso)) throw conviteInvalido();
  return { convite, acesso };
}

// Não gasta o convite.
async function abrirConvite({ pool, now }, token) {
  const { convite, acesso } = await buscarAberto(pool, hashDoToken(token), now());
  return { nome: acesso?.nome ?? convite.nome, telefone: convite.telefone, trocaDeSenha: Boolean(acesso?.senhaHash) };
}

async function usarConvite({ pool, now }, { token, senha, tokenAtual }) {
  const tokenHash = hashDoToken(token);
  // Antes do cálculo da senha, para link falso não custar nada.
  const { convite } = await buscarAberto(pool, tokenHash, now());
  validarSenha(senha, convite.telefone);
  const senhaHash = await gerarHash(senha);

  return escrever(pool, async (db) => {
    await perfilModel.travarTelefone(db, convite.telefone);
    // Só depois da trava: com a hora de antes, um link substituído durante a espera ainda pareceria aberto.
    const agora = now();
    // Outro uso ou um link novo pode ter chegado antes. Confere tudo de novo, com o telefone travado.
    const { acesso } = await buscarAberto(db, tokenHash, agora);
    if (!(await conviteModel.marcarUsado(db, { tokenHash, agora }))) throw conviteInvalido();
    const perfil = acesso ?? (await perfilModel.criar(db, convite));
    await credencialModel.gravar(db, { perfilId: perfil.id, senhaHash, agora });
    await sessaoModel.revogar(db, { perfilId: perfil.id, tokenHash: tokenAtual ? hashDoToken(tokenAtual) : null, agora });
    return { usuario: paraTela(perfil), token: await abrirSessao(db, { perfilId: perfil.id, agora }) };
  });
}

module.exports = { abrirConvite, criarLinkDoPerfil, gerarConvite, gerarLinkDoAdmin, gerarNovoLink, usarConvite };
