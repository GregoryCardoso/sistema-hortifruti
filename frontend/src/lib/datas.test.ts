import { expect, test } from 'vitest';
import { data, dataEHora, diaDaSemana, diaDaSemanaEHora, diaEHora, diaMesEAno, mesPorExtenso, somarMeses } from './datas';

test('no horário de São Paulo, com dois dígitos, também na virada do dia e do ano', () => {
  expect([diaEHora('2027-01-02T18:00:00.000Z'), data('2027-01-02T18:00:00.000Z'), dataEHora('2027-01-02T18:00:00.000Z')]).toEqual([
    '02/01, 15:00', '02/01/2027', '02/01/2027, 15:00',
  ]);
  expect(dataEHora('2027-01-01T02:59:00.000Z')).toBe('31/12/2026, 23:59');
  expect(dataEHora('2027-01-01T03:05:00.000Z')).toBe('01/01/2027, 00:05');
});

test('dia da semana, sem "-feira", do dia da entrega e do instante em São Paulo', () => {
  expect(['2026-12-27', '2026-12-28', '2027-01-02'].map(diaDaSemana)).toEqual(['domingo, 27/12', 'segunda, 28/12', 'sábado, 02/01']);
  expect(diaDaSemanaEHora('2026-12-28T02:59:00.000Z')).toBe('domingo, 27/12, 23:59');
});

test('dia com ano e mês por extenso', () => {
  expect(diaMesEAno('2026-12-28')).toBe('28/12/2026');
  expect(['2026-12', '2027-01', '2025-03'].map(mesPorExtenso)).toEqual(['Dezembro de 2026', 'Janeiro de 2027', 'Março de 2025']);
  expect([somarMeses('2026-12', 1), somarMeses('2026-01', -1), somarMeses('2026-06', -1)]).toEqual(['2027-01', '2025-12', '2026-05']);
});
