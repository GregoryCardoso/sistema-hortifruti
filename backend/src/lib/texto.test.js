const { limparTexto } = require('./texto');

const limpar = (texto, opcoes) => limparTexto(texto, { field: 'nome', maximo: 10, comLetra: true, ...opcoes });

test.each([
  ['  Alho   roxo ', 'Alho roxo'],
  ['Ru\u0301cula', 'Rúcula'],
  ['Ovo\u00a0 tipo', 'Ovo tipo'],
  ['1234567890', '1234567890'],
  // Invisíveis: hífen opcional, espaço sem largura, marcas de direção, junções e BOM.
  ...['\u00ad', '\u200b', '\u200c', '\u200d', '\u200e', '\u200f', '\u202e', '\u2060', '\u2066', '\ufe0f', '\ufeff', '\u3164'].flatMap((c) => [
    [`K${c}g`, 'Kg'],
    [`${c}Kg${c}`, 'Kg'],
  ]),
  ['u\u200b\u0301va', 'úva'],
  ['1234567890\u200b', '1234567890'],
  // No emoji composto, a junção faz parte do desenho.
  ['👨\u200d🌾 Zé', '👨\u200d🌾 Zé'],
  ['👩🏽\u200d🌾 Zé', '👩🏽\u200d🌾 Zé'],
  ['❤\ufe0f uva', '❤\ufe0f uva'],
  ['🍅'.repeat(9) + 'a', '🍅'.repeat(9) + 'a'],
])('%p vira %p', (texto, limpo) => expect(limpar(texto)).toBe(limpo));

test.each([
  ['', 'CAMPO_OBRIGATORIO'],
  [' \n ', 'CAMPO_OBRIGATORIO'],
  ['\u200b \u200e', 'CAMPO_OBRIGATORIO'],
  ['a\nb', 'CAMPO_INVALIDO'],
  ['a\u0000b', 'CAMPO_INVALIDO'],
  ['--', 'CAMPO_INVALIDO'],
  ['12345678901', 'TEXTO_LONGO'],
])('%p é recusado com %s', (texto, code) => {
  expect(() => limpar(texto)).toThrow(expect.objectContaining({ status: 400, code, field: 'nome' }));
});

test('opcional vazio vira null, e sem `comLetra` aceita só sinais', () => {
  for (const texto of [undefined, '', '  ']) expect(limpar(texto, { opcional: true })).toBeNull();
  expect(limpar('--', { comLetra: false })).toBe('--');
});
