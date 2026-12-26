// Fatia 0.3 pela API e direto no banco: critérios 3 a 11, 22 e 23, sobre senha, sessão e log. O que acesso.test.js já prova não se repete aqui.
let mockAoMesmoTempo = 0;
let mockMaximo = 0;
// Conta os cálculos de senha, sem mudar nenhum.
jest.mock('crypto', () => {
  const real = jest.requireActual('crypto');
  return {
    ...real,
    scrypt: jest.fn((senha, sal, tamanho, custo, fim) => {
      mockMaximo = Math.max(mockMaximo, (mockAoMesmoTempo += 1));
      real.scrypt(senha, sal, tamanho, custo, (...resposta) => {
        mockAoMesmoTempo -= 1;
        fim(...resposta);
      });
    }),
  };
});
const { scrypt } = require('crypto');
const { format } = require('util');
const request = require('supertest');
const { createApp } = require('../src/app');
const { lerComo } = require('../src/config/transacao');
const { criarBanco } = require('./bancoTemporario');
const { ADMIN, FUNCIONARIO, LOCAL, SENHA, ligar, tokenDe } = require('./loginApoio');

const DIA = 24 * 60 * 60 * 1000;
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

const codigo = (res) => [res.status, res.body.error?.code];
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;
const novoLinkPara = async (quem, telefone) => quem.chamar('post', `/perfis/${await sistema.idDe(telefone)}/convite`);

test('3: nem senha nem token em nenhuma tabela, e a mesma senha gera hashes diferentes', async () => {
  const admin = await sistema.admin();
  const convite = await sistema.convidar();
  const ana = sistema.navegador();
  await ana.usar(convite);
  const aberto = await sistema.convidar(await sistema.comoCliente('João', '10900000004'));
  const [a, b] = await sql('select senha_hash from credenciais');
  expect(a.senha_hash.split('$')[4]).not.toBe(b.senha_hash.split('$')[4]);
  expect(a.senha_hash.split('$')[5]).not.toBe(b.senha_hash.split('$')[5]);

  const tabelas = await sql("select tablename from pg_tables where schemaname = 'public'");
  let tudo = '';
  for (const { tablename } of tabelas) tudo += JSON.stringify(await sql(`select * from ${tablename}`));
  expect(tudo).toContain('10900000004');
  for (const segredo of [SENHA, tokenDe(convite), tokenDe(aberto), admin.cookies.sessao, ana.cookies.sessao]) {
    expect(tudo.includes(segredo)).toBe(false);
  }
});

test('4: os quatro casos de recusa fazem um cálculo cada, com o mesmo custo', async () => {
  await sistema.admin();
  await sistema.dentro(FUNCIONARIO);
  await sql("insert into perfis (nome, telefone, papel) values ('Sem senha', '10900000003', 'funcionario')");
  await sql('update perfis set ativo = false where telefone = $1', [FUNCIONARIO.telefone]);
  const custos = [];
  for (const [telefone, senha] of [['10900000009', SENHA], ['10900000003', SENHA], [FUNCIONARIO.telefone, SENHA], [ADMIN.telefone, 'errada']]) {
    scrypt.mockClear();
    expect(codigo(await sistema.navegador().entrar(telefone, senha))).toEqual([401, 'LOGIN_INVALIDO']);
    expect(scrypt).toHaveBeenCalledTimes(1);
    const [, sal, tamanho, custo] = scrypt.mock.calls[0];
    custos.push([sal.length, tamanho, custo]);
  }
  expect(custos).toEqual(Array(4).fill([16, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }]));
});

test('5: com 30 logins juntos, no máximo 2 cálculos, o excesso recebe 503 e a saúde responde em até 1 s', async () => {
  await sistema.admin();
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    mockMaximo = 0;
    const logins = Array.from({ length: 30 }, (_, i) =>
      sistema.navegador({ 'X-Forwarded-For': `203.0.113.${i + 1}` }).entrar(ADMIN.telefone, SENHA)
    );
    let terminou = false;
    const todos = Promise.all(logins).finally(() => (terminou = true));
    let consultas = 0;
    while (!terminou) {
      const inicio = Date.now();
      await request(sistema.servidor).get('/api/health').expect(200);
      expect(Date.now() - inicio).toBeLessThan(1000);
      consultas += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const respostas = await todos;
    expect(respostas.filter((r) => r.status === 200)).toHaveLength(22);
    expect(respostas.filter((r) => r.status === 503)).toHaveLength(8);
    expect(respostas.find((r) => r.status === 503).body.error).toEqual({
      code: 'SISTEMA_OCUPADO', message: 'O sistema está ocupado. Tente de novo em instantes.',
    });
    expect(mockMaximo).toBe(2);
    expect(consultas).toBeGreaterThan(3);
  } finally {
    log.mockRestore();
  }
});

