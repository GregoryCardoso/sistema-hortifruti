const path = require('path');
const dotenv = require('dotenv');

const TEST_DATABASE = 'pedidos_teste';
const TEMP_TEST_DATABASE = /^pedidos_teste_tmp_\w+$/;

function isTestDatabase(name) {
  return name === TEST_DATABASE || TEMP_TEST_DATABASE.test(name);
}

// O .env fica na raiz do projeto. Variável já definida no ambiente tem prioridade.
dotenv.config({ path: path.join(__dirname, '..', '..', '..', '.env'), quiet: true });

function isBlank(value) {
  return value === undefined || String(value).trim() === '';
}

// As mensagens citam só o nome da variável, nunca o valor.
function required(source, name) {
  if (isBlank(source[name])) {
    throw new Error(`Falta a variável ${name}. Preencha no arquivo .env, na pasta do projeto (modelo em .env.example).`);
  }
  return String(source[name]);
}

function parsePort(source, name, fallback) {
  if (isBlank(source[name])) return fallback;
  const text = String(source[name]).trim();
  if (!/^\d+$/.test(text) || Number(text) < 1 || Number(text) > 65535) {
    throw new Error(`A variável ${name} é inválida: use um número inteiro de 1 a 65535.`);
  }
  return Number(text);
}

function parseHost(source) {
  if (isBlank(source.HOST)) return '127.0.0.1';
  const text = String(source.HOST).trim();
  if (!/^[\w.:-]+$/.test(text)) {
    throw new Error('A variável HOST é inválida: use um endereço, como 127.0.0.1 ou 0.0.0.0.');
  }
  return text;
}

function loadEnv(source = process.env) {
  const database = required(source, 'PGDATABASE').trim();
  // Trava: teste nunca encosta no banco de desenvolvimento.
  if (source.NODE_ENV === 'test' && !isTestDatabase(database)) {
    throw new Error(`Nos testes, a variável PGDATABASE precisa ser ${TEST_DATABASE}.`);
  }

  return Object.freeze({
    host: parseHost(source),
    port: parsePort(source, 'PORT', 3001),
    db: Object.freeze({
      host: required(source, 'PGHOST').trim(),
      port: parsePort(source, 'PGPORT', 5432),
      user: required(source, 'PGUSER').trim(),
      password: required(source, 'PGPASSWORD'),
      database,
    }),
  });
}

module.exports = Object.freeze({ ...loadEnv(), loadEnv, isTestDatabase });
