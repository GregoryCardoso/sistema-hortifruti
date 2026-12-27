// Login e convites pela API, com banco de verdade.
const request = require('supertest');
const { createApp } = require('../app');
const { criarBanco } = require('../../tests/bancoTemporario');
const { escrever } = require('../config/transacao');
const conviteModel = require('../models/conviteModel');
const perfilModel = require('../models/perfilModel');
const { gerarLinkDoAdmin } = require('./conviteService');

const DIA = 24 * 60 * 60 * 1000;
const SENHA = 'feira de sábado';
const LOCAL = { Host: 'localhost', Origin: 'http://localhost' };

let banco;
let agora;
let app;
let servidor;
const now = () => new Date(agora);
beforeAll(async () => {
  banco = await criarBanco();
});
afterAll(() => banco.apagar());
beforeEach(async () => {
  agora = Date.parse('2026-12-26T15:00:00Z');
  await banco.pool.query('truncate clientes, perfis cascade');
  app = createApp({ pool: banco.pool, now });
  servidor = app.listen(0, '127.0.0.1');
});
afterEach(() => new Promise((resolve) => servidor.close(resolve)));

// `cookies` imita o navegador: { sessao, aparelho }.
function chamar(metodo, url, corpo, { cookies = {}, headers = {} } = {}) {
  const cookie = Object.entries(cookies).map(([nome, valor]) => `${nome}=${valor}`).join('; ');
  const req = request(servidor)[metodo](`/api${url}`).set({ ...LOCAL, ...headers });
  if (cookie) req.set('Cookie', cookie);
  return corpo ? req.send(corpo) : req;
}
const cookieDe = (res, nome) => (res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${nome}=`));
const cookiesDe = (res) =>
  Object.fromEntries(['sessao', 'aparelho'].map((nome) => [nome, cookieDe(res, nome)?.split(';')[0].split('=')[1]]));
const tokenDe = ({ caminho }) => caminho.split('#')[1];
const linkDoAdmin = () => gerarLinkDoAdmin({ pool: banco.pool, now }, { telefone: '10900000001', nome: 'Tio' });
const usar = (token, senha = SENHA, opcoes) => chamar('post', '/convites/usar', { token, senha }, opcoes);
const entrar = (telefone, senha, opcoes) => chamar('post', '/sessao', { telefone, senha }, opcoes);
const quem = async (cookies) => (await chamar('get', '/sessao', null, { cookies })).body.data.usuario?.nome ?? null;

async function entrarComoAdmin() {
  return cookiesDe(await usar(tokenDe(await linkDoAdmin())).expect(200));
}
async function convidar(admin, corpo) {
  return (await chamar('post', '/convites', corpo, { cookies: admin }).expect(201)).body.data;
}
const FUNCIONARIO = { nome: 'Ana', telefone: '(10) 90000-0002', papel: 'funcionario' };

test('admin convida cliente, que abre, cria a senha e entra com papel e cliente do convite', async () => {
  const admin = await entrarComoAdmin();
  const { rows } = await banco.pool.query("insert into clientes (nome, telefone) values ('Mercado', '1') returning id");
  const certo = await convidar(admin, { nome: ' João ', telefone: '10 90000 0004', papel: 'cliente', clienteId: rows[0].id });
  expect(certo).toEqual({
    nome: 'João', telefone: '10900000004', papel: 'cliente', expiraEm: '2027-01-02T15:00:00.000Z', caminho: expect.stringMatching(/^\/convite\/#[\w-]{43}$/),
  });
  for (let i = 0; i < 2; i += 1) {
    const aberto = await chamar('post', '/convites/abrir', { token: tokenDe(certo) }).expect(200);
    expect(aberto.body.data).toEqual({ nome: 'João', telefone: '10900000004', trocaDeSenha: false });
  }
  const usado = await usar(tokenDe(certo)).expect(200);
  expect(await quem(cookiesDe(usado))).toBe('João');
  expect((await banco.pool.query("select papel, cliente_id from perfis where telefone = '10900000004'")).rows).toEqual([
    { papel: 'cliente', cliente_id: rows[0].id },
  ]);
  expect((await usar(tokenDe(certo))).body.error.code).toBe('CONVITE_USADO');
  const guardado = JSON.stringify((await banco.pool.query('select to_jsonb(c) c, to_jsonb(v) v, to_jsonb(s) s from credenciais c, convites v, sessoes s')).rows);
  expect(guardado).not.toContain(tokenDe(certo));
  expect(guardado).not.toContain(SENHA);
});

test('dois usos ao mesmo tempo criam um acesso só', async () => {
  const convite = await convidar(await entrarComoAdmin(), FUNCIONARIO);
  const respostas = await Promise.all([usar(tokenDe(convite)), usar(tokenDe(convite), 'outra senha boa')]);
  expect(respostas.map((r) => r.status).sort()).toEqual([200, 410]);
  expect(respostas.find((r) => r.status === 410).body.error.code).toBe('CONVITE_USADO');
  const { rows } = await banco.pool.query(
    "select count(*)::int as perfis, count(c.perfil_id)::int as senhas from perfis p left join credenciais c on c.perfil_id = p.id where telefone = '10900000002'"
  );
  expect(rows).toEqual([{ perfis: 1, senhas: 1 }]);
});

test('convite vencido, substituído, inexistente ou para outro papel não vale nem é gasto', async () => {
  const admin = await entrarComoAdmin();
  const primeiro = await convidar(admin, FUNCIONARIO);
  const { rows } = await banco.pool.query("select id from perfis where telefone = '10900000002'");
  const novoLink = async () => (await chamar('post', `/perfis/${rows[0].id}/convite`, null, { cookies: admin }).expect(201)).body.data;
  const [a, b] = await Promise.all([novoLink(), novoLink()]);
  const abrir = async (c) => (await chamar('post', '/convites/abrir', { token: tokenDe(c) })).status;
  expect(await abrir(primeiro)).toBe(410);
  expect([await abrir(a), await abrir(b)].sort()).toEqual([200, 410]);
  const valido = (await abrir(a)) === 200 ? a : b;
  expect((await usar('inventado')).body.error.code).toBe('CONVITE_INVALIDO');

  await banco.pool.query("update perfis set papel = 'admin' where telefone = '10900000002'");
  expect((await usar(tokenDe(valido))).body.error.code).toBe('CONVITE_INVALIDO');
  expect((await chamar('post', '/convites', FUNCIONARIO, { cookies: admin })).body.error.code).toBe('TELEFONE_JA_CADASTRADO');
  await banco.pool.query("update perfis set papel = 'funcionario' where telefone = '10900000002'");
  expect(await abrir(valido)).toBe(200);
  agora += 7 * DIA;
  expect((await usar(tokenDe(valido))).body.error.code).toBe('CONVITE_INVALIDO');
});

async function temSenha(telefone) {
  const { rowCount } = await banco.pool.query('select 1 from credenciais c join perfis p on p.id = c.perfil_id where p.telefone = $1', [telefone]);
  return rowCount > 0;
}

// Alguém deste banco esperando a trava de um telefone.
async function esperarFila() {
  for (;;) {
    const { rows } = await banco.pool.query(
      `select 1 from pg_locks where locktype = 'advisory' and not granted
       and database = (select oid from pg_database where datname = current_database())`
    );
    if (rows.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test('link substituído enquanto o uso espera a trava não vale', async () => {
  const admin = await entrarComoAdmin();
  const convite = await convidar(admin, FUNCIONARIO);
  let uso;
  await escrever(banco.pool, async (db) => {
    await perfilModel.travarTelefone(db, convite.telefone);
    uso = usar(tokenDe(convite)).then((res) => res);
    await esperarFila();
    agora += 1000;
    await conviteModel.expirarAbertos(db, { telefone: convite.telefone, agora: now() });
  });
  expect((await uso).body.error?.code).toBe('CONVITE_INVALIDO');
  expect(await temSenha(convite.telefone)).toBe(false);
});

test('login com a senha antiga, trocada durante o cálculo, dá 401 e não abre sessão', async () => {
  await entrarComoAdmin();
  const novo = await linkDoAdmin();
  // Troca a senha logo depois de o login ler a antiga, antes de ele terminar de calcular.
  const pool = {
    connect: () => banco.pool.connect(),
    async query(texto, valores) {
      const lido = await banco.pool.query(texto, valores);
      if (texto.includes('senha_hash')) await usar(tokenDe(novo), 'tomate22').expect(200);
      return lido;
    },
  };
  const outro = createApp({ pool, now }).listen(0, '127.0.0.1');
  try {
    const res = await request(outro).post('/api/sessao').set(LOCAL).send({ telefone: '10900000001', senha: SENHA });
    expect([res.status, res.body.error?.code]).toEqual([401, 'LOGIN_INVALIDO']);
  } finally {
    await new Promise((resolve) => outro.close(resolve));
  }
  expect((await banco.pool.query('select 1 from sessoes where revogada_em is null')).rowCount).toBe(1);
});

test('novo link encerra as sessões, e a senha antiga vale até a nova ser criada', async () => {
  const admin = await entrarComoAdmin();
  const ana = cookiesDe(await usar(tokenDe(await convidar(admin, FUNCIONARIO))));
  const { rows } = await banco.pool.query("select id from perfis where telefone = '10900000002'");
  const link = await chamar('post', `/perfis/${rows[0].id}/convite`, null, { cookies: admin }).expect(201);
  expect(await quem(ana)).toBeNull();
  const antiga = cookiesDe(await entrar('10900000002', SENHA).expect(200));
  const aberto = await chamar('post', '/convites/abrir', { token: tokenDe(link.body.data) });
  expect(aberto.body.data.trocaDeSenha).toBe(true);
  await usar(tokenDe(link.body.data), 'tomate22').expect(200);
  expect(await quem(antiga)).toBeNull();
  await entrar('10900000002', SENHA).expect(401);
  await entrar('10900000002', 'tomate22').expect(200);
  expect((await chamar('post', '/perfis/x/convite', null, { cookies: admin })).body.error.code).toBe('PERFIL_NAO_ENCONTRADO');
});

test('só o admin gera links, e quem é desativado perde o acesso na chamada seguinte', async () => {
  const admin = await entrarComoAdmin();
  const ana = cookiesDe(await usar(tokenDe(await convidar(admin, FUNCIONARIO))));
  for (const url of ['/convites', '/perfis/x/convite']) {
    expect((await chamar('post', url, {})).body.error.code).toBe('SEM_SESSAO');
    expect((await chamar('post', url, {}, { cookies: ana })).body.error.code).toBe('SEM_PERMISSAO');
    expect((await chamar('post', url, {}, { cookies: { aparelho: admin.aparelho } })).status).toBe(401);
  }
  await banco.pool.query("update perfis set ativo = false where papel = 'admin'");
  expect((await chamar('post', '/convites', {}, { cookies: admin })).status).toBe(401);
  expect(await quem(admin)).toBeNull();
});

// RN52
test('desativar o cliente derruba as pessoas dele, e reativar devolve o acesso', async () => {
  const admin = await entrarComoAdmin();
  const criarCliente = async (nome) => (await banco.pool.query('insert into clientes (nome, telefone) values ($1, $1) returning id', [nome])).rows[0].id;
  const ligar = (id, ativo) => banco.pool.query('update clientes set ativo = $2 where id = $1', [id, ativo]);
  const mercado = await criarCliente('Mercado');
  const padaria = await criarCliente('Padaria');
  const pessoa = (nome, final, clienteId) => ({ nome, telefone: `1090000000${final}`, papel: 'cliente', clienteId });
  const entrarPeloLink = async (dados) => cookiesDe(await usar(tokenDe(await convidar(admin, dados))).expect(200));
  const joao = await entrarPeloLink(pessoa('João', 4, mercado));
  const rita = await entrarPeloLink(pessoa('Rita', 5, mercado));
  const maria = await entrarPeloLink(pessoa('Maria', 6, padaria));
  const saiuDaEquipe = await entrarPeloLink(pessoa('Desligada', 7, mercado));
  await banco.pool.query("update perfis set ativo = false where nome = 'Desligada'");
  const todos = () => Promise.all([joao, rita, maria, saiuDaEquipe, admin].map(quem));

  // Convites pendentes: de quem ainda não tem senha e de quem já tem.
  const novo = await convidar(admin, pessoa('Novo', 8, mercado));
  const { rows } = await banco.pool.query("select id from perfis where nome = 'Rita'");
  const linkDaRita = () => chamar('post', `/perfis/${rows[0].id}/convite`, null, { cookies: admin });
  const troca = (await linkDaRita().expect(201)).body.data;
  const ritaDeNovo = cookiesDe(await entrar('10900000005', SENHA).expect(200));

  await ligar(mercado, false);
  expect(await todos()).toEqual([null, null, 'Maria', null, 'Tio']);
  expect(cookieDe(await chamar('get', '/sessao', null, { cookies: joao }), 'sessao')).toMatch(/^sessao=; /);
  expect((await entrar('10900000004', SENHA)).body.error.code).toBe('LOGIN_INVALIDO');
  for (const convite of [novo, troca]) {
    const token = tokenDe(convite);
    for (const res of [await chamar('post', '/convites/abrir', { token }), await usar(token)]) {
      expect([res.status, res.body.error.code]).toEqual([410, 'CONVITE_INVALIDO']);
    }
  }
  expect(await temSenha('10900000008')).toBe(false);
  const recusado = await chamar('post', '/convites', pessoa('Outro', 9, mercado), { cookies: admin });
  expect([recusado.status, recusado.body.error]).toEqual([
    409,
    { code: 'CLIENTE_INATIVO', message: 'Este cliente está desativado. Reative o cadastro para enviar o link.' },
  ]);
  const semLink = await linkDaRita();
  expect([semLink.status, semLink.body.error.code]).toEqual([409, 'PERFIL_INATIVO']);

  await ligar(mercado, true);
  expect(await todos()).toEqual(['João', null, 'Maria', null, 'Tio']);
  expect(await quem(ritaDeNovo)).toBe('Rita');
  await entrar('10900000004', SENHA).expect(200);
  await entrar('10900000007', SENHA).expect(401);
  await usar(tokenDe(novo)).expect(200);
  await usar(tokenDe(troca), 'tomate22').expect(200);
  await convidar(admin, pessoa('Outro', 9, mercado));
});

test('cliente desativado durante o cálculo da senha: o convite não é gasto nem cria senha', async () => {
  const admin = await entrarComoAdmin();
  const { rows } = await banco.pool.query("insert into clientes (nome, telefone) values ('Mercado', '1') returning id");
  const convite = await convidar(admin, { nome: 'João', telefone: '10900000004', papel: 'cliente', clienteId: rows[0].id });
  let uso;
  await escrever(banco.pool, async (db) => {
    await perfilModel.travarTelefone(db, convite.telefone);
    uso = usar(tokenDe(convite)).then((res) => res);
    await esperarFila();
    await db.query('update clientes set ativo = false');
  });
  expect((await uso).body.error?.code).toBe('CONVITE_INVALIDO');
  expect(await temSenha('10900000004')).toBe(false);
  expect((await banco.pool.query('select 1 from convites where usado_em is null')).rowCount).toBe(1);
});

test('validação dos campos', async () => {
  const admin = await entrarComoAdmin();
  const erro = async (corpo) => {
    const { error } = (await chamar('post', '/convites', corpo, { cookies: admin })).body;
    return [error.code, error.field];
  };
  expect(await erro({ ...FUNCIONARIO, nome: undefined })).toEqual(['CAMPO_OBRIGATORIO', 'nome']);
  expect(await erro({ ...FUNCIONARIO, nome: ' ' })).toEqual(['CAMPO_OBRIGATORIO', 'nome']);
  expect(await erro({ ...FUNCIONARIO, nome: 'a\u0000b' })).toEqual(['CAMPO_INVALIDO', 'nome']);
  expect(await erro({ ...FUNCIONARIO, papel: 'dono' })).toEqual(['CAMPO_INVALIDO', 'papel']);
  expect(await erro({ ...FUNCIONARIO, papel: 'cliente' })).toEqual(['CAMPO_OBRIGATORIO', 'clienteId']);
  expect(await erro({ ...FUNCIONARIO, clienteId: 'x' })).toEqual(['CAMPO_INVALIDO', 'clienteId']);
  expect(await erro({ ...FUNCIONARIO, papel: 'cliente', clienteId: '00000000-0000-4000-8000-000000000000' })).toEqual(['CLIENTE_NAO_ENCONTRADO', undefined]);
  expect(await erro({ ...FUNCIONARIO, telefone: 5 })).toEqual(['CAMPO_INVALIDO', 'telefone']);
  expect(await erro([])).toEqual(['CAMPO_INVALIDO', undefined]);
  const extra = await chamar('post', '/convites/usar', { token: 'x', senha: 'y', papel: 'admin' });
  expect(extra.body.error.code).toBe('CAMPO_DESCONHECIDO');
  expect((await chamar('post', '/sessao')).body.error.code).toBe('CAMPO_INVALIDO');
});

test('telefone sem perfil, sem senha, desativado e senha errada respondem igual', async () => {
  await entrarComoAdmin();
  await banco.pool.query("insert into perfis (nome, telefone, papel) values ('Sem senha', '10900000002', 'funcionario')");
  const casos = [await entrar('10900000009', SENHA), await entrar('10900000002', SENHA), await entrar('10900000001', 'errada')];
  await banco.pool.query('update perfis set ativo = false');
  casos.push(await entrar('10900000001', SENHA));
  const visiveis = casos.map(({ status, body, headers }) => ({ status, body, headers: { ...headers, date: null } }));
  for (const caso of visiveis) expect(caso).toEqual(visiveis[0]);
  expect(visiveis[0]).toMatchObject({ status: 401, body: { error: { code: 'LOGIN_INVALIDO', message: 'Telefone ou senha errados.' } } });
});

test('limite: a 11ª é bloqueada mesmo certa, volta em 15 min, e o aparelho conhecido não é afetado', async () => {
  const { aparelho } = await entrarComoAdmin();
  const juntas = await Promise.all(Array.from({ length: 20 }, () => entrar('10900000001', 'errada')));
  expect(juntas.filter((r) => r.status === 401)).toHaveLength(10);
  const bloqueada = await entrar('10900000001', SENHA);
  expect(bloqueada.status).toBe(429);
  expect(bloqueada.headers['retry-after']).toBe('900');
  expect(bloqueada.body.error.message).toBe('Muitas tentativas. Espere 15 minutos e tente de novo.');
  await entrar('10900000001', SENHA, { cookies: { aparelho } }).expect(200);
  // O aparelho de outra conta não ajuda.
  await banco.pool.query("insert into perfis (nome, telefone, papel) values ('Ana', '10900000002', 'funcionario')");
  await banco.pool.query("update sessoes set perfil_id = (select id from perfis where nome = 'Ana')");
  await entrar('10900000001', SENHA, { cookies: { aparelho } }).expect(429);
  agora += 15 * 60 * 1000;
  await entrar('10900000001', SENHA).expect(200);
});

test('cookies, renovação e vencimento', async () => {
  const entrada = await usar(tokenDe(await linkDoAdmin()));
  expect(cookieDe(entrada, 'sessao')).toMatch(/^sessao=[\w-]{43}; Max-Age=2592000; Path=\/; Expires=[^;]+; HttpOnly; SameSite=Lax$/);
  expect(cookieDe(entrada, 'aparelho')).toMatch(/Max-Age=31536000; Path=\/api\/sessao; /);
  const cookies = cookiesDe(entrada);
  const consultar = () => chamar('get', '/sessao', null, { cookies });

  agora += DIA;
  expect(cookieDe(await consultar(), 'sessao')).toBeUndefined();
  agora += 1000;
  await chamar('post', '/convites', {}, { cookies }).expect(400);
  expect((await Promise.all([consultar(), consultar()])).filter((r) => cookieDe(r, 'sessao'))).toHaveLength(1);
  agora += 30 * DIA - 1;
  expect(await quem(cookies)).toBe('Tio');
  agora += 30 * DIA;
  const vencida = await consultar();
  expect(vencida.body).toEqual({ success: true, data: { usuario: null } });
  expect(cookieDe(vencida, 'sessao')).toMatch(/^sessao=; Path=\/; Expires=Thu, 01 Jan 1970/);
});

test('sair encerra só esta sessão, e entrar em outra conta encerra a anterior', async () => {
  const um = await entrarComoAdmin();
  const dois = cookiesDe(await entrar('10900000001', SENHA));
  await chamar('delete', '/sessao', null, { cookies: um }).expect(200);
  await chamar('delete', '/sessao').expect(200);
  expect([await quem(um), await quem(dois)]).toEqual([null, 'Tio']);
  const ana = cookiesDe(await usar(tokenDe(await convidar(dois, FUNCIONARIO)), SENHA, { cookies: dois }));
  expect([await quem(dois), await quem(ana)]).toEqual([null, 'Ana']);
});

test('a origem é conferida em toda escrita', async () => {
  const cookies = await entrarComoAdmin();
  for (const headers of [
    { Origin: 'null' },
    { Origin: 'https://localhost' },
    { Origin: 'http://localhost:3000' },
    { Host: 'pedidos.exemplo', Origin: 'http://pedidos.exemplo' },
  ]) {
    const res = await chamar('delete', '/sessao', null, { cookies, headers });
    expect([res.status, res.body.error?.code]).toEqual([403, 'ORIGEM_RECUSADA']);
  }
  await request(servidor).post('/api/convites/abrir').send({ token: 'x' }).expect(403);
  expect(await quem(cookies)).toBe('Tio');

  const proxy = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'pedidos.exemplo', Origin: 'https://pedidos.exemplo' };
  expect(cookieDe(await entrar('10900000001', SENHA, { headers: proxy }), 'sessao')).toMatch(/; Secure/);
});

test('o comando cria só o primeiro admin', async () => {
  const gerar = (telefone, nome) => gerarLinkDoAdmin({ pool: banco.pool, now }, { telefone, nome });
  await expect(gerar('10900000001')).rejects.toMatchObject({ code: 'CAMPO_OBRIGATORIO' });
  const dois = await Promise.allSettled([gerar('10900000001', 'Um'), gerar('10900000003', 'Dois')]);
  expect(dois.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  const { telefone } = dois.find((r) => r.status === 'fulfilled').value;
  await expect(gerar(telefone)).resolves.toMatchObject({ papel: 'admin' });
  await banco.pool.query("insert into perfis (nome, telefone, papel) values ('Ana', '10900000002', 'funcionario')");
  await expect(gerar('10900000002', 'Ana')).rejects.toMatchObject({ code: 'NAO_E_ADMIN' });
  await banco.pool.query('update perfis set ativo = false');
  await expect(gerar(telefone)).rejects.toMatchObject({ code: 'PERFIL_INATIVO' });
});
