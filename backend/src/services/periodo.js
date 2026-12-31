// O período do Financeiro e o de antes dele, para comparar. O servidor calcula: a tela só diz qual quer.
const { ValidationError } = require('../errors/AppError');
const { ehDia, somarDias } = require('../lib/datas');
const { invalido } = require('./notaService');

const MAXIMO_DE_DIAS = 366;

const diasEntre = (inicio, fim) => (Date.parse(fim) - Date.parse(inicio)) / (24 * 60 * 60 * 1000) + 1;
const primeiroDia = (dia) => `${dia.slice(0, 7)}-01`;
// O dia 1 mais 31 dias cai sempre no mês seguinte.
const ultimoDia = (inicio) => somarDias(primeiroDia(somarDias(inicio, 31)), -1);
const seguidos = (inicio, dias) => ({ inicio, fim: somarDias(inicio, dias - 1) });

function doMes(inicio) {
  const fimDoAnterior = somarDias(inicio, -1);
  return { inicio, fim: ultimoDia(inicio), anterior: { inicio: primeiroDia(fimDoAnterior), fim: fimDoAnterior } };
}

const doMesmoTamanho = (inicio, dias) => ({ ...seguidos(inicio, dias), anterior: seguidos(somarDias(inicio, -dias), dias) });

// De segunda a domingo.
function daSemana(hoje) {
  const desdeSegunda = (new Date(`${hoje}T00:00:00Z`).getUTCDay() + 6) % 7;
  return doMesmoTamanho(somarDias(hoje, -desdeSegunda), 7);
}

function dasDatas({ inicio, fim }, hoje) {
  // O ano zero não existe no banco.
  for (const [field, dia] of [['inicio', inicio], ['fim', fim]]) if (dia === undefined || !ehDia(dia) || dia < '0001') throw invalido(field);
  if (fim < inicio) throw invalido('fim');
  conferirInicio(inicio, 'inicio', hoje);
  const dias = diasEntre(inicio, fim);
  if (dias > MAXIMO_DE_DIAS) throw new ValidationError('PERIODO_LONGO', 'Escolha até um ano.', { field: 'fim' });
  return doMesmoTamanho(inicio, dias);
}

function conferirInicio(inicio, field, hoje) {
  if (inicio > hoje) throw new ValidationError('DATA_INVALIDA', 'Escolha até hoje.', { field });
}

function escolher({ periodo, mes, inicio, fim }, hoje) {
  const comDatas = inicio !== undefined || fim !== undefined;
  const campoDasDatas = inicio !== undefined ? 'inicio' : 'fim';
  if (periodo !== undefined) {
    if (periodo !== 'hoje' && periodo !== 'semana') throw invalido('periodo');
    if (mes !== undefined) throw invalido('mes');
    if (comDatas) throw invalido(campoDasDatas);
    return periodo === 'hoje' ? doMesmoTamanho(hoje, 1) : daSemana(hoje);
  }
  if (comDatas) {
    if (mes !== undefined) throw invalido(campoDasDatas);
    return dasDatas({ inicio, fim }, hoje);
  }
  if (mes === undefined) return doMes(primeiroDia(hoje));
  const primeiro = `${mes}-01`;
  if (!ehDia(primeiro) || primeiro < '0001') throw invalido('mes');
  conferirInicio(primeiro, 'mes', hoje);
  return doMes(primeiro);
}

// `pedido`: { periodo: 'hoje' ou 'semana' }, { mes: 'AAAA-MM' } ou { inicio, fim }. Sem nada, o mês de hoje. `hoje` é o dia em São Paulo.
// Devolve { inicio, fim, anterior: { inicio, fim } }, com os dois dias incluídos.
function lerPeriodo(pedido, hoje) {
  const periodo = escolher(pedido, hoje);
  // Só no ano 1: o anterior cairia no ano zero.
  if (periodo.anterior.inicio < '0001') throw invalido(pedido.mes === undefined ? 'inicio' : 'mes');
  return periodo;
}

module.exports = { lerPeriodo };
