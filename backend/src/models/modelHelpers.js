// Conversões entre o banco e o JavaScript. Sem regra de negócio.
const NUMERIC = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

function toCamel(name) {
  return name.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
}

function paraInteiro(texto) {
  const valor = Number(texto);
  if (!Number.isSafeInteger(valor)) throw new RangeError(`Número inteiro inválido: ${texto}`);
  return valor;
}

// O `pg` devolve numeric como texto. '12.34' vira 1234, sem passar por número quebrado.
function paraCentavos(texto) {
  if (texto === null) return null;
  const partes = typeof texto === 'string' && NUMERIC.exec(texto);
  if (!partes) throw new TypeError(`Valor em dinheiro inválido: ${texto}`);
  const [, sinal, reais, centavos = ''] = partes;
  const total = paraInteiro(reais + centavos.padEnd(2, '0'));
  return sinal && total !== 0 ? -total : total;
}

// 1234 vira '12.34'.
function paraNumeric(centavos) {
  if (centavos === null) return null;
  if (!Number.isSafeInteger(centavos)) throw new TypeError(`Valor em centavos inválido: ${centavos}`);
  const digitos = String(Math.abs(centavos)).padStart(3, '0');
  return `${centavos < 0 ? '-' : ''}${digitos.slice(0, -2)}.${digitos.slice(-2)}`;
}

function paraQuantidade(texto) {
  const valor = Number(texto);
  if (!Number.isFinite(valor)) throw new TypeError(`Quantidade inválida: ${texto}`);
  return valor;
}

// Passa a linha para camelCase. As listas usam o nome da coluna no banco; dinheiro ganha o sufixo Centavos.
function mapRow(row, { dinheiro = [], quantidade = [], inteiro = [] } = {}) {
  if (!row) return null;
  const faltando = [...dinheiro, ...quantidade, ...inteiro].filter((coluna) => !Object.hasOwn(row, coluna));
  if (faltando.length > 0) throw new Error(`A consulta não trouxe: ${faltando.join(', ')}`);

  const out = {};
  for (const [coluna, valor] of Object.entries(row)) {
    const campo = toCamel(coluna);
    if (dinheiro.includes(coluna)) out[`${campo}Centavos`] = paraCentavos(valor);
    else if (valor === null) out[campo] = null;
    else if (quantidade.includes(coluna)) out[campo] = paraQuantidade(valor);
    else if (inteiro.includes(coluna)) out[campo] = paraInteiro(valor);
    else out[campo] = valor;
  }
  return out;
}

// Data que veio dentro de um JSON.
const paraData = (texto) => texto && new Date(texto);

module.exports = { mapRow, paraData, paraCentavos, paraNumeric };
