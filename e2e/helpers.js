const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { expect } = require('@playwright/test');
const { createApp } = require('../backend/src/app');
const { criarFotosLocais } = require('../backend/src/lib/fotosLocais');
const { estaNoInicio } = require('./telas');

const RAIZ = path.join(__dirname, '..');
const OUT = path.join(RAIZ, 'frontend', 'out');
const SESSAO = '**/api/sessao';

const TEXTOS = {
  verificando: 'Verificando o sistema...',
  foraDoAr: 'O sistema está fora do ar. Tente de novo em instantes.',
  semInternet: 'Sem conexão com o sistema. Confira sua internet.',
};

// Pessoa que já está dentro nos testes que não usam banco. O pool falso a encontra em qualquer consulta, e as leituras com RLS vêm vazias.
const ANA = { id: '00000000-0000-4000-8000-000000000001', nome: 'Ana de Teste', papel: 'funcionario' };
const bancoNoAr = {
  query: async () => ({ rows: [{ ...ANA, cliente_id: null, sessao_id: ANA.id, expira_em: new Date('2999-01-01') }] }),
  connect: async () => ({ query: async () => ({ rows: [] }), on() {}, off() {}, release() {} }),
};
const entrarComoAna = (context, url) => context.addCookies([{ name: 'sessao', value: 'de-teste', url, httpOnly: true, sameSite: 'Lax' }]);

const anaDentro = (page) => estaNoInicio(page, ANA.papel);

// Servidor só deste teste, em porta livre, com uma cópia do build que pode ser alterada.
// `antes` recebe cada requisição e devolve true quando já respondeu. `pedidos` guarda o endereço e os cabeçalhos de todas.
// `now` é o relógio do servidor.
async function abrirServidor({ pool = bancoNoAr, now } = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pedidos e2e '));
  fs.cpSync(OUT, pasta, { recursive: true });
  // Pasta de fotos só deste servidor. `fotos` guarda os arquivos em `produtos/`, dentro dela.
  const pastaDeFotos = fs.mkdtempSync(path.join(os.tmpdir(), 'pedidos e2e fotos '));
  const app = createApp({ now, pool, staticDir: pasta, fotos: criarFotosLocais(pastaDeFotos) });
  // `responder` atende uma requisição que `antes` segurou.
  const local = { antes: null, responder: app, pasta, pastaDeFotos, pedidos: [] };

  const servidor = require('http').createServer((req, res) => {
    local.pedidos.push({ metodo: req.method, url: req.url, headers: req.headers });
    if (!local.antes || !local.antes(req, res)) app(req, res);
  });
  const escutar = (porta) =>
    new Promise((resolve, reject) => servidor.once('error', reject).listen(porta, '127.0.0.1', resolve));
  const desligar = () =>
    new Promise((resolve) => {
      servidor.close(resolve);
      servidor.closeAllConnections();
    });

  await escutar(0);
  const { port } = servidor.address();
  return Object.assign(local, {
    url: `http://127.0.0.1:${port}`,
    desligar,
    religar: () => escutar(port),
    async fechar() {
      if (servidor.listening) await desligar();
      for (const usada of [pasta, pastaDeFotos]) fs.rmSync(usada, { recursive: true, force: true });
    },
  });
}

