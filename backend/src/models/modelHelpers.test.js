const { mapRow, paraCentavos, paraNumeric } = require('./modelHelpers');

test.each([
  ['1234567.89', 123456789, '1234567.89'],
  ['0', 0, '0.00'],
  ['0.10', 10, '0.10'],
  ['0.1', 10, '0.10'],
  ['0.07', 7, '0.07'],
  ['-12.34', -1234, '-12.34'],
  ['-0.05', -5, '-0.05'],
  [null, null, null],
])('%s vira %s centavos e volta', (texto, centavos, volta) => {
  expect(paraCentavos(texto)).toBe(centavos);
  expect(paraNumeric(centavos)).toBe(volta);
});

test.each([undefined, '', '1.234', '1,50', 'NaN', '1e3', ' 1', 12.34, '99999999999999999.00'])('paraCentavos recusa %p', (valor) => {
  expect(() => paraCentavos(valor)).toThrow();
});

test.each([undefined, '1234', 12.5, NaN, Infinity, 2 ** 53])('paraNumeric recusa %p', (valor) => {
  expect(() => paraNumeric(valor)).toThrow();
});

test('mapRow converte cada tipo e mantém null', () => {
  const row = { nota_id: 'x', numero: '152', total: '790.00', valor_pago: null, qtd_pedida: '2.500', qtd_vazia: null };
  expect(mapRow(row, { dinheiro: ['total', 'valor_pago'], quantidade: ['qtd_pedida', 'qtd_vazia'], inteiro: ['numero'] })).toEqual({
    notaId: 'x',
    numero: 152,
    totalCentavos: 79000,
    valorPagoCentavos: null,
    qtdPedida: 2.5,
    qtdVazia: null,
  });
  expect(mapRow(undefined)).toBeNull();
});

test('mapRow recusa coluna que a consulta não trouxe', () => {
  expect(() => mapRow({ id: 1 }, { dinheiro: ['total'] })).toThrow('total');
});
