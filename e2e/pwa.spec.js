const { test, expect } = require('@playwright/test');
const {
  TEXTOS, anaDentro, abrirServidor, entrarComoAna, publicarVersao, esperarApp, situacao, faixa, botaoTentar, aviso,
} = require('./helpers');
const { MENUS, item, estaNaTela } = require('./telas');

// Cada teste tem o próprio servidor e a própria cópia do build. Ana já está dentro: o app abre em Hoje.
let servidor;
test.beforeEach(async ({ context }) => {
  servidor = await abrirServidor();
  await entrarComoAna(context, servidor.url);
});
test.afterEach(async ({ context }) => {
  await context.close();
  await servidor.fechar();
});

const versaoNaTela = (page) => page.locator('html').getAttribute('data-versao');
const caches = (page) => page.evaluate(() => window.caches.keys());
const marcar = (page) => page.evaluate(() => (window.semRecarregar = true));
const marcada = (page) => page.evaluate(() => window.semRecarregar === true);

// O app procura versão nova ao voltar para a frente.
const voltarParaFrente = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));

async function abrir(page, url = servidor.url) {
  await page.goto(url);
  await anaDentro(page);
  await esperarApp(page);
}

test('na primeira visita e na volta sem mudança, o aviso não aparece', async ({ page }) => {
  for (let visita = 1; visita <= 2; visita += 1) {
    await abrir(page);
    // Mais uma busca por versão nova, para dar tempo de um aviso errado aparecer.
    await esperarApp(page);
    await expect(aviso(page)).toHaveCount(0);
    expect(await caches(page)).toHaveLength(1);
  }
});

