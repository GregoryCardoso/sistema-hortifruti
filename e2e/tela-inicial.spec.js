const net = require('net');
const { test, expect } = require('@playwright/test');
const { createPool } = require('../backend/src/config/database');
const { SAUDE, TEXTOS, abrirServidor, situacao, botaoTentar } = require('./helpers');

// Aqui interessa a tela. O service worker é testado em pwa.spec.js.
test.use({ serviceWorkers: 'block' });

const OK = { success: true, data: { status: 'ok', banco: 'ok', horario: '2026-12-26T15:00:00.000Z' } };
const FORA = { success: false, error: { code: 'BANCO_INDISPONIVEL', message: TEXTOS.foraDoAr } };

// Responde só quando o teste mandar.
async function segurarSaude(page) {
  let soltar;
  const espera = new Promise((resolve) => {
    soltar = resolve;
  });
  const contagem = { consultas: 0, soltar };
  await page.route(SAUDE, async (route) => {
    contagem.consultas += 1;
    await espera;
    await route.fulfill({ json: OK });
  });
  return contagem;
}

async function conferirTamanhos(page) {
  const medidas = await page.evaluate(() => {
    const raiz = document.documentElement;
    const visivel = (el) => el.checkVisibility() && el.getBoundingClientRect().height > 0;
    const letras = [...document.body.querySelectorAll('*')]
      .filter((el) => visivel(el) && [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()))
      .filter((el) => !['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName))
      .map((el) => parseFloat(getComputedStyle(el).fontSize));
    const toques = [...document.querySelectorAll('button, a')].filter(visivel).map((el) => {
      const { left, right, bottom, width, height } = el.getBoundingClientRect();
      return { left, right, bottom, width, height };
    });
    return { tela: innerWidth, altura: innerHeight, conteudo: raiz.scrollWidth, letras, toques };
  });
  expect(medidas.tela).toBe(360);
  expect(medidas.conteudo).toBeLessThanOrEqual(360);
  expect(medidas.letras.length).toBeGreaterThan(0);
  expect(Math.min(...medidas.letras)).toBeGreaterThanOrEqual(16);
  expect(medidas.toques.length).toBeGreaterThan(0);
  for (const toque of medidas.toques) {
    expect(toque.height).toBeGreaterThanOrEqual(48);
    expect(toque.width).toBeGreaterThanOrEqual(48);
    expect(toque.left).toBeGreaterThanOrEqual(0);
    expect(toque.right).toBeLessThanOrEqual(360);
    // A ação aparece sem precisar rolar.
    expect(toque.bottom).toBeLessThanOrEqual(medidas.altura);
  }
}

test('com o servidor e o banco de verdade, mostra "Sistema no ar"', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (err) => erros.push(err.message));
  page.on('console', (msg) => msg.type() === 'error' && erros.push(msg.text()));
  await page.goto('/');
  await expect(situacao(page)).toHaveText(TEXTOS.noAr);
  await expect(situacao(page).locator('svg')).toBeVisible();
  await conferirTamanhos(page);
  expect(erros).toEqual([]);
});

test('enquanto consulta, mostra "Verificando" e o botão ocupado', async ({ page }) => {
  const saude = await segurarSaude(page);
  await page.goto('/');
  await expect(situacao(page)).toHaveText(TEXTOS.verificando);
  await expect(situacao(page).locator('svg')).toBeVisible();
  await expect(botaoTentar(page)).toHaveAttribute('aria-busy', 'true');
  await conferirTamanhos(page);
  saude.soltar();
  await expect(situacao(page)).toHaveText(TEXTOS.noAr);
  await expect(botaoTentar(page)).not.toHaveAttribute('aria-busy', 'true');
});

