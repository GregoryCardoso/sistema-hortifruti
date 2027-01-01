const { AppError, ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever } = require('../config/transacao');
const { PAPEIS } = require('../lib/papeis');
const { gerarHash, validarSenha } = require('../lib/senha');
const { normalizarTelefone } = require('../lib/telefone');
const { limparTexto } = require('../lib/texto');
const { gerarToken, hashDoToken } = require('../lib/token');
const { ehUuid } = require('../lib/uuid');
const clienteModel = require('../models/clienteModel');
const conviteModel = require('../models/conviteModel');
const credencialModel = require('../models/credencialModel');
const fornecedorModel = require('../models/fornecedorModel');
const perfilModel = require('../models/perfilModel');
const sessaoModel = require('../models/sessaoModel');
const { naoEncontrado: fornecedorNaoEncontrado } = require('./fornecedorService');
const { MAXIMO_DO_NOME, naoEncontrado, proprioAcesso, recusarTelefoneRepetido, travarComoAdmin } = require('./perfilService');
const { abrirSessao, paraTela } = require('./sessaoService');

const VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;

const conviteUsado = () => new AppError(410, 'CONVITE_USADO', 'Este link já foi usado. Entre com seu telefone e senha.');
const conviteInvalido = () => new AppError(410, 'CONVITE_INVALIDO', 'Este link não vale mais. Peça um novo para quem enviou.');
const campoInvalido = (field) => new ValidationError('CAMPO_INVALIDO', 'Os dados enviados estão com erro.', { field });
const campoObrigatorio = (field) => new ValidationError('CAMPO_OBRIGATORIO', 'Preencha este campo.', { field });

// Com o telefone já travado. Expira os links abertos do mesmo telefone: só o último vale.
async function criarConvite(db, { nome, telefone, papel, clienteId, fornecedorId, criadoPor, agora }) {
  const token = gerarToken();
  const expiraEm = new Date(agora.getTime() + VALIDADE_MS);
  await conviteModel.expirarAbertos(db, { telefone, agora });
  await conviteModel.criar(db, { tokenHash: hashDoToken(token), nome, telefone, papel, clienteId, fornecedorId, criadoPor, expiraEm });
  // Depois do #, o navegador não manda o token para o servidor: ele não aparece em log nem em Referer.
  return { nome, telefone, papel, expiraEm, caminho: `/convite/#${token}` };
}

// Só o papel daquele cadastro tem o vínculo, e sempre.
function conferirVinculo(precisa, id, field) {
  if (precisa && !id) throw campoObrigatorio(field);
  if (id !== null && (!precisa || !ehUuid(id))) throw campoInvalido(field);
}

