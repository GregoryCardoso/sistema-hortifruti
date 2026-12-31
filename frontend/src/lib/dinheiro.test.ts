import { expect, test } from 'vitest';
import { lerPreco, mostrarPreco, reais } from './dinheiro';

test('centavos em reais, com ponto e vírgula do português', () => {
  // O espaço depois de R$ não quebra a linha.
  expect([0, 5, 7500, 123456789].map((c) => reais(c).replace('\u00a0', ' '))).toEqual(['R$ 0,00', 'R$ 0,05', 'R$ 75,00', 'R$ 1.234.567,89']);
});

test('o que foi digitado vira centavos exatos, e o campo mostra de volta', () => {
  const certos = { '75': 7500, '75,5': 7550, '75,50': 7550, '75.50': 7550, '1.234,50': 123450, ' 0 ': 0, '0,07': 7, '1,15': 115, '8,29': 829, '99.999,99': 9999999, '1234': 123400 };
  for (const [texto, centavos] of Object.entries(certos)) expect([texto, lerPreco(texto)]).toEqual([texto, { centavos }]);
  expect([7550, 123450, 7, 0, 9999999].map(mostrarPreco)).toEqual(['75,50', '1.234,50', '0,07', '0,00', '99.999,99']);
  for (const centavos of [0, 1, 829, 100000, 9999999]) expect(lerPreco(mostrarPreco(centavos))).toEqual({ centavos });
});

test('o que não dá para entender, vazio e alto demais têm cada um a sua mensagem', () => {
  for (const texto of ['1.500', '1,234', '-5', '7,5,0', 'R$ 75', 'x', ',', ',50', '75,', '1.23,40', '12.3456,00', '7 5', '1e3', '1234567890']) {
    expect([texto, lerPreco(texto)]).toEqual([texto, { erro: 'Use só números e vírgula, como 75,50.' }]);
  }
  for (const texto of ['', '  ']) expect(lerPreco(texto)).toEqual({ erro: 'Digite o preço.' });
  for (const texto of ['100000', '100.000,00', '999999999']) expect(lerPreco(texto)).toEqual({ erro: 'Use um valor até R$ 99.999,99.' });
});

test('outro máximo, com as mensagens dele', () => {
  const erros = { vazio: 'Falta.', formato: 'Formato.', maximo: 'Alto.' };
  expect(['999.999,99', '1000000', '', '1.5.0'].map((texto) => lerPreco(texto, 99_999_999, erros))).toEqual([{ centavos: 99_999_999 }, { erro: 'Alto.' }, { erro: 'Falta.' }, { erro: 'Formato.' }]);
});