test('banco inacessível de verdade: "fora do ar"', async ({ page }) => {
  const reserva = net.createServer();
  await new Promise((resolve) => reserva.listen(0, '127.0.0.1', resolve));
  const { port } = reserva.address();
  await new Promise((resolve) => reserva.close(resolve));

  const pool = createPool({ host: '127.0.0.1', port, user: 'x', password: 'x', database: 'x' });
  const servidor = await abrirServidor({ pool });
  // O erro 503 vai para o log do servidor, que aqui é o do teste.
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
  ['500', { status: 500, json: { success: false, error: { code: 'ERRO_INTERNO', message: 'x' } } }],
  ['502 sem JSON', { status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' }],
  ['200 com conteúdo inválido', { status: 200, contentType: 'text/html', body: '<h1>oi</h1>' }],
]) {
  test(`resposta ${nome}: "fora do ar"`, async ({ page }) => {
    await page.route(SAUDE, (route) => route.fulfill(resposta));
    await page.goto('/');
    await expect(situacao(page)).toHaveText(TEXTOS.foraDoAr);
  });
}

test('sem rede: "Sem conexão", e "Tentar de novo" recupera', async ({ page }) => {
  await page.route(SAUDE, (route) => route.abort('internetdisconnected'));
  await page.goto('/');
  await expect(situacao(page)).toHaveText(TEXTOS.semInternet);
  await expect(situacao(page).locator('svg')).toBeVisible();
  await conferirTamanhos(page);
  await page.unroute(SAUDE);
  await botaoTentar(page).tap();
  await expect(situacao(page)).toHaveText(TEXTOS.noAr);
});

test('servidor que não responde em 15 s: "Sem conexão"', async ({ page }) => {
  await page.clock.install();
  const saude = await segurarSaude(page);
  await page.goto('/');
  await expect.poll(() => saude.consultas).toBe(1);
  await page.clock.runFor(14_000);
  await expect(situacao(page)).toHaveText(TEXTOS.verificando);
  await page.clock.runFor(1_500);
  await expect(situacao(page)).toHaveText(TEXTOS.semInternet);
});

test('dois toques rápidos em "Tentar de novo" geram uma consulta só', async ({ page }) => {
  await page.route(SAUDE, (route) => route.fulfill({ status: 503, json: FORA }));
  await page.goto('/');
  await expect(situacao(page)).toHaveText(TEXTOS.foraDoAr);
  await page.unroute(SAUDE);

  const saude = await segurarSaude(page);
  const { x, y, width, height } = await botaoTentar(page).boundingBox();
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  // No mesmo instante, antes de a tela mostrar o botão ocupado.
  await botaoTentar(page).evaluate((botao) => {
    botao.click();
    botao.click();
  });
  await expect(botaoTentar(page)).toHaveAttribute('aria-busy', 'true');
  saude.soltar();
  await expect(situacao(page)).toHaveText(TEXTOS.noAr);
  expect(saude.consultas).toBe(1);

  // Terminada a consulta, um toque novo volta a consultar.
  await botaoTentar(page).tap();
  await expect.poll(() => saude.consultas).toBe(2);
});

test('dois cliques no mesmo instante geram uma consulta só', async ({ page }) => {
  await page.goto('/');
  await expect(situacao(page)).toHaveText(TEXTOS.noAr);
  const saude = await segurarSaude(page);
  await botaoTentar(page).evaluate((botao) => {
    botao.click();
    botao.click();
  });
  await expect(botaoTentar(page)).toHaveAttribute('aria-busy', 'true');
  saude.soltar();
  await expect(botaoTentar(page)).not.toHaveAttribute('aria-busy', 'true');
  expect(saude.consultas).toBe(1);
});

test('página que não existe: status 404, tela em português e volta ao início', async ({ page }) => {
  const resposta = await page.goto('/nao-existe/');
  expect(resposta.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
  await conferirTamanhos(page);
  await page.getByRole('link', { name: 'Ir para o início' }).tap();
  await expect(situacao(page)).toHaveText(TEXTOS.noAr);
});

test('a página está em português e não bloqueia o zoom', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
  expect(viewport).toContain('width=device-width');
  expect(viewport).not.toMatch(/user-scalable|maximum-scale/);
});

test('o build sai com os cabeçalhos de cache definidos', async ({ request }) => {
  const inicio = await request.get('/');
  expect(inicio.status()).toBe(200);
  const estatico = (await inicio.text()).match(/\/_next\/static\/[^"]+\.js/)[0];
  for (const [url, cache] of [
    ['/', 'no-cache'],
    ['/sw.js', 'no-cache'],
    ['/manifest.webmanifest', 'no-cache'],
    [estatico, 'public, max-age=31536000, immutable'],
  ]) {
    const res = await request.get(url);
    expect(res.status(), url).toBe(200);
    expect(res.headers()['cache-control'], url).toBe(cache);
  }
});