test.each([
  ['localhost no computador', { Host: 'localhost:3001', Origin: 'http://localhost:3001' }, false],
  ['127.0.0.1', { Host: '127.0.0.1:3001', Origin: 'http://127.0.0.1:3001' }, false],
  ['[::1]', { Host: '[::1]:3001', Origin: 'http://[::1]:3001' }, false],
  ['proxy HTTPS com o endereço no Host', { Host: 'pedidos.exemplo', 'X-Forwarded-Proto': 'https', Origin: 'https://pedidos.exemplo' }, true],
  ['https no próprio computador', { Host: 'localhost', 'X-Forwarded-Proto': 'https', Origin: 'https://localhost' }, true],
])('6: cookies em %s', async (_nome, headers, seguro) => {
  await sistema.admin();
  const aparelho = sistema.navegador(headers);
  const entrada = await aparelho.entrar(ADMIN.telefone);
  const saida = await aparelho.sair();
  const gravados = [...entrada.headers['set-cookie'], ...saida.headers['set-cookie']];
  expect(gravados.map((c) => c.split('=')[0])).toEqual(['sessao', 'aparelho', 'sessao']);
  for (const cookie of gravados) {
    expect(cookie).toMatch(/; HttpOnly/);
    expect(cookie).toMatch(/; SameSite=Lax/);
    expect(/; Secure/.test(cookie)).toBe(seguro);
  }
  expect(gravados.map((c) => /; Path=([^;]+)/.exec(c)[1])).toEqual(['/', '/api/sessao', '/']);
});

test('6: http pela rede local é recusado, sem cookie', async () => {
  await sistema.admin();
  const res = await sistema.navegador({ Host: '192.168.0.10:3001', Origin: 'http://192.168.0.10:3001' }).entrar(ADMIN.telefone);
  expect(codigo(res)).toEqual([403, 'ORIGEM_RECUSADA']);
  expect(res.headers).not.toHaveProperty('set-cookie');
});

test('7: renova uma vez por dia e nenhuma outra rota renova', async () => {
  const admin = await sistema.admin();
  const vencimento = async () => (await sql('select max(expira_em) as v from sessoes'))[0].v.getTime();
  const criada = relogio.agora;
  expect(await vencimento()).toBe(criada + 30 * DIA);
  relogio.agora += 29 * DIA;
  await admin.chamar('post', '/convites', FUNCIONARIO);
  await admin.chamar('post', '/convites/abrir', { token: 'x' });
  expect(await vencimento()).toBe(criada + 30 * DIA);
  await admin.quem();
  expect(await vencimento()).toBe(relogio.agora + 30 * DIA);
  const renovada = await vencimento();
  relogio.agora += DIA - 1;
  await admin.quem();
  expect(await vencimento()).toBe(renovada);
  relogio.agora = renovada;
  expect(codigo(await admin.chamar('post', '/convites', FUNCIONARIO))).toEqual([401, 'SEM_SESSAO']);
});

test('8 e 22: dois aparelhos; o token de quem saiu e o cookie "aparelho" não abrem rota nenhuma', async () => {
  const um = await sistema.admin();
  const dois = sistema.navegador();
  await dois.entrar(ADMIN.telefone);
  const antigo = { ...um.cookies };
  await um.sair();
  expect(Object.keys(um.cookies)).toEqual(['aparelho']);
  for (const Cookie of [`sessao=${antigo.sessao}`, `sessao=${antigo.aparelho}`, `aparelho=${antigo.aparelho}`]) {
    const res = await sistema.navegador().chamar('post', '/convites', FUNCIONARIO, { Cookie });
    expect(codigo(res)).toEqual([401, 'SEM_SESSAO']);
    const consulta = await sistema.navegador().chamar('get', '/sessao', undefined, { Cookie });
    expect(consulta.body.data).toEqual({ usuario: null });
  }
  expect((await dois.chamar('post', '/convites', FUNCIONARIO)).status).toBe(201);
});

test('9: entrar com telefone e senha em outra conta revoga a sessão anterior', async () => {
  const aparelho = await sistema.admin();
  await sistema.dentro(FUNCIONARIO);
  const doAdmin = aparelho.cookies.sessao;
  expect((await aparelho.entrar(FUNCIONARIO.telefone)).body.data.usuario).toEqual({
    id: await sistema.idDe(FUNCIONARIO.telefone), nome: 'Ana', papel: 'funcionario',
  });
  expect(codigo(await sistema.navegador().chamar('post', '/convites', {}, { Cookie: `sessao=${doAdmin}` }))).toEqual([401, 'SEM_SESSAO']);
  // Senha errada não derruba quem está dentro.
  await aparelho.entrar(ADMIN.telefone, 'errada');
  expect(await aparelho.quem()).toBe('Ana');
});

