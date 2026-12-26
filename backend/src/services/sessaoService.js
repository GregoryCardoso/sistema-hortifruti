const { AppError } = require('../errors/AppError');
const { escrever } = require('../config/transacao');
const { conferirSenha } = require('../lib/senha');
const { normalizarTelefone } = require('../lib/telefone');
const { blocoDoIp } = require('../lib/tentativas');
const { gerarToken, hashDoToken } = require('../lib/token');
const perfilModel = require('../models/perfilModel');
const sessaoModel = require('../models/sessaoModel');

const MINUTO_MS = 60 * 1000;
const DIA_MS = 24 * 60 * MINUTO_MS;
// Sem uso. Cada dia de uso recomeça a contagem. O cookie, em lib/cookies.js, dura o mesmo.
const DURACAO_MS = 30 * DIA_MS;
const RENOVAR_ABAIXO_DE_MS = 29 * DIA_MS;

const daquiA = (agora, ms) => new Date(agora.getTime() + ms);
const hashOuNulo = (token) => (token ? hashDoToken(token) : null);
const loginInvalido = () => new AppError(401, 'LOGIN_INVALIDO', 'Telefone ou senha errados.');

// O que a tela recebe.
const paraTela = ({ id, nome, papel }) => ({ id, nome, papel });

// Dentro da transação de quem chama. Devolve o token, que só existe no cookie.
async function abrirSessao(db, { perfilId, agora }) {
  const token = gerarToken();
  await sessaoModel.criar(db, { perfilId, tokenHash: hashDoToken(token), agora, expiraEm: daquiA(agora, DURACAO_MS) });
  return token;
}

// Só lê. Sem token, nem consulta o banco.
async function buscarSessao({ pool, now }, token) {
  if (!token) return null;
  const linha = await sessaoModel.buscarValida(pool, { tokenHash: hashDoToken(token), agora: now() });
  if (!linha) return null;
  const { sessaoId, expiraEm, ...usuario } = linha;
  return { sessaoId, expiraEm, usuario };
}

// Só esta consulta renova, no máximo uma vez por dia. `renovou` pede para reenviar os cookies.
async function consultar({ pool, now }, token) {
  const sessao = await buscarSessao({ pool, now }, token);
  if (!sessao) return { usuario: null, renovou: false };
  const agora = now();
  const seVenceAntesDe = daquiA(agora, RENOVAR_ABAIXO_DE_MS);
  const renovou =
    sessao.expiraEm < seVenceAntesDe &&
    (await sessaoModel.renovar(pool, { sessaoId: sessao.sessaoId, expiraEm: daquiA(agora, DURACAO_MS), seVenceAntesDe }));
  return { usuario: paraTela(sessao.usuario), renovou };
}

// Quem já entrou na conta por este aparelho só responde pelas próprias falhas: ninguém bloqueia outra pessoa.
function regrasDoLimite({ telefone, ip, aparelhoHash }) {
  if (aparelhoHash) return [{ chave: `aparelho:${telefone}:${aparelhoHash}`, limite: 10, janelaMs: 15 * MINUTO_MS }];
  const bloco = blocoDoIp(ip);
  return [
    { chave: `telefone-ip:${telefone}:${bloco}`, limite: 10, janelaMs: 15 * MINUTO_MS },
    // Alto porque as operadoras dividem um IP entre muitos celulares.
    { chave: `ip:${bloco}`, limite: 100, janelaMs: 15 * MINUTO_MS },
    { chave: `telefone:${telefone}`, limite: 100, janelaMs: 60 * MINUTO_MS },
  ];
}

function reservarTentativa(tentativas, regras, agora) {
  const { esperaMs, devolver } = tentativas.reservar(regras, agora.getTime());
  if (devolver) return devolver;
  const minutos = Math.ceil(esperaMs / MINUTO_MS);
  throw new AppError(
    429,
    'MUITAS_TENTATIVAS',
    `Muitas tentativas. Espere ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'} e tente de novo.`,
    { retryAfter: Math.ceil(esperaMs / 1000) }
  );
}

async function entrar({ pool, now, tentativas }, { telefone: digitado, senha, ip, tokenAtual, tokenAparelho }) {
  const telefone = normalizarTelefone(digitado);
  const acesso = await perfilModel.buscarAcessoPorTelefone(pool, telefone);
  const aparelhoHash = hashOuNulo(tokenAparelho);
  const conhecido = aparelhoHash && (await sessaoModel.foiDoTelefone(pool, { tokenHash: aparelhoHash, telefone }));

  // Antes do cálculo da senha, para tentativas simultâneas também contarem.
  const devolver = reservarTentativa(
    tentativas,
    regrasDoLimite({ telefone, ip, aparelhoHash: conhecido ? aparelhoHash : null }),
    now()
  );
  let falhou = false;
  try {
    // Sem perfil, sem senha ou sem acesso, calcula do mesmo jeito: a resposta e o tempo não revelam nada.
    const senhaHash = acesso?.podeEntrar ? acesso.senhaHash : null;
    const confere = await conferirSenha(senha, senhaHash);
    const token = confere && (await escrever(pool, (db) => trocarSessao(db, { telefone, senhaHash, tokenAtual, now })));
    if (!token) {
      falhou = true;
      throw loginInvalido();
    }
    return { usuario: paraTela(acesso), token };
  } finally {
    if (!falhou) devolver();
  }
}

// Confere de novo com o telefone travado: a senha pode ter mudado enquanto era calculada.
async function trocarSessao(db, { telefone, senhaHash, tokenAtual, now }) {
  await perfilModel.travarTelefone(db, telefone);
  const acesso = await perfilModel.buscarAcessoPorTelefone(db, telefone);
  if (!acesso?.podeEntrar || acesso.senhaHash !== senhaHash) return null;
  const agora = now();
  if (tokenAtual) await sessaoModel.revogar(db, { tokenHash: hashDoToken(tokenAtual), agora });
  return abrirSessao(db, { perfilId: acesso.id, agora });
}

async function sair({ pool, now }, token) {
  if (!token) return;
  await escrever(pool, (db) => sessaoModel.revogar(db, { tokenHash: hashDoToken(token), agora: now() }));
}

module.exports = { abrirSessao, buscarSessao, consultar, entrar, paraTela, sair };
