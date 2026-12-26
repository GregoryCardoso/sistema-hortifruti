// Critérios 20 e 21 da fatia 0.3: limite de tentativas pela API, com vários IPs.
// O custo da senha é testado em outro arquivo. Aqui ele é mínimo, para caber centenas de falhas em poucos segundos.
jest.mock('crypto', () => {
  const real = jest.requireActual('crypto');
  return { ...real, scrypt: (senha, sal, tamanho, _custo, fim) => real.scrypt(senha, sal, tamanho, { N: 2, r: 1, p: 1 }, fim) };
});
const { createApp } = require('../src/app');
const request = require('supertest');
const { criarBanco } = require('./bancoTemporario');
const { ADMIN, FUNCIONARIO, LOCAL, SENHA, ligar } = require('./loginApoio');

const MINUTO = 60 * 1000;
let banco;
let relogio;
let sistema;
beforeAll(async () => {
  banco = await criarBanco();
});
afterAll(() => banco.apagar());
beforeEach(async () => {
  await banco.pool.query('truncate clientes, perfis cascade');
  relogio = { agora: Date.parse('2026-12-26T15:00:00Z') };
  sistema = await ligar(banco, relogio);
});
afterEach(() => sistema.desligar());

const deIp = (ip) => sistema.navegador({ 'X-Forwarded-For': ip });
async function falhar(vezes, ip, telefone) {
  for (let i = 0; i < vezes; i += 1) {
    const res = await deIp(typeof ip === 'function' ? ip(i) : ip).entrar(typeof telefone === 'function' ? telefone(i) : telefone, 'errada');
    expect(res.status).toBe(401);
  }
}
const entrar = async (ip, telefone = ADMIN.telefone) => (await deIp(ip).entrar(telefone)).status;

test.each([['que existe', ADMIN.telefone], ['que não existe', '10911112222']])('20: telefone %s bloqueia na 11ª e volta depois de 15 min', async (_nome, telefone) => {
  await sistema.admin();
  await falhar(9, '203.0.113.1', telefone);
  relogio.agora += 14 * MINUTO;
  await falhar(1, '203.0.113.1', telefone);
  const bloqueada = await deIp('203.0.113.1').entrar(telefone, SENHA);
  expect([bloqueada.status, bloqueada.headers['retry-after'], bloqueada.body.error]).toEqual([
    429, '60', { code: 'MUITAS_TENTATIVAS', message: 'Muitas tentativas. Espere 1 minuto e tente de novo.' },
  ]);
  // Escrito de outro jeito, é o mesmo telefone.
  expect(await entrar('203.0.113.1', `+55 (10) ${telefone.slice(2, 7)}-${telefone.slice(7)}`)).toBe(429);
  expect(await entrar('203.0.113.2', telefone)).toBe(telefone === ADMIN.telefone ? 200 : 401);
  relogio.agora += MINUTO;
  expect(await entrar('203.0.113.1', telefone)).toBe(telefone === ADMIN.telefone ? 200 : 401);
});

test('20: 20 tentativas juntas com a senha errada e uma certa no meio não passam do limite', async () => {
  await sistema.admin();
  await falhar(5, '203.0.113.1', ADMIN.telefone);
  const juntas = await Promise.all(Array.from({ length: 20 }, () => deIp('203.0.113.1').entrar(ADMIN.telefone, 'errada')));
  expect(juntas.filter((r) => r.status === 401)).toHaveLength(5);
  expect(juntas.filter((r) => r.status === 429)).toHaveLength(15);
});

test('acertos não contam, e erro do sistema também não', async () => {
  await sistema.admin();
  for (let i = 0; i < 12; i += 1) expect(await entrar('203.0.113.1')).toBe(200);

  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  let quebrado = true;
  const pool = { query: banco.pool.query.bind(banco.pool), connect: () => (quebrado ? Promise.reject(new Error('caiu')) : banco.pool.connect()) };
  const servidor = createApp({ pool }).listen(0, '127.0.0.1');
  try {
    const tentar = async () => (await request(servidor).post('/api/sessao').set(LOCAL).send({ telefone: ADMIN.telefone, senha: SENHA })).status;
    for (let i = 0; i < 12; i += 1) expect(await tentar()).toBe(500);
    quebrado = false;
    expect(await tentar()).toBe(200);
  } finally {
    log.mockRestore();
    await new Promise((resolve) => servidor.close(resolve));
  }
});