test('10: desativada, a pessoa perde o acesso na chamada seguinte, em qualquer papel, na API e no banco', async () => {
  const admin = await sistema.admin();
  const cliente = await sistema.comoCliente('João', '10900000004');
  for (const pessoa of [FUNCIONARIO, cliente]) {
    const aparelho = await sistema.dentro(pessoa);
    const id = await sistema.idDe(pessoa.telefone);
    const verClientes = () => lerComo(banco.pool, id, async (db) => (await db.query('select id from clientes')).rowCount);
    expect(codigo(await aparelho.chamar('post', '/convites', {}))).toEqual([403, 'SEM_PERMISSAO']);
    expect(await verClientes()).toBe(1);
    await sql('update perfis set ativo = false where id = $1', [id]);
    expect(codigo(await aparelho.chamar('post', '/convites', {}))).toEqual([401, 'SEM_SESSAO']);
    expect(await verClientes()).toBe(0);
    expect(await aparelho.quem()).toBeNull();
    expect(aparelho.cookies.sessao).toBeUndefined();
    expect(codigo(await aparelho.entrar(pessoa.telefone))).toEqual([401, 'LOGIN_INVALIDO']);
    expect(codigo(await novoLinkPara(admin, pessoa.telefone))).toEqual([409, 'PERFIL_INATIVO']);
  }
});

test('10: link aberto antes de desativar não devolve o acesso', async () => {
  const admin = await sistema.admin();
  await sistema.dentro(FUNCIONARIO);
  const link = (await novoLinkPara(admin, FUNCIONARIO.telefone)).body.data;
  await sql('update perfis set ativo = false where telefone = $1', [FUNCIONARIO.telefone]);
  expect(codigo(await sistema.navegador().usar(link, 'outra senha boa'))).toEqual([410, 'CONVITE_INVALIDO']);
  expect(await sql('select usado_em from convites where usado_em is null and expira_em > $1', [new Date(relogio.agora)])).toHaveLength(1);
});

test('11: login com a senha antiga disputando com a troca nunca deixa sessão antiga valendo', async () => {
  const admin = await sistema.admin();
  await sistema.dentro(FUNCIONARIO);
  let atual = SENHA;
  for (let i = 0; i < 5; i += 1) {
    const link = (await novoLinkPara(admin, FUNCIONARIO.telefone)).body.data;
    const nova = `senha nova ${i}`;
    const [comAntiga, comLink] = [sistema.navegador(), sistema.navegador()];
    const espera = new Promise((resolve) => setTimeout(resolve, i * 5));
    const [login, uso] = await Promise.all([espera.then(() => comAntiga.entrar(FUNCIONARIO.telefone, atual)), comLink.usar(link, nova)]);
    expect([200, 401]).toContain(login.status);
    expect(uso.status).toBe(200);
    expect(await comAntiga.quem()).toBeNull();
    expect(await comLink.quem()).toBe('Ana');
    atual = nova;
  }
});

test('23: nenhum token, senha ou cookie no log, nem com erro no meio', async () => {
  const linhas = [];
  const espioes = ['log', 'info', 'warn', 'error'].map((n) => jest.spyOn(console, n).mockImplementation((...a) => linhas.push(format(...a))));
  const quebrado = await new Promise((resolve) => {
    const pool = { query: banco.pool.query.bind(banco.pool), connect: async () => Promise.reject(new Error('conexão recusada')) };
    const s = createApp({ pool, now: sistema.contexto.now }).listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const admin = await sistema.admin();
    const convite = await sistema.convidar();
    await admin.chamar('post', '/convites/abrir', { token: tokenDe(convite) });
    const Cookie = `sessao=${admin.cookies.sessao}`;
    for (const [url, corpo] of [['usar', { token: tokenDe(convite), senha: SENHA }]]) {
      const res = await request(quebrado).post(`/api/convites/${url}`).set({ ...LOCAL, Cookie }).send(corpo);
      expect(codigo(res)).toEqual([500, 'ERRO_INTERNO']);
    }
    expect(codigo(await request(quebrado).post('/api/sessao').set({ ...LOCAL, Cookie }).send({ telefone: ADMIN.telefone, senha: SENHA }))).toEqual([500, 'ERRO_INTERNO']);
    await request(quebrado).post('/api/sessao').set({ ...LOCAL, 'Content-Type': 'application/json' }).send(`{"senha":"${SENHA}",`).expect(400);
    await sistema.navegador().usar(convite);
    const log = linhas.join('\n');
    expect(log).toContain('conexão recusada');
    for (const segredo of [SENHA, tokenDe(convite), admin.cookies.sessao]) expect(log.includes(segredo)).toBe(false);
  } finally {
    espioes.forEach((e) => e.mockRestore());
    await new Promise((resolve) => quebrado.close(resolve));
  }
});
