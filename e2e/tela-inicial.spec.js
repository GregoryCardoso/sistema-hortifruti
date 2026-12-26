const net = require('net');
const { test, expect } = require('@playwright/test');
const { createPool } = require('../backend/src/config/database');
const {
  SESSAO, TEXTOS, ANA, anaDentro, abrirServidor, entrarComoAna, conferirTamanhos, situacao, botaoTentar,
} = require('./helpers');
const { abrirConta } = require('./contas');
const { menu } = require('./telas');

// Aqui interessa a tela. O service worker é testado em pwa.spec.js, e o login de verdade, em login.spec.js.
test.use({ serviceWorkers: 'block' });

const OK = { success: true, data: { usuario: ANA } };
const FORA = { success: false, error: { code: 'ERRO_INTERNO', message: 'x' } };

// Responde só quando o teste mandar.
async function segurarSessao(page) {
  let soltar;
  const espera = new Promise((resolve) => {
    soltar = resolve;
  });
  const contagem = { consultas: 0, soltar };
  await page.route(SESSAO, async (route) => {
    contagem.consultas += 1;
    await espera;
    await route.fulfill({ json: OK });
  });
  return contagem;
}

test('com o servidor e o banco de verdade, sem sessão, vai para "Entrar"', async ({ page, request }) => {
  const erros = [];
  page.on('pageerror', (err) => erros.push(err.message));
  // O Next pede um arquivo que o build grava com outro nome, recebe 404 e segue. Só esse é tolerado.
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.location().url.includes('/entrar/__next.entrar.__PAGE__.txt')) erros.push(msg.text());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await expect(page).toHaveURL('/entrar/');
  await conferirTamanhos(page);
  expect(erros).toEqual([]);
  expect((await (await request.get('/api/health')).json()).data).toMatchObject({ status: 'ok', banco: 'ok' });
});

test('enquanto consulta, mostra "Verificando"; depois, a tela inicial, e quem entrou em Conta', async ({ page }) => {
  const sessao = await segurarSessao(page);
  await page.goto('/');
  await expect(situacao(page)).toHaveText(TEXTOS.verificando);
  await expect(situacao(page).locator('svg')).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(menu(page)).toHaveCount(0);
  sessao.soltar();
  await anaDentro(page);
  await conferirTamanhos(page);
  await abrirConta(page, ANA);
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
  await conferirTamanhos(page);
});

test('banco inacessível de verdade: "fora do ar"', async ({ page, context }) => {
  const reserva = net.createServer();
  await new Promise((resolve) => reserva.listen(0, '127.0.0.1', resolve));
  const { port } = reserva.address();
  await new Promise((resolve) => reserva.close(resolve));

  const pool = createPool({ host: '127.0.0.1', port, user: 'x', password: 'x', database: 'x' });
  const servidor = await abrirServidor({ pool });
  await entrarComoAna(context, servidor.url);
  // O erro vai para o log do servidor, que aqui é o do teste.
  const original = console.error;
  console.error = () => {};
  try {
    await page.goto(servidor.url);
    await expect(situacao(page)).toHaveText(TEXTOS.foraDoAr);
    await expect(situacao(page).locator('svg')).toBeVisible();
    await conferirTamanhos(page);
  } finally {
    console.error = original;
    await servidor.fechar();
    await pool.end();
  }
});

