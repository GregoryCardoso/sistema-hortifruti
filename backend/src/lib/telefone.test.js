const { normalizarTelefone } = require('./telefone');

test.each([
  ['(11) 98765-4321', '11987654321'],
  ['+55 11 98765-4321', '11987654321'],
  ['011987654321', '11987654321'],
  ['1187654321', '11987654321'],
  ['5511987654321', '11987654321'],
  ['551133221100', '1133221100'],
  ['5533221100', '5533221100'],
  ['55987654321', '55987654321'],
  ['1133221100', '1133221100'],
  ['01133221100', '1133221100'],
  ['10900000001', '10900000001'],
])('%s vira %s', (digitado, esperado) => {
  expect(normalizarTelefone(digitado)).toBe(esperado);
});

test.each(['987654321', '11 98765-432a', '11887654321', '0987654321', '1112345678', '', '   ', '119876543210', '١١٩٨٧٦٥٤٣٢١'])(
  '"%s" é recusado',
  (digitado) => {
    expect(() => normalizarTelefone(digitado)).toThrow(
      expect.objectContaining({ status: 400, code: 'TELEFONE_INVALIDO', field: 'telefone' })
    );
  }
);
