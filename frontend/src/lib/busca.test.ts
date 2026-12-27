import { expect, test } from 'vitest';
import { combina, combinaTelefone } from './busca';

test('busca por nome e categoria, sem acento nem maiúscula e em qualquer ordem', () => {
  for (const busca of ['', '  ', 'rucula', 'RÚC', 'fol', 'folhas ruc', ' rucula ']) expect([busca, combina(busca, 'Rúcula', 'Folhas')]).toEqual([busca, true]);
  for (const busca of ['xuxu', 'rucula legumes']) expect([busca, combina(busca, 'Rúcula', 'Folhas')]).toEqual([busca, false]);
  expect(combina('null', 'Rúcula', null)).toBe(false);
});

test('telefone com e sem pontuação, inteiro ou em parte', () => {
  for (const busca of ['10900000004', '(10) 90000-0004', '(10)90000-0004', '10 90000 0004', '10.90000.0004', '+55 10 90000-0004', '+55 10 9', '+5510', '5510900000004', ' 0004 ', '90000-00']) {
    expect([busca, combinaTelefone(busca, '10900000004')]).toEqual([busca, true]);
  }
  for (const busca of ['', ' ', '-', '0005', 'joão', 'joão 0004', '55']) expect([busca, combinaTelefone(busca, '10900000004')]).toEqual([busca, false]);
  expect(combinaTelefone('55 99999', '55999990004')).toBe(true);
});
