import { expect, test } from 'vitest';
import { lerQuantidade, mostrarQuantidade, somarQuantidade, subtotal } from './quantidade';

test('em Kg, vírgula ou ponto e até 3 casas; nas outras, só número inteiro', () => {
  const casos: [string, number | null, number | null][] = [
    ['2', 2, 2], ['2,0', 2, 2], [' 2.5 ', 2.5, null], ['2,5', 2.5, null], ['1.500', 1.5, null], ['0,125', 0.125, null], [',5', 0.5, null], ['2,', 2, 2],
    ['99999,999', 99999.999, null], ['0', null, null], ['0,000', null, null], ['', null, null], ['-1', null, null], ['1,2345', null, null], ['100000', null, null],
    ['1.500,5', null, null], ['1e3', null, null], ['dois', null, null], [',', null, null],
  ];
  for (const [texto, emKg, emCaixa] of casos) expect([texto, lerQuantidade(texto, true), lerQuantidade(texto, false)]).toEqual([texto, emKg, emCaixa]);
});

test('soma de 1 em 1 sem sobra de conta, tira ao chegar a zero e não passa do máximo', () => {
  expect([somarQuantidade(0, 1), somarQuantidade(2.5, 1), somarQuantidade(2.5, -1), somarQuantidade(1.005, 1)]).toEqual([1, 3.5, 1.5, 2.005]);
  expect([somarQuantidade(1, -1), somarQuantidade(0.5, -1), somarQuantidade(0, -1)]).toEqual([null, null, null]);
  expect(somarQuantidade(99999.5, 1)).toBe(99999.5);
  expect([mostrarQuantidade(2.5), mostrarQuantidade(1500), mostrarQuantidade(0.001)]).toEqual(['2,5', '1500', '0,001']);
});

test('subtotal igual ao do banco', () => {
  expect([subtotal(0.125, 300), subtotal(1.005, 100), subtotal(2.5, 99), subtotal(3, 7500), subtotal(2, 0)]).toEqual([38, 101, 248, 22500, 0]);
});
