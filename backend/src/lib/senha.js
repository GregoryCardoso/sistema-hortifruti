const { randomBytes, scrypt, timingSafeEqual } = require('crypto');
const { promisify } = require('util');
const { AppError, ValidationError } = require('../errors/AppError');
const { normalizarTelefone } = require('./telefone');

const scryptAsync = promisify(scrypt);

const MINIMO = 8;
const MAXIMO = 128;
const COMUNS = new Set([
  '11223344', '12341234', '123123123', '1q2w3e4r', '1qaz2wsx', 'abc12345', 'abcd1234', 'admin123', 'brasil123',
  'iloveyou', 'minhasenha', 'mudar123', 'password', 'password1', 'password123', 'pedidos123', 'q1w2e3r4', 'qwerty123',
  'qwertyui', 'qwertyuiop', 'senha123', 'senha1234', 'senha12345', 'senhasenha',
]);

const CUSTO = { N: 32768, r: 8, p: 3 };
const BYTES_DO_SAL = 16;
const BYTES_DA_CHAVE = 32;
// O custo acima usa 32 MiB. O padrão do Node não basta.
const MEMORIA_MAXIMA = 64 * 1024 * 1024;

// O Node usa as mesmas 4 linhas de trabalho para arquivos: senha nunca ocupa todas.
const AO_MESMO_TEMPO = 2;
const MAXIMO_ESPERANDO = 20;

let calculando = 0;
const esperando = [];

async function naFila(calcular) {
  if (calculando < AO_MESMO_TEMPO) calculando += 1;
  else if (esperando.length < MAXIMO_ESPERANDO) await new Promise((resolve) => esperando.push(resolve));
  else throw new AppError(503, 'SISTEMA_OCUPADO', 'O sistema está ocupado. Tente de novo em instantes.');
  try {
    return await calcular();
  } finally {
    // Quem estava esperando herda a vaga, sem abrir espaço para um terceiro.
    const proximo = esperando.shift();
    if (proximo) proximo();
    else calculando -= 1;
  }
}

// O mesmo acento pode chegar como um ou dois caracteres, conforme o aparelho.
const normalizar = (senha) => senha.normalize('NFC');

function montar({ N, r, p }, sal, chave) {
  return ['scrypt', N, r, p, sal.toString('base64url'), chave.toString('base64url')].join('$');
}

// Para comparar quando não há senha: custa o mesmo e nunca confere.
const HASH_FALSO = montar(CUSTO, randomBytes(BYTES_DO_SAL), randomBytes(BYTES_DA_CHAVE));

function gerarHash(senha) {
  return naFila(async () => {
    const sal = randomBytes(BYTES_DO_SAL);
    const chave = await scryptAsync(normalizar(senha), sal, BYTES_DA_CHAVE, { ...CUSTO, maxmem: MEMORIA_MAXIMA });
    return montar(CUSTO, sal, chave);
  });
}

// Usa os números guardados, para o custo poder mudar depois sem perder as senhas antigas.
// Sem `guardado`, calcula do mesmo jeito e devolve false.
function conferirSenha(senha, guardado) {
  return naFila(async () => {
    const [, N, r, p, sal, chave] = (guardado || HASH_FALSO).split('$');
    const esperada = Buffer.from(chave, 'base64url');
    const custo = { N: Number(N), r: Number(r), p: Number(p), maxmem: MEMORIA_MAXIMA };
    const calculada = await scryptAsync(normalizar(senha), Buffer.from(sal, 'base64url'), esperada.length, custo);
    return timingSafeEqual(calculada, esperada) && Boolean(guardado);
  });
}

function ehSequencia(caracteres) {
  const passos = caracteres.slice(1).map((c, i) => c.codePointAt(0) - caracteres[i].codePointAt(0));
  // -9 e 9 são a volta do 9 para o 0, como em 1234567890.
  const soDigitos = caracteres.every((c) => /\d/.test(c));
  const todos = (passo, volta) => passos.every((atual) => atual === passo || (soDigitos && atual === volta));
  return todos(1, -9) || todos(-1, 9);
}

function ehTelefone(senha, telefone) {
  try {
    return normalizarTelefone(senha) === telefone;
  } catch {
    return false;
  }
}

function validarSenha(texto, telefone) {
  const senha = normalizar(texto);
  const caracteres = [...senha];
  const recusar = (code, message) => {
    throw new ValidationError(code, message, { field: 'senha' });
  };
  if (caracteres.length < MINIMO) recusar('SENHA_CURTA', `Use pelo menos ${MINIMO} caracteres.`);
  if (caracteres.length > MAXIMO) recusar('SENHA_LONGA', `Use no máximo ${MAXIMO} caracteres.`);
  const facil =
    new Set(caracteres).size === 1 ||
    ehSequencia(caracteres) ||
    COMUNS.has(senha.toLowerCase()) ||
    ehTelefone(senha, telefone);
  if (facil) recusar('SENHA_FACIL', 'Esta senha é fácil de adivinhar. Escolha outra.');
}

module.exports = { conferirSenha, gerarHash, validarSenha };
