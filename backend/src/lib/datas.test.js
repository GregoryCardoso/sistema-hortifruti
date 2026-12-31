const { diaEMes, diaEmSaoPaulo, ehDia, horaEmSaoPaulo, instanteEmSaoPaulo, somarDias } = require('./datas');

test('o dia e o instante são os de São Paulo, também na virada', () => {
  expect(diaEmSaoPaulo(new Date('2027-01-01T02:59:59Z'))).toBe('2026-12-31');
  expect(diaEmSaoPaulo(new Date('2027-01-01T03:00:00Z'))).toBe('2027-01-01');
  expect(instanteEmSaoPaulo('2026-12-31', '18:00:00').toISOString()).toBe('2026-12-31T21:00:00.000Z');
  expect(instanteEmSaoPaulo('2026-12-31', '24:00:00').toISOString()).toBe('2027-01-01T03:00:00.000Z');
  // Quando havia horário de verão, a diferença era de duas horas.
  expect(instanteEmSaoPaulo('2018-12-31', '18:00:00').toISOString()).toBe('2018-12-31T20:00:00.000Z');
});

test('soma dias, reconhece data que existe e mostra dia e mês', () => {
  expect([somarDias('2026-12-28', 14), somarDias('2028-02-28', 1), somarDias('2027-01-01', -1)]).toEqual(['2027-01-11', '2028-02-29', '2026-12-31']);
  expect(['2026-12-28', '2028-02-29'].every(ehDia)).toBe(true);
  expect(['2026-02-30', '2027-02-29', '2026-13-01', '28/12/2026', '2026-1-1', 'amanhã', '2026-12-28T00:00:00Z', ''].some(ehDia)).toBe(false);
  expect(diaEMes('2027-01-02')).toBe('02/01');
});

test('a hora é a de São Paulo, em 24 horas', () => {
  expect(['2026-12-30T17:05:59Z', '2026-12-30T03:00:00Z', '2026-12-30T02:59:59Z'].map((instante) => horaEmSaoPaulo(new Date(instante)))).toEqual(['14:05', '00:00', '23:59']);
});
