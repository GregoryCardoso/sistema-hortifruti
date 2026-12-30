import { expect, test } from 'vitest';
import { documentoPareceErrado } from './documento';

test.each([
  '529.982.247-25', '52998224725', ' 529 982 247 25 ', '11.222.333/0001-81', '11222333000181', '12.ABC.345/01DE-35', '12.abc.345/01de-35', '12ABC34501DE35', '12abc34501de35',
  // O CPF com resto que dá zero.
  '123.456.789-09',
])('"%s" está certo', (texto) => {
  expect(documentoPareceErrado(texto)).toBe(false);
});

test.each(['', '   '])('vazio não avisa: "%s"', (texto) => {
  expect(documentoPareceErrado(texto)).toBe(false);
});

test.each([
  '529.982.247-24', '529.982.247-35', '11.222.333/0001-82', '11.222.333/0001-91', '12.ABC.345/01DE-36', '12.abc.345/01de-36', '111.111.111-11', '00000000000000', '123', '5299822472',
  '529982247250', '5299822472A', '12ABC34501DEA5', '12ÁBC34501DE35', '---', 'do tio',
])('"%s" parece errado', (texto) => {
  expect(documentoPareceErrado(texto)).toBe(true);
});