test('depois da primeira abertura, abre com o servidor desligado e se recupera', async ({ page }) => {
  await abrir(page);
  await servidor.desligar();

  await page.reload();
  await anaDentro(page);
  await expect(faixa(page)).toContainText(TEXTOS.semInternet);
  // O endereço com parâmetro abre a mesma tela guardada. Sem saber quem entrou, o aviso ocupa a tela inteira.
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${servidor.url}/?id=5`);
  await expect(situacao(page)).toHaveText(TEXTOS.semInternet);
  const fonte = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some((f) => f.family.includes('Manrope') && f.status === 'loaded');
  });
  expect(fonte).toBe(true);

  await servidor.religar();
  await botaoTentar(page).tap();
  await anaDentro(page);
  await expect(faixa(page)).toHaveCount(0);
});

test('na primeira visita, sem recarregar: o servidor cai e o menu continua abrindo as telas', async ({ page }) => {
  await abrir(page);
  await marcar(page);
  await servidor.desligar();
  for (const tela of [...MENUS.funcionario].reverse()) {
    await item(page, tela[0]).tap();
    await estaNaTela(page, 'funcionario', tela);
  }
  expect(await marcada(page)).toBe(true);
  await expect(aviso(page)).toHaveCount(0);
});

test('com o celular em modo sem internet, abre e mostra "Sem conexão"', async ({ page, context }) => {
  await abrir(page);
  await context.setOffline(true);
  await page.close();
  const outra = await context.newPage();
  await outra.goto(servidor.url);
  await anaDentro(outra);
  await expect(faixa(outra)).toContainText(TEXTOS.semInternet);
});

test('depois de usar o app, nenhum cache contém endereço de /api', async ({ page }) => {
  await abrir(page);
  await page.reload();
  await anaDentro(page);
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await page.evaluate(() => Promise.all(['/api/nao-existe', '/api/health', '/api/sessao'].map((url) => fetch(url))));
  await servidor.desligar();
  await page.reload();
  await expect(faixa(page)).toContainText(TEXTOS.semInternet);

  const enderecos = await page.evaluate(async () => {
    const nomes = await window.caches.keys();
    const listas = await Promise.all(nomes.map(async (nome) => (await window.caches.open(nome)).keys()));
    return listas.flat().map((req) => new URL(req.url).pathname);
  });
  expect(enderecos).toContain('/');
  expect(enderecos.filter((caminho) => /^\/api(\/|$)/.test(caminho))).toEqual([]);
});

test('versão nova: avisa sem recarregar, troca ao tocar e apaga o cache antigo', async ({ page }) => {
  await abrir(page);
  const [cacheAntigo] = await caches(page);
  await page.evaluate(() => window.caches.open('de-outro-app'));
  await marcar(page);

  publicarVersao(servidor.pasta, 'nova');
  await voltarParaFrente(page);
  await expect(aviso(page)).toBeVisible();
  expect(await marcada(page)).toBe(true);
  expect(await versaoNaTela(page)).toBeNull();

  const atualizar = page.getByRole('button', { name: 'Atualizar' });
  const caixa = await atualizar.boundingBox();
  expect(caixa.height).toBeGreaterThanOrEqual(48);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  let recargas = 0;
  page.on('load', () => (recargas += 1));
  await atualizar.tap();
  await expect(page.locator('html')).toHaveAttribute('data-versao', 'nova');
  await anaDentro(page);
  await expect(aviso(page)).toHaveCount(0);
  await expect.poll(async () => (await caches(page)).length).toBe(2);
  const depois = await caches(page);
  expect(depois).toContain('de-outro-app');
  expect(depois).not.toContain(cacheAntigo);
  expect(recargas).toBe(1);
});

test('versão nova publicada com a antiga aberta: o menu continua funcionando, sem recarregar nem misturar versões', async ({ page }) => {
  await abrir(page);
  // Aberta de novo, já pelo service worker.
  await page.reload();
  await anaDentro(page);
  await esperarApp(page);
  const falhas = [];
  page.on('response', (res) => res.status() >= 400 && falhas.push(res.url()));
  await marcar(page);
  publicarVersao(servidor.pasta, 'nova');
  await voltarParaFrente(page);
  await expect(aviso(page)).toBeVisible();
  for (const tela of [...MENUS.funcionario].reverse()) {
    await item(page, tela[0]).tap();
    await estaNaTela(page, 'funcionario', tela);
  }
  expect(await marcada(page)).toBe(true);
  expect(await versaoNaTela(page)).toBeNull();
  await expect(aviso(page)).toBeVisible();
  expect(falhas).toEqual([]);
});

test('quem não toca em "Atualizar" recebe a versão nova ao fechar e abrir', async ({ page, context }) => {
  await abrir(page);
  const segunda = await context.newPage();
  await abrir(segunda);
  publicarVersao(servidor.pasta, 'nova');
  await voltarParaFrente(page);
  await expect(aviso(page)).toBeVisible();
  // Com outra aba ainda aberta, a antiga continua e o aviso volta ao abrir de novo.
  await page.reload();
  await expect(aviso(page)).toBeVisible();
  expect(await versaoNaTela(page)).toBeNull();

  await page.close();
  await segunda.close();
  // O navegador leva um instante para perceber que o app fechou.
  await expect(async () => {
    const outra = await context.newPage();
    await outra.goto(servidor.url);
    const versao = await versaoNaTela(outra);
    if (versao !== 'nova') await outra.close();
    expect(versao).toBe('nova');
  }).toPass({ timeout: 15_000 });
});

test('duas abas: a outra só mostra o aviso, sem recarregar', async ({ page, context }) => {
  await abrir(page);
  const outra = await context.newPage();
  await abrir(outra);
  await marcar(outra);

  publicarVersao(servidor.pasta, 'nova');
  await voltarParaFrente(page);
  await page.getByRole('button', { name: 'Atualizar' }).tap();
  await expect(page.locator('html')).toHaveAttribute('data-versao', 'nova');

  await expect(aviso(outra)).toBeVisible();
  expect(await marcada(outra)).toBe(true);
  await outra.getByRole('button', { name: 'Atualizar' }).tap();
  await expect(outra.locator('html')).toHaveAttribute('data-versao', 'nova');
  await expect(aviso(outra)).toHaveCount(0);
});

for (const [nome, falhar] of [
  ['conexão cortada', (res) => res.destroy()],
  ['erro 500', (res) => res.writeHead(500).end()],
]) {
  test(`download da versão nova falha no meio (${nome}): a antiga continua`, async ({ page }) => {
    await abrir(page);
    publicarVersao(servidor.pasta, 'nova');
    let falhas = 0;
    servidor.antes = (req, res) => {
      if (req.url !== '/icons/icon-512.png') return false;
      falhas += 1;
      falhar(res);
      return true;
    };
    const fim = await page.evaluate(async () => {
      const registro = await navigator.serviceWorker.ready;
      const novo = new Promise((resolve) =>
        registro.addEventListener('updatefound', () => resolve(registro.installing), { once: true })
      );
      registro.update().catch(() => {});
      const worker = await novo;
      while (!['installed', 'redundant'].includes(worker.state)) {
        await new Promise((resolve) => worker.addEventListener('statechange', resolve, { once: true }));
      }
      return worker.state;
    });
    expect(fim).toBe('redundant');
    expect(falhas).toBeGreaterThan(0);
    await expect(aviso(page)).toHaveCount(0);

    // A versão antiga ainda abre, até sem internet.
    await servidor.desligar();
    await page.reload();
    await anaDentro(page);
    await expect(faixa(page)).toContainText(TEXTOS.semInternet);
    expect(await versaoNaTela(page)).toBeNull();

    // Quando a rede volta, a próxima tentativa baixa tudo.
    servidor.antes = null;
    await servidor.religar();
    await voltarParaFrente(page);
    await expect(aviso(page)).toBeVisible();
  });
}

test('o manifest é válido e os ícones têm o tamanho declarado', async ({ page }) => {
  await abrir(page);
  const cdp = await page.context().newCDPSession(page);
  const lido = await cdp.send('Page.getAppManifest');
  expect(lido.url).toBe(`${servidor.url}/manifest.webmanifest`);
  expect(lido.errors).toEqual([]);

  const manifest = JSON.parse(lido.data);
  expect(manifest).toMatchObject({ lang: 'pt-BR', id: '/', start_url: '/', scope: '/', display: 'standalone' });
  expect(manifest.name).toBeTruthy();
  expect(manifest.short_name).toBeTruthy();
  expect(manifest.icons.map((i) => `${i.sizes} ${i.purpose}`)).toEqual(
    expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable'])
  );

  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  for (const { src, sizes, type } of [...manifest.icons, { src: apple, sizes: '180x180', type: 'image/png' }]) {
    const res = await page.request.get(new URL(src, servidor.url).href);
    expect(res.status(), src).toBe(200);
    expect(res.headers()['content-type'], src).toBe(type);
    const png = await res.body();
    // Largura e altura ficam no começo de todo PNG.
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, src).toBe(sizes);
  }
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', manifest.theme_color);
});
