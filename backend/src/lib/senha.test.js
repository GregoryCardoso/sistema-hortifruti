const { conferirSenha, gerarHash, validarSenha } = require('./senha');

const TELEFONE = '11987654321';

test.each([
  ['1234567', 'SENHA_CURTA'],
  ['ab'.repeat(64) + 'c', 'SENHA_LONGA'],
  ['12345678', 'SENHA_FACIL'],
  ['1234567890', 'SENHA_FACIL'],
  ['87654321', 'SENHA_FACIL'],
  ['abcdefgh', 'SENHA_FACIL'],
  ['aaaaaaaa', 'SENHA_FACIL'],
  ['        ', 'SENHA_FACIL'],
  ['Senha123', 'SENHA_FACIL'],
  [TELEFONE, 'SENHA_FACIL'],
  ['(11) 98765-4321', 'SENHA_FACIL'],
])('"%s" é recusada com %s', (senha, code) => {
  expect(() => validarSenha(senha, TELEFONE)).toThrow(expect.objectContaining({ status: 400, code, field: 'senha' }));
});

test.each(['feira de sábado', 'feira de sa\u0301bado', 'ab'.repeat(64), '19283746', 'tomate22'])('"%s" é aceita', (senha) => {
  expect(() => validarSenha(senha, TELEFONE)).not.toThrow();
});

test('acento composto e separado são a mesma senha, e cada hash tem o próprio sal', async () => {
  const [a, b] = await Promise.all([gerarHash('feira de sábado'), gerarHash('feira de sábado')]);
  expect(a).toMatch(/^scrypt\$32768\$8\$3\$[\w-]{22}\$[\w-]{43}$/);
  expect(a).not.toBe(b);
  await expect(conferirSenha('feira de sa\u0301bado', a)).resolves.toBe(true);
  await expect(conferirSenha('feira de sabado', a)).resolves.toBe(false);
});

test('confere com o custo guardado e recusa quando não há senha guardada', async () => {
  // scrypt('teste', 'salsalsalsalsals', 32, { N: 1024, r: 8, p: 1 })
  const { scryptSync } = require('crypto');
  const sal = Buffer.from('salsalsalsalsals');
  const chave = scryptSync('teste', sal, 32, { N: 1024, r: 8, p: 1 });
  const antigo = `scrypt$1024$8$1$${sal.toString('base64url')}$${chave.toString('base64url')}`;
  await expect(conferirSenha('teste', antigo)).resolves.toBe(true);
  await expect(conferirSenha('teste', null)).resolves.toBe(false);
});

test('com 30 ao mesmo tempo, 22 calculam e 8 recebem SISTEMA_OCUPADO; depois a fila esvazia', async () => {
  const respostas = await Promise.allSettled(Array.from({ length: 30 }, () => conferirSenha('x', null)));
  const recusas = respostas.filter((r) => r.status === 'rejected');
  expect(recusas).toHaveLength(8);
  expect(recusas[0].reason).toMatchObject({ status: 503, code: 'SISTEMA_OCUPADO' });
  await expect(conferirSenha('x', null)).resolves.toBe(false);
});
