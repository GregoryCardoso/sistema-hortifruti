// Escreve CSV para o Excel em português: UTF-8 com BOM, `;`, vírgula decimal e CRLF. Sem regra de negócio.
const { horaEmSaoPaulo } = require('./datas');

const BOM = '\uFEFF';
const FIM_DE_LINHA = '\r\n';

// 123450 vira "1234,50", sem passar por número quebrado.
function dinheiro(centavos) {
  if (!Number.isSafeInteger(centavos)) throw new TypeError(`Valor em centavos inválido: ${centavos}`);
  const digitos = String(Math.abs(centavos)).padStart(3, '0');
  return `${centavos < 0 ? '-' : ''}${digitos.slice(0, -2)},${digitos.slice(-2)}`;
}

const quantidade = (valor) => String(valor).replace('.', ',');

// O apóstrofo impede o Excel de executar como fórmula o que alguém digitou.
function texto(valor) {
  const seguro = /^[=+\-@\t\r\n]/.test(valor) ? `'${valor}` : String(valor);
  return /[;"\r\n]/.test(seguro) ? `"${seguro.replaceAll('"', '""')}"` : seguro;
}

const FORMATOS = {
  texto,
  dinheiro,
  dia: (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`,
  hora: horaEmSaoPaulo,
};

// Cada coluna: [título, campo da linha, formato]. Sem formato, é texto. Vazio fica vazio.
function escreverCsv(colunas, linhas) {
  const cabecalho = colunas.map(([titulo]) => texto(titulo));
  const celulas = linhas.map((linha) => colunas.map(([, campo, formato = 'texto']) => (linha[campo] === null || linha[campo] === undefined ? '' : FORMATOS[formato](linha[campo]))));
  return BOM + [cabecalho, ...celulas].map((linha) => linha.join(';') + FIM_DE_LINHA).join('');
}

module.exports = { dinheiro, escreverCsv, quantidade };
