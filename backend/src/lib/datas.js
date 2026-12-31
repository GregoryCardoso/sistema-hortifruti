const FUSO = 'America/Sao_Paulo';
// O formato sueco é AAAA-MM-DD HH:MM:SS.
const DIA = new Intl.DateTimeFormat('sv-SE', { timeZone: FUSO });
const DIA_E_HORA = new Intl.DateTimeFormat('sv-SE', { timeZone: FUSO, dateStyle: 'short', timeStyle: 'medium' });

// O dia em São Paulo, seja qual for o fuso do servidor.
const diaEmSaoPaulo = (instante) => DIA.format(instante);
// "14:05".
const horaEmSaoPaulo = (instante) => DIA_E_HORA.format(instante).slice(11, 16);

function somarDias(dia, dias) {
  const data = new Date(`${dia}T00:00:00Z`);
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

// O instante em que o relógio de São Paulo marca `hora` naquele dia. A diferença do fuso é a do meio do próprio dia.
function instanteEmSaoPaulo(dia, hora) {
  const meio = Date.parse(`${dia}T12:00:00Z`);
  const diferenca = meio - Date.parse(`${DIA_E_HORA.format(meio).replace(' ', 'T')}Z`);
  return new Date(Date.parse(`${dia}T${hora}Z`) + diferenca);
}

// 30/02 não existe.
function ehDia(texto) {
  return /^\d{4}-\d{2}-\d{2}$/.test(texto) && !Number.isNaN(Date.parse(`${texto}T00:00:00Z`)) && somarDias(texto, 0) === texto;
}

// "2026-12-28" vira "28/12".
const diaEMes = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

module.exports = { diaEMes, diaEmSaoPaulo, ehDia, horaEmSaoPaulo, instanteEmSaoPaulo, somarDias };
