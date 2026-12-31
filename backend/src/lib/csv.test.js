const { dinheiro, escreverCsv, quantidade } = require('./csv');
const { lerCsv } = require('../../tests/lerCsv');

const COLUNAS = [['Descrição', 'nome'], ['Valor', 'valor', 'dinheiro'], ['Dia', 'dia', 'dia'], ['Hora', 'hora', 'hora']];

test('os bytes: BOM, acento, `;`, vírgula decimal e CRLF, também vazio', () => {
  const linhas = [{ nome: 'Pão', valor: 123450, dia: '2026-12-30', hora: new Date('2026-12-30T17:05:59Z') }];
  const bytes = Buffer.from(escreverCsv(COLUNAS, linhas));
  const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
  expect(bytes.equals(Buffer.concat([BOM, Buffer.from('Descrição;Valor;Dia;Hora\r\nPão;1234,50;30/12/2026;14:05\r\n')]))).toBe(true);
  expect(Buffer.from(escreverCsv(COLUNAS, [])).equals(Buffer.concat([BOM, Buffer.from('Descrição;Valor;Dia;Hora\r\n')]))).toBe(true);
});

test('dinheiro sai dos centavos inteiros, sem ponto de milhar; quantidade com vírgula', () => {
  expect([0, 5, 10, 100, -5, -123456, 999999999999].map(dinheiro)).toEqual(['0,00', '0,05', '0,10', '1,00', '-0,05', '-1234,56', '9999999999,99']);
  expect([3, 2.5, 0.125].map(quantidade)).toEqual(['3', '2,5', '0,125']);
  for (const errado of [1.5, null, '10', NaN]) expect(() => dinheiro(errado)).toThrow(TypeError);
});

test('texto volta igual, e nenhum começa como fórmula; valor negativo continua número', () => {
  const perigosos = ['=SOMA(A1)', '+55', '-1', '@x', '\t=1', '\n=1', '\r=1', '=1;"a"\r\nb'];
  const comuns = ['João; "Filho"', 'a\nb', '"', 'a=b', "D'Água", '10,5', ' a '];
  const lidas = lerCsv(escreverCsv(COLUNAS, [...perigosos, ...comuns].map((nome) => ({ nome, valor: -150 }))));
  expect(lidas.map((linha) => linha.Descrição)).toEqual([...perigosos.map((nome) => `'${nome}`), ...comuns]);
  for (const linha of lidas) expect([linha.Valor, linha.Dia, linha.Hora]).toEqual(['-1,50', '', '']);
});
