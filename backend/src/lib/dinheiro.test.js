const { reais, subtotal } = require('./dinheiro');

test('reais em português', () => {
  expect([reais(25500), reais(5), reais(123456789)]).toEqual(['R$ 255,00', 'R$ 0,05', 'R$ 1.234.567,89']);
});

test('o subtotal arredonda meio centavo para cima, sem erro de número quebrado', () => {
  expect([subtotal(0.335, 150), subtotal(1.005, 100), subtotal(3, 7500), subtotal(0.001, 499), subtotal(0.001, 500), subtotal(2, 0)]).toEqual([50, 101, 22500, 0, 1, 0]);
});
