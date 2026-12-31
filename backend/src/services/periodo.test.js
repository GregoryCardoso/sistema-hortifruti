// O período do Financeiro e o anterior dele (critérios 2 e 3 da 4.2). Sem banco.
const { diaEmSaoPaulo } = require('../lib/datas');
const { lerPeriodo } = require('./periodo');

// Quinta-feira.
const HOJE = '2026-12-31';
const ler = (pedido, hoje = HOJE) => {
  const { inicio, fim, anterior } = lerPeriodo(pedido, hoje);
  return [inicio, fim, anterior.inicio, anterior.fim];
};
function erro(pedido, hoje = HOJE) {
  try {
    lerPeriodo(pedido, hoje);
  } catch ({ status, code, field, message }) {
    return [status, code, field, message];
  }
  return 'aceitou';
}

test('hoje e ontem, também na virada do mês, do ano e em fevereiro bissexto', () => {
  expect(ler({ periodo: 'hoje' })).toEqual(['2026-12-31', '2026-12-31', '2026-12-30', '2026-12-30']);
  expect(ler({ periodo: 'hoje' }, '2027-01-01')).toEqual(['2027-01-01', '2027-01-01', '2026-12-31', '2026-12-31']);
  expect(ler({ periodo: 'hoje' }, '2028-03-01')).toEqual(['2028-03-01', '2028-03-01', '2028-02-29', '2028-02-29']);
});

test('a semana vai de segunda a domingo, também no domingo e na virada do ano', () => {
  const semana = ['2026-12-28', '2027-01-03', '2026-12-21', '2026-12-27'];
  for (const dia of ['2026-12-28', '2026-12-31', '2027-01-01', '2027-01-03']) expect([dia, ...ler({ periodo: 'semana' }, dia)]).toEqual([dia, ...semana]);
  expect(ler({ periodo: 'semana' }, '2027-01-04')).toEqual(['2027-01-04', '2027-01-10', '2026-12-28', '2027-01-03']);
});

test('o mês inteiro e o de antes inteiro; sem nada, o de hoje', () => {
  expect(ler({})).toEqual(['2026-12-01', '2026-12-31', '2026-11-01', '2026-11-30']);
  expect(ler({}, '2027-02-10')).toEqual(['2027-02-01', '2027-02-28', '2027-01-01', '2027-01-31']);
  expect(ler({ mes: '2026-01' })).toEqual(['2026-01-01', '2026-01-31', '2025-12-01', '2025-12-31']);
  expect(ler({ mes: '2024-02' })).toEqual(['2024-02-01', '2024-02-29', '2024-01-01', '2024-01-31']);
  expect(ler({ mes: '2024-03' })).toEqual(['2024-03-01', '2024-03-31', '2024-02-01', '2024-02-29']);
  expect(ler({ mes: '2026-12' })).toEqual(ler({}));
});

test('as datas escolhidas e o mesmo número de dias logo antes, até 366', () => {
  expect(ler({ inicio: '2026-12-10', fim: '2026-12-12' })).toEqual(['2026-12-10', '2026-12-12', '2026-12-07', '2026-12-09']);
  expect(ler({ inicio: '2024-02-29', fim: '2024-03-01' })).toEqual(['2024-02-29', '2024-03-01', '2024-02-27', '2024-02-28']);
  expect(ler({ inicio: '2024-01-01', fim: '2024-12-31' })).toEqual(['2024-01-01', '2024-12-31', '2022-12-31', '2023-12-31']);
  // Começa hoje e termina depois: vale, porque há nota marcada para amanhã.
  expect(ler({ inicio: HOJE, fim: '2027-01-01' })).toEqual([HOJE, '2027-01-01', '2026-12-29', '2026-12-30']);
});

test('o dia é o de São Paulo, às 23:59 e às 00:01', () => {
  const em = (instante) => ler({ periodo: 'hoje' }, diaEmSaoPaulo(new Date(instante)))[0];
  expect([em('2027-01-01T02:59:00Z'), em('2027-01-01T03:01:00Z')]).toEqual(['2026-12-31', '2027-01-01']);
});

test.each([
  [{ periodo: '' }, 'periodo'], [{ periodo: 'ano' }, 'periodo'], [{ periodo: 'mes' }, 'periodo'],
  [{ periodo: 'hoje', mes: '2026-12' }, 'mes'], [{ periodo: 'hoje', inicio: HOJE, fim: HOJE }, 'inicio'], [{ periodo: 'semana', fim: HOJE }, 'fim'],
  [{ mes: '2026-12', inicio: HOJE, fim: HOJE }, 'inicio'], [{ mes: '2026-12', fim: HOJE }, 'fim'],
  [{ inicio: HOJE }, 'fim'], [{ fim: HOJE }, 'inicio'], [{ inicio: '', fim: '' }, 'inicio'], [{ inicio: HOJE, fim: '' }, 'fim'],
  [{ inicio: '2026-12-31', fim: '2026-12-30' }, 'fim'], [{ inicio: '2026-02-30', fim: HOJE }, 'inicio'], [{ inicio: HOJE, fim: '2027-02-29' }, 'fim'],
  [{ inicio: '0000-12-31', fim: '0001-01-01' }, 'inicio'], [{ inicio: '0001-01-01', fim: '0001-01-01' }, 'inicio'], [{ inicio: '0001-06-01', fim: '0002-05-31' }, 'inicio'],
  [{ mes: '' }, 'mes'], [{ mes: '2026' }, 'mes'], [{ mes: '2026-13' }, 'mes'], [{ mes: '2026-1' }, 'mes'], [{ mes: '0000-01' }, 'mes'], [{ mes: '0001-01' }, 'mes'],
])('%j é recusado em %s', (pedido, field) => {
  expect(erro(pedido)).toEqual([400, 'CAMPO_INVALIDO', field, 'Os dados enviados estão com erro.']);
});

test('depois de hoje e mais de um ano têm mensagem própria', () => {
  expect(erro({ inicio: '2027-01-01', fim: '2027-01-01' })).toEqual([400, 'DATA_INVALIDA', 'inicio', 'Escolha até hoje.']);
  expect(erro({ mes: '2027-01' })).toEqual([400, 'DATA_INVALIDA', 'mes', 'Escolha até hoje.']);
  for (const fim of ['2025-01-01', '9999-12-31']) expect(erro({ inicio: '2024-01-01', fim })).toEqual([400, 'PERIODO_LONGO', 'fim', 'Escolha até um ano.']);
});
