import { expect, test } from 'vitest';
import { reais } from './dinheiro';

test('centavos em reais, com ponto e vírgula do português', () => {
  // O espaço depois de R$ não quebra a linha.
  expect([0, 5, 7500, 123456789].map((c) => reais(c).replace('\u00a0', ' '))).toEqual(['R$ 0,00', 'R$ 0,05', 'R$ 75,00', 'R$ 1.234.567,89']);
});