for (const [nome, resposta] of [
  ['500', { status: 500, json: FORA }],
  ['502 sem JSON', { status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' }],
  ['200 com conteúdo inválido', { status: 200, contentType: 'text/html', body: '<h1>oi</h1>' }],
]) {
  test(`resposta ${nome}: "fora do ar"`, async ({ page }) => {
    await page.route(SESSAO, (route) => route.fulfill(resposta));
    await page.goto('/');
    await expect(situacao(page)).toHaveText(TEXTOS.foraDoAr);
  });
}

test('sem rede: "Sem conexão", e "Tentar de novo" recupera', async ({ page }) => {
  await page.route(SESSAO, (route) => route.abort('internetdisconnected'));
  await page.goto('/');
  await expect(situacao(page)).toHaveText(TEXTOS.semInternet);
  await expect(situacao(page).locator('svg')).toBeVisible();
  await conferirTamanhos(page);
  await page.unroute(SESSAO);
  await page.route(SESSAO, (route) => route.fulfill({ json: OK }));
  await botaoTentar(page).tap();
  await anaDentro(page);
});

test('servidor que não responde em 15 s: "Sem conexão"', async ({ page }) => {
  await page.clock.install();
  const sessao = await segurarSessao(page);
  await page.goto('/');
  await expect.poll(() => sessao.consultas).toBe(1);
  await page.clock.runFor(14_000);
  await expect(situacao(page)).toHaveText(TEXTOS.verificando);
  await page.clock.runFor(1_500);
  await expect(situacao(page)).toHaveText(TEXTOS.semInternet);
});

test('dois toques rápidos em "Tentar de novo" geram uma consulta só', async ({ page }) => {
  await page.route(SESSAO, (route) => route.fulfill({ status: 503, json: FORA }));
  await page.goto('/');
  await expect(situacao(page)).toHaveText(TEXTOS.foraDoAr);
  await page.unroute(SESSAO);

  const sessao = await segurarSessao(page);
  const { x, y, width, height } = await botaoTentar(page).boundingBox();
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  // Durante a consulta, o aviso continua, e o botão mostra que está carregando.
  await expect(botaoTentar(page)).toHaveAttribute('aria-busy', 'true');
  await expect(situacao(page)).toHaveText(TEXTOS.foraDoAr);
  // Antes de soltar: ao abrir, a tela inicial faz a própria consulta. A espera dá tempo de uma segunda aparecer.
  await page.waitForTimeout(200);
  expect(sessao.consultas).toBe(1);
  sessao.soltar();
  await anaDentro(page);
});

test('dois cliques no mesmo instante geram uma consulta só, e depois um toque novo volta a consultar', async ({ page }) => {
  let respostas = 0;
  await page.route(SESSAO, async (route) => {
    respostas += 1;
    await route.fulfill({ status: 503, json: FORA });
  });
  await page.goto('/');
  await expect(situacao(page)).toHaveText(TEXTOS.foraDoAr);
  expect(respostas).toBe(1);
  await botaoTentar(page).evaluate((botao) => {
    botao.click();
    botao.click();
  });
  await expect(botaoTentar(page)).not.toHaveAttribute('aria-busy', 'true');
  await expect.poll(() => respostas).toBe(2);
  await botaoTentar(page).tap();
  await expect.poll(() => respostas).toBe(3);
});

test('página que não existe: status 404, tela em português e volta ao início', async ({ page }) => {
  await page.route(SESSAO, (route) => route.fulfill({ json: OK }));
  const resposta = await page.goto('/nao-existe/');
  expect(resposta.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
  await conferirTamanhos(page);
  await page.getByRole('link', { name: 'Ir para o início' }).tap();
  await anaDentro(page);
});

test('a página está em português e não bloqueia o zoom', async ({ page }) => {
  for (const url of ['/', '/entrar/', '/convite/']) {
    await page.goto(url);
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(viewport).toContain('width=device-width');
    expect(viewport).not.toMatch(/user-scalable|maximum-scale/);
  }
});

test('o build sai com os cabeçalhos de cache definidos', async ({ request }) => {
  const inicio = await request.get('/');
  expect(inicio.status()).toBe(200);
  const estatico = (await inicio.text()).match(/\/_next\/static\/[^"]+\.js/)[0];
  for (const [url, cache] of [
    ['/', 'no-cache'],
    ['/entrar/', 'no-cache'],
    ['/convite/', 'no-cache'],
    ['/sw.js', 'no-cache'],
    ['/manifest.webmanifest', 'no-cache'],
    [estatico, 'public, max-age=31536000, immutable'],
  ]) {
    const res = await request.get(url);
    expect(res.status(), url).toBe(200);
    expect(res.headers()['cache-control'], url).toBe(cache);
  }
});