// Cadastra a pessoa, ainda sem senha, e gera o link dela: os dois ou nenhum. Sem senha, ela não entra.
async function gerarConvite({ pool, now }, { nome: digitado, telefone: comMascara, papel, clienteId = null, fornecedorId = null }, criadoPor) {
  const nome = limparTexto(digitado, { field: 'nome', maximo: MAXIMO_DO_NOME, comLetra: true });
  const telefone = normalizarTelefone(comMascara);
  if (!PAPEIS.includes(papel)) throw campoInvalido('papel');
  conferirVinculo(papel === 'cliente', clienteId, 'clienteId');
  conferirVinculo(papel === 'fornecedor', fornecedorId, 'fornecedorId');

  return escrever(pool, async (db) => {
    await travarComoAdmin(db, criadoPor);
    await perfilModel.travarTelefone(db, telefone);
    if (clienteId) {
      const cliente = await clienteModel.buscar(db, clienteId);
      if (!cliente) throw new NotFoundError('CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
      if (!cliente.ativo) {
        throw new ConflictError('CLIENTE_INATIVO', 'Este cliente está desativado. Reative o cadastro para enviar o link.');
      }
    }
    if (fornecedorId) {
      const fornecedor = await fornecedorModel.buscar(db, fornecedorId);
      if (!fornecedor) throw fornecedorNaoEncontrado();
      if (!fornecedor.ativo) {
        throw new ConflictError('FORNECEDOR_INATIVO', 'Este fornecedor está desativado. Reative o cadastro para enviar o link.');
      }
    }
    await recusarTelefoneRepetido(db, telefone);
    await perfilModel.criar(db, { nome, telefone, papel, clienteId, fornecedorId });
    return criarConvite(db, { nome, telefone, papel, clienteId, fornecedorId, criadoPor, agora: now() });
  }, { semConferir: true });
}

// Novo link para quem já tem perfil, com ou sem senha. Encerra as sessões da pessoa.
// Dentro da transação de quem chama (a rota e os comandos do terminal), já com `travarAdmins`: sem ela, o telefone
// poderia mudar durante a espera.
async function criarLinkDoPerfil(db, { perfilId, criadoPor, now }) {
  const encontrado = await perfilModel.buscarAcessoPorId(db, perfilId);
  if (!encontrado) throw naoEncontrado();
  await perfilModel.travarTelefone(db, encontrado.telefone);
  // Lê de novo: o cadastro dela pode ter sido desativado enquanto esperava a trava.
  const { nome, telefone, papel, clienteId, fornecedorId, podeEntrar } = await perfilModel.buscarAcessoPorId(db, perfilId);
  if (!podeEntrar) throw new ConflictError('PERFIL_INATIVO', 'Esta pessoa está desativada.');
  const agora = now();
  await sessaoModel.revogar(db, { perfilId, agora });
  return criarConvite(db, { nome, telefone, papel, clienteId, fornecedorId, criadoPor, agora });
}

async function gerarNovoLink({ pool, now }, perfilId, criadoPor) {
  if (!ehUuid(perfilId)) throw naoEncontrado();
  // O id do endereço pode vir em maiúscula.
  if (perfilId.toLowerCase() === criadoPor) throw proprioAcesso('gerar um link para você mesmo');
  return escrever(pool, async (db) => {
    await travarComoAdmin(db, criadoPor);
    return criarLinkDoPerfil(db, { perfilId, criadoPor, now });
  }, { semConferir: true });
}

// Comando do terminal: cria o primeiro admin ou gera novo link para um admin que já existe.
async function gerarLinkDoAdmin({ pool, now }, { telefone: digitado, nome }) {
  const telefone = normalizarTelefone(digitado);
  return escrever(pool, async (db) => {
    await perfilModel.travarAdmins(db);
    await perfilModel.travarTelefone(db, telefone);
    let perfil = await perfilModel.buscarAcessoPorTelefone(db, telefone);
    if (perfil && perfil.papel !== 'admin') throw new ConflictError('NAO_E_ADMIN', 'Este telefone é de uma pessoa que não é administradora.');
    if (perfil && !perfil.podeEntrar) throw new ConflictError('PERFIL_INATIVO', 'Esta pessoa está desativada.');
    if (!perfil) {
      if (await perfilModel.existeAdmin(db)) {
        throw new ConflictError('JA_HA_ADMIN', 'Já existe um administrador. Use o telefone dele para gerar um novo link.');
      }
      if (!nome?.trim()) throw new ValidationError('CAMPO_OBRIGATORIO', 'Informe também o nome, entre aspas.', { field: 'nome' });
      perfil = await perfilModel.criar(db, { nome: limparTexto(nome, { field: 'nome' }), telefone, papel: 'admin', clienteId: null });
    }
    return criarLinkDoPerfil(db, { perfilId: perfil.id, criadoPor: perfil.id, now });
  });
}

// O convite só serve para quem já está cadastrado, no mesmo papel, e ativo. Usar o link nunca cria perfil.
function serveParaPerfil(convite, acesso) {
  return (
    Boolean(acesso?.podeEntrar) &&
    acesso.papel === convite.papel &&
    acesso.clienteId === convite.clienteId &&
    acesso.fornecedorId === convite.fornecedorId
  );
}

async function buscarAberto(db, tokenHash, agora) {
  const convite = await conviteModel.buscarPorToken(db, tokenHash);
  if (convite?.usadoEm) throw conviteUsado();
  // Com o cliente ou o fornecedor desativado o convite não é gasto: volta a valer se o cadastro for reativado no prazo.
  if (!convite || convite.expiraEm <= agora || !convite.cadastroAtivo) throw conviteInvalido();
  const acesso = await perfilModel.buscarAcessoPorTelefone(db, convite.telefone);
  if (!serveParaPerfil(convite, acesso)) throw conviteInvalido();
  return { convite, acesso };
}

// Não gasta o convite.
async function abrirConvite({ pool, now }, token) {
  const { convite, acesso } = await buscarAberto(pool, hashDoToken(token), now());
  return { nome: acesso.nome, telefone: convite.telefone, trocaDeSenha: Boolean(acesso.senhaHash) };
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
    await credencialModel.gravar(db, { perfilId: acesso.id, senhaHash, agora });
    await sessaoModel.revogar(db, { perfilId: acesso.id, tokenHash: tokenAtual ? hashDoToken(tokenAtual) : null, agora });
    return { usuario: paraTela(acesso), token: await abrirSessao(db, { perfilId: acesso.id, agora }) };
  });
}

module.exports = { abrirConvite, criarLinkDoPerfil, gerarConvite, gerarLinkDoAdmin, gerarNovoLink, usarConvite };