test('100 falhas de um IP em telefones diferentes bloqueiam o IP, menos o aparelho que já entrou', async () => {
  const conhecido = await sistema.admin();
  await falhar(100, '203.0.113.1', (i) => `109${10000000 + i}`);
  expect(await entrar('203.0.113.1')).toBe(429);
  expect(await entrar('203.0.113.2')).toBe(200);
  expect(await conhecido.quem()).toBe('Tio');
  await conhecido.sair();
  expect((await conhecido.entrar(ADMIN.telefone, SENHA, { 'X-Forwarded-For': '203.0.113.1' })).status).toBe(200);
  relogio.agora += 15 * MINUTO;
  expect(await entrar('203.0.113.1')).toBe(200);
});

test('21: 100 falhas de 100 IPs bloqueiam só aparelho novo, por 1 h; quem já entrou, a sessão aberta e o link seguem', async () => {
  const conhecido = await sistema.admin();
  const aberta = sistema.navegador();
  await aberta.entrar(ADMIN.telefone);
  const ana = await sistema.dentro(FUNCIONARIO);
  await falhar(100, (i) => `198.51.100.${i + 1}`, ADMIN.telefone);
  const novo = await deIp('203.0.113.77').entrar(ADMIN.telefone);
  expect([novo.status, novo.headers['retry-after']]).toEqual([429, '3600']);
  // Sair não faz o aparelho deixar de ser conhecido.
  await conhecido.sair();
  expect((await conhecido.entrar(ADMIN.telefone, SENHA, { 'X-Forwarded-For': '203.0.113.78' })).status).toBe(200);
  expect(await aberta.quem()).toBe('Tio');
  // Aparelho de outra conta, ou inventado, não tem essa vantagem. Outro telefone não é afetado.
  await ana.sair();
  expect((await ana.entrar(ADMIN.telefone)).status).toBe(429);
  const inventado = await sistema.navegador().chamar('post', '/sessao', { telefone: ADMIN.telefone, senha: SENHA }, { Cookie: 'aparelho=inventado' });
  expect(inventado.status).toBe(429);
  expect((await ana.entrar(FUNCIONARIO.telefone)).status).toBe(200);
  // O link novo passa.
  expect((await sistema.admin()).cookies.sessao).toBeDefined();
  relogio.agora += 60 * MINUTO;
  expect(await entrar('203.0.113.77')).toBe(200);
});

test('o aparelho conhecido responde só pelas próprias 10 falhas', async () => {
  const conhecido = await sistema.admin();
  await conhecido.sair();
  for (let i = 0; i < 10; i += 1) expect((await conhecido.entrar(ADMIN.telefone, 'errada')).status).toBe(401);
  expect((await conhecido.entrar(ADMIN.telefone)).status).toBe(429);
  expect((await sistema.navegador().entrar(ADMIN.telefone)).status).toBe(200);
});

test('IP inventado no cabeçalho não engana, e IPv6 do mesmo bloco conta junto', async () => {
  await sistema.admin();
  // O proxy acrescenta o endereço de verdade no fim.
  await falhar(10, (i) => `192.0.2.${i}, 203.0.113.1`, ADMIN.telefone);
  expect(await entrar('192.0.2.200, 203.0.113.1')).toBe(429);
  await falhar(10, (i) => `2001:db8:1:2::${i + 1}`, ADMIN.telefone);
  expect(await entrar('2001:db8:1:2:ffff::1')).toBe(429);
  expect(await entrar('2001:db8:1:3::1')).toBe(200);
});
