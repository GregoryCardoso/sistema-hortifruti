// Barra rota que não declara quem pode usá-la. Rota nova entra na conferência sozinha.
const { Router } = require('express');
const request = require('supertest');
const { createApp } = require('../app');
const { PAPEIS } = require('../lib/papeis');
const { exigirPapel, publica } = require('../middlewares/sessao');
const rotas = require('.');

const PUBLICAS = [
  'GET /health',
  'GET /sessao',
  'POST /sessao',
  'DELETE /sessao',
  'POST /convites/abrir',
  'POST /convites/usar',
  'GET /fotos/produtos/:arquivo',
];

const temParam = (router) => Object.keys(router.params).length > 0;

// Cada método de cada rota, com o `acesso` do primeiro middleware dele.
function listar(tabela) {
  const lista = [];
  const problemas = [];
  for (const [caminho, router] of tabela) {
    if (temParam(router)) problemas.push(`${caminho}: router.param roda antes de conferir quem pode usar`);
    for (const { route } of router.stack) {
      if (!route) {
        problemas.push(`${caminho}: router.use esconde rotas da conferência`);
        continue;
      }
      const vistos = new Set();
      // `router.all` não tem método.
      for (const { method = 'all', handle } of route.stack) {
        if (vistos.has(method)) continue;
        vistos.add(method);
        const nome = `${method.toUpperCase()} ${`${caminho}${route.path}`.replace(/\/$/, '')}`;
        if (!handle.acesso) problemas.push(`${nome}: não declara quem pode usar`);
        lista.push({ nome, metodo: method, url: nome.split(' ')[1], acesso: handle.acesso });
      }
    }
  }
  return { lista, problemas };
}

function conferir(tabela, publicas) {
  const { lista, problemas } = listar(tabela);
  const abertas = lista.filter(({ acesso }) => acesso === 'publica').map(({ nome }) => nome);
  for (const nome of abertas) if (!publicas.includes(nome)) problemas.push(`${nome}: pública fora da lista`);
  for (const nome of publicas) if (!abertas.includes(nome)) problemas.push(`${nome}: está na lista, mas não é pública`);
  return problemas;
}

// No index.js só vale o que vem da tabela.
function conferirPrincipal(router, tabela) {
  const problemas = router.stack
    .filter(({ handle }) => !tabela.some(([, rotas]) => rotas === handle))
    .map(({ name }) => `index.js: ${name} fora de ROTAS`);
  if (temParam(router)) problemas.push('index.js: router.param roda antes de conferir quem pode usar');
  return problemas;
}

// O que o app.js monta, em ordem. Mudou de propósito? Confira que nada novo responde sem declarar o acesso e atualize.
const CAMADAS_DO_APP = [
  'noStore',
  'jsonParser',
  'conferirOrigem',
  'router',
  'notFoundHandler',
  'router',
  'notFoundHandler',
  'errorHandler',
];

function conferirApp({ router }) {
  const problemas = router.stack.filter(({ route }) => route).map(({ route }) => `app.js: rota direta em ${route.path}`);
  const nomes = router.stack.filter(({ route }) => !route).map(({ name }) => name);
  if (nomes.join() !== CAMADAS_DO_APP.join()) problemas.push(`app.js: camadas diferentes das esperadas: ${nomes.join(', ')}`);
  if (temParam(router)) problemas.push('app.js: app.param roda antes de conferir quem pode usar');
  return problemas;
}

test('toda rota declara quem pode usá-la, e as públicas são só estas', () => {
  expect(conferir(rotas.ROTAS, PUBLICAS)).toEqual([]);
  expect(conferirPrincipal(rotas, rotas.ROTAS)).toEqual([]);
  expect(conferirApp(createApp({}))).toEqual([]);
  expect(rotas.stack).toHaveLength(rotas.ROTAS.length);
});

test('a conferência aponta cada tipo de erro', () => {
  const nada = (req, res) => res.end();
  const com = (montar) => {
    const router = Router();
    montar(router);
    return [['/x', router]];
  };
  const admin = exigirPapel('admin');
  expect(conferir(com((r) => r.get('/', admin, nada)), [])).toEqual([]);
  expect(conferir(com((r) => r.get('/', nada)), [])).toEqual(['GET /x: não declara quem pode usar']);
  expect(conferir(com((r) => r.get('/', nada, admin)), [])).toEqual(['GET /x: não declara quem pode usar']);
  expect(conferir(com((r) => r.all('/', nada)), [])).toEqual(['ALL /x: não declara quem pode usar']);
  expect(conferir(com((r) => r.get('/a', publica, nada)), [])).toEqual(['GET /x/a: pública fora da lista']);
  expect(conferir(com((r) => r.get('/a', admin, nada)), ['GET /x/a'])).toEqual(['GET /x/a: está na lista, mas não é pública']);
  expect(conferir(com((r) => r.use('/a', Router())), [])).toEqual(['/x: router.use esconde rotas da conferência']);
  expect(conferir(com((r) => r.route('/a').get(admin, nada).post(nada)), [])).toEqual(['POST /x/a: não declara quem pode usar']);

  const comParam = com((r) => r.get('/:id', admin, nada));
  comParam[0][1].param('id', (req, res) => res.end());
  expect(conferir(comParam, [])).toEqual(['/x: router.param roda antes de conferir quem pode usar']);

  const principal = Router();
  const tabela = com((r) => r.get('/', admin, nada));
  principal.use(...tabela[0]);
  expect(conferirPrincipal(principal, tabela)).toEqual([]);
  principal.use('/escondida', Router());
  principal.get('/solta', nada);
  principal.param('id', nada);
  expect(conferirPrincipal(principal, tabela)).toEqual([
    'index.js: router fora de ROTAS',
    'index.js: handle fora de ROTAS',
    'index.js: router.param roda antes de conferir quem pode usar',
  ]);

  const app = createApp({});
  app.get('/api/solta', nada);
  expect(conferirApp(app)).toEqual(['app.js: rota direta em /api/solta']);
  app.use('/api/escondida', Router());
  expect(conferirApp(app)).toEqual(['app.js: rota direta em /api/solta', expect.stringMatching(/camadas diferentes.*errorHandler, router$/)]);
});

test('exigirPapel sem papel ou com papel que não existe falha ao carregar', () => {
  expect(() => exigirPapel()).toThrow('nenhum');
  expect(() => exigirPapel('gerente')).toThrow('gerente');
  expect(() => exigirPapel('admin', 'gerente')).toThrow('gerente');
});

const protegidas = listar(rotas.ROTAS).lista.filter(({ acesso }) => acesso !== 'publica');

test.each(protegidas)('$nome: 401 sem sessão e 403 para os outros papéis', async ({ metodo, url, acesso }) => {
  // Banco falso: a sessão é sempre de uma pessoa com este papel.
  let papel;
  const pool = { query: async () => ({ rows: [{ sessao_id: 's', expira_em: new Date(), id: 'p', nome: 'Ana', papel, cliente_id: null }] }) };
  const app = createApp({ pool });
  const chamar = () => request(app)[metodo](`/api${url.replace(/:\w+/g, 'x')}`).set({ Host: 'localhost', Origin: 'http://localhost' });
  const semSessao = await chamar();
  expect([semSessao.status, semSessao.body.error.code]).toEqual([401, 'SEM_SESSAO']);
  for (papel of PAPEIS.filter((p) => !acesso.includes(p))) {
    const recusada = await chamar().set('Cookie', 'sessao=x');
    expect([papel, recusada.status, recusada.body.error.code]).toEqual([papel, 403, 'SEM_PERMISSAO']);
  }
});