// Muda um atributo do <html> de todas as páginas, que o React não altera, e monta o sw.js de novo.
function publicarVersao(pasta, nome) {
  for (const relativo of fs.readdirSync(pasta, { recursive: true }).filter((nomeDoArquivo) => nomeDoArquivo.endsWith('.html'))) {
    const arquivo = path.join(pasta, relativo);
    const html = fs.readFileSync(arquivo, 'utf8').replace(/<html(?: data-versao="[^"]*")?/, `<html data-versao="${nome}"`);
    fs.writeFileSync(arquivo, html);
  }
  const { status, stderr } = spawnSync(
    process.execPath,
    [path.join(RAIZ, 'frontend', 'scripts', 'gerar-sw.mjs'), pasta],
    { encoding: 'utf8' }
  );
  if (status !== 0) throw new Error(stderr);
}

// Espera o service worker ficar ativo e a busca por versão nova da abertura terminar.
// Sem isso, o navegador junta a busca pedida pelo teste com a da abertura, que ainda viu a versão antiga.
async function esperarApp(page) {
  await page.evaluate(async () => {
    const registro = await navigator.serviceWorker.ready;
    const { active } = registro;
    while (active.state !== 'activated') {
      await new Promise((resolve) => active.addEventListener('statechange', resolve, { once: true }));
    }
    await registro.update();
  });
}

async function conferirTamanhos(page, { semRolar = true } = {}) {
  const medidas = await page.evaluate(() => {
    const raiz = document.documentElement;
    const visivel = (el) => el.checkVisibility() && el.getBoundingClientRect().height > 0;
    const letras = [...document.body.querySelectorAll('*')]
      .filter((el) => visivel(el) && (['INPUT', 'SELECT'].includes(el.tagName) || [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())))
      .filter((el) => !['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName))
      .map((el) => parseFloat(getComputedStyle(el).fontSize));
    const toques = [...document.querySelectorAll('button, a, input, select')].filter(visivel).map((el) => {
      // Na caixa de marcar e na opção, a área de toque é o rótulo.
      const { left, right, bottom, width, height } = (['checkbox', 'radio'].includes(el.type) ? el.closest('label') : el).getBoundingClientRect();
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
    if (semRolar) expect(toque.bottom).toBeLessThanOrEqual(medidas.altura);
  }
}

// Nada de rolagem lateral, texto cortado ou menu por cima do conteúdo, no começo e no fim da página.
const problemasDaMoldura = (page) =>
  page.evaluate(async () => {
    // As faixas são medidas de novo no quadro seguinte ao da mudança de letra.
    for (let i = 0; i < 3; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    const problemas = [];
    const raiz = document.documentElement;
    const nav = document.querySelector('nav');
    // Ação e menu, juntos.
    const base = nav.parentElement;
    const conferirMenu = (quando) => {
      const { bottom, top } = base.getBoundingClientRect();
      if (Math.abs(bottom - innerHeight) > 1 || top < 0) problemas.push(`menu fora do lugar ${quando}: ${top} a ${bottom}`);
    };
    if (raiz.scrollWidth > innerWidth) problemas.push(`rolagem lateral: ${raiz.scrollWidth}`);
    for (const el of document.querySelectorAll('h1, h2, a, p, button, label, legend')) {
      const texto = document.createRange();
      texto.selectNodeContents(el);
      const caixa = el.getBoundingClientRect();
      for (const { left, right } of texto.getClientRects()) {
        // Título de seção não tem fundo nem borda: só importa caber na tela.
        const [de, ate] = el.tagName === 'H2' ? [0, innerWidth] : [Math.max(0, caixa.left), Math.min(innerWidth, caixa.right)];
        if (left < de - 1 || right > ate + 1) problemas.push(`cortado: ${el.innerText}`);
      }
    }
    scrollTo(0, 0);
    conferirMenu('no começo');
    scrollTo(0, raiz.scrollHeight);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    conferirMenu('no fim');
    const ultimo = [...document.querySelectorAll('main *')].reduce((max, el) => Math.max(max, el.getBoundingClientRect().bottom), 0);
    if (ultimo > base.getBoundingClientRect().top + 1) problemas.push('o menu cobre o fim do conteúdo');
    const faixas = document.querySelector('[data-faixas]')?.getBoundingClientRect();
    if (faixas && ultimo > faixas.top + 1) problemas.push('as faixas cobrem o fim do conteúdo');
    if (faixas && Math.abs(faixas.bottom - base.getBoundingClientRect().top) > 1) problemas.push('faixas longe da ação e do menu');
    const altura = base.getBoundingClientRect().height;
    if (getComputedStyle(raiz).fontSize === '32px' && altura > innerHeight * 0.3) problemas.push(`menu e ação com ${altura} px`);
    scrollTo(0, 0);
    return problemas;
  });

// Tela inteira, de quando não se sabe quem entrou. Com a pessoa conhecida, a falha aparece na faixa.
const situacao = (page) => page.locator('[aria-live="polite"]');
const faixa = (page) => page.getByRole('status').filter({ has: page.getByRole('button', { name: 'Tentar de novo' }) });
const quemEntrou = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('quem-entrou')));
const botaoTentar = (page) => page.getByRole('button', { name: 'Tentar de novo' });
const aviso = (page) => page.getByText('Há uma versão nova.');

// Para procurar um número em um texto: sorteados, os ids podem ter esse número no meio.
const semIds = (texto) => texto.replace(/[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}/g, 'id');

module.exports = {
  SESSAO, TEXTOS, ANA, anaDentro, abrirServidor, entrarComoAna, publicarVersao, esperarApp, conferirTamanhos, problemasDaMoldura, situacao, faixa, quemEntrou,
  botaoTentar, aviso, semIds
};
