const { validarConsulta, validarCorpo } = require('./validarCorpo');

const passar = (validar, body) => {
  const next = jest.fn();
  validar({ body }, {}, next);
  expect(next).toHaveBeenCalledWith();
};
const erroDe = (validar, body) => {
  try {
    validar({ body }, {}, () => {});
  } catch ({ status, code, field }) {
    return [status, code, field];
  }
  return null;
};

test('só texto, como nas rotas antigas', () => {
  const validar = validarCorpo(['nome'], { opcionais: ['clienteId'] });
  passar(validar, { nome: 'Ana' });
  passar(validar, { nome: 'Ana', clienteId: '' });
  expect(erroDe(validar, { nome: '' })).toEqual([400, 'CAMPO_OBRIGATORIO', 'nome']);
  expect(erroDe(validar, { nome: 1 })).toEqual([400, 'CAMPO_INVALIDO', 'nome']);
  expect(erroDe(validar, { nome: 'Ana', clienteId: null })).toEqual([400, 'CAMPO_INVALIDO', 'clienteId']);
  expect(erroDe(validar, { nome: 'Ana', papel: 'x' })).toEqual([400, 'CAMPO_DESCONHECIDO', undefined]);
  for (const corpo of [undefined, null, [], 'x']) expect(erroDe(validar, corpo)).toEqual([400, 'CAMPO_INVALIDO', undefined]);
  passar(validarCorpo([]), undefined);
  expect(erroDe(validarCorpo([]), { a: 1 })).toEqual([400, 'CAMPO_DESCONHECIDO', undefined]);
});

test('booleano, inteiro e lista; erro de dentro da lista usa o nome dela', () => {
  const validar = validarCorpo(['ativo', 'versao', 'itens'], {
    tipos: { ativo: 'booleano', versao: 'inteiro', itens: { campos: ['id'], opcionais: ['ok'], tipos: { ok: 'booleano' } } },
  });
  const certo = { ativo: false, versao: 0, itens: [{ id: 'a' }, { id: 'b', ok: true }] };
  passar(validar, certo);
  passar(validar, { ...certo, itens: [] });
  for (const ativo of ['true', 1, null]) expect(erroDe(validar, { ...certo, ativo })).toEqual([400, 'CAMPO_INVALIDO', 'ativo']);
  for (const versao of ['1', 1.5, null, 2 ** 60]) expect(erroDe(validar, { ...certo, versao })).toEqual([400, 'CAMPO_INVALIDO', 'versao']);
  for (const itens of [{}, 'x', null, [null], [[]], ['x'], [{ id: 1 }], [{ id: 'a', ok: 'x' }]]) {
    expect(erroDe(validar, { ...certo, itens })).toEqual([400, 'CAMPO_INVALIDO', 'itens']);
  }
  expect(erroDe(validar, { ...certo, itens: [{}] })).toEqual([400, 'CAMPO_OBRIGATORIO', 'itens']);
  expect(erroDe(validar, { ...certo, itens: [{ id: 'a', x: 1 }] })).toEqual([400, 'CAMPO_DESCONHECIDO', 'itens']);
});

test('quantidade: número maior que zero, com até 3 casas e dentro do máximo', () => {
  const validar = validarCorpo(['q'], { tipos: { q: 'quantidade' } });
  for (const q of [1, 0.125, 2.5, 0.001, 1.005, 99999.999]) passar(validar, { q });
  for (const q of [0, -1, 1.2345, 0.0001, 100000, '2', null, true, [1], JSON.parse('1e999'), NaN]) expect([q, erroDe(validar, { q })]).toEqual([q, [400, 'CAMPO_INVALIDO', 'q']]);
});

test('quantidade com zero, para remover', () => {
  const validar = validarCorpo(['q'], { tipos: { q: 'quantidadeOuZero' } });
  for (const q of [0, 0.125, 3]) passar(validar, { q });
  for (const q of [-1, 0.0001, '0', null, NaN, 1e9]) expect(erroDe(validar, { q })).toEqual([400, 'CAMPO_INVALIDO', 'q']);
  expect(erroDe(validarCorpo(['q'], { tipos: { q: 'quantidade' } }), { q: 0 })).toEqual([400, 'CAMPO_INVALIDO', 'q']);
});

test('filtros do endereço: opcionais, em texto e sem repetir', () => {
  const erro = (query) => {
    try {
      validarConsulta(['data'])({ query }, {}, () => {});
    } catch ({ code, field }) {
      return [code, field];
    }
    return null;
  };
  expect(erro({})).toBe(null);
  expect(erro({ data: '2026-12-28' })).toBe(null);
  expect(erro({ data: ['a', 'b'] })).toEqual(['CAMPO_INVALIDO', 'data']);
  expect(erro({ data: { a: 'b' } })).toEqual(['CAMPO_INVALIDO', 'data']);
  expect(erro({ x: '1' })).toEqual(['CAMPO_DESCONHECIDO', undefined]);
});
