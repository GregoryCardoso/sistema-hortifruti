import { expect, test } from 'vitest';
import { combina } from './busca';

test('busca por nome e categoria, sem acento nem maiúscula e em qualquer ordem', () => {
  for (const busca of ['', '  ', 'rucula', 'RÚC', 'fol', 'folhas ruc', ' rucula ']) expect([busca, combina(busca, 'Rúcula', 'Folhas')]).toEqual([busca, true]);
  for (const busca of ['xuxu', 'rucula legumes']) expect([busca, combina(busca, 'Rúcula', 'Folhas')]).toEqual([busca, false]);
  expect(combina('null', 'Rúcula', null)).toBe(false);
});
