const { blocoDoIp, criarTentativas } = require('./tentativas');

const regra = (chave, limite = 2, janelaMs = 1000) => ({ chave, limite, janelaMs });

test('bloqueia no limite, informa a espera e libera quando a janela acaba', () => {
  const tentativas = criarTentativas();
  expect(tentativas.reservar([regra('a')], 0).devolver).toBeDefined();
  tentativas.reservar([regra('a')], 400);
  expect(tentativas.reservar([regra('a')], 600)).toEqual({ esperaMs: 400 });
  expect(tentativas.reservar([regra('a')], 1000).devolver).toBeDefined();
});

test('tentativa devolvida não conta, e devolver duas vezes desconta uma só', () => {
  const tentativas = criarTentativas();
  tentativas.reservar([regra('a')], 0);
  const { devolver } = tentativas.reservar([regra('a')], 0);
  devolver();
  devolver();
  expect(tentativas.reservar([regra('a')], 0).devolver).toBeDefined();
  expect(tentativas.reservar([regra('a')], 0).esperaMs).toBe(1000);
});

test('devolver depois da janela não mexe na contagem nova', () => {
  const tentativas = criarTentativas();
  const { devolver } = tentativas.reservar([regra('a', 1)], 0);
  tentativas.reservar([regra('a', 1)], 1000);
  devolver();
  expect(tentativas.reservar([regra('a', 1)], 1000).esperaMs).toBe(1000);
});

test('bloqueada em uma chave, não conta nas outras', () => {
  const tentativas = criarTentativas();
  tentativas.reservar([regra('a', 1)], 0);
  for (let i = 0; i < 5; i += 1) tentativas.reservar([regra('a', 1), regra('b', 1)], 0);
  expect(tentativas.reservar([regra('b', 1)], 0).devolver).toBeDefined();
});

test('não passa do máximo de chaves: tira as vencidas e depois as mais antigas', () => {
  const tentativas = criarTentativas({ maximoDeChaves: 2 });
  tentativas.reservar([regra('antiga', 1)], 0);
  tentativas.reservar([regra('nova', 1)], 500);
  tentativas.reservar([regra('outra', 1)], 600);
  expect(tentativas.tamanho()).toBe(2);
  expect(tentativas.reservar([regra('nova', 1)], 700).esperaMs).toBe(800);
});

test.each([
  ['203.0.113.9', '203.0.113.9'],
  ['::ffff:203.0.113.9', '203.0.113.9'],
  ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2'],
  ['2001:0db8:1:2::9', '2001:db8:1:2'],
  ['2001:db8::9', '2001:db8:0:0'],
  ['::1', '0:0:0:0'],
])('%s conta como %s', (ip, bloco) => {
  expect(blocoDoIp(ip)).toBe(bloco);
});
