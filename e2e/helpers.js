const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../backend/src/app');

const RAIZ = path.join(__dirname, '..');
const OUT = path.join(RAIZ, 'frontend', 'out');
const SAUDE = '**/api/health';

const TEXTOS = {
  verificando: 'Verificando o sistema...',
  noAr: 'Sistema no ar',
  foraDoAr: 'O sistema está fora do ar. Tente de novo em instantes.',
  semInternet: 'Sem conexão com o sistema. Confira sua internet.',
};

const bancoNoAr = { query: async () => ({ rows: [] }) };

// Servidor só deste teste, em porta livre, com uma cópia do build que pode ser alterada.
// `antes` recebe cada requisição e devolve true quando já respondeu.
async function abrirServidor({ pool = bancoNoAr } = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pedidos e2e '));
  fs.cpSync(OUT, pasta, { recursive: true });
  const app = createApp({ pool, staticDir: pasta });
  const local = { antes: null, pasta };

  const servidor = require('http').createServer((req, res) => {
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
      fs.rmSync(pasta, { recursive: true, force: true });
    },
  });
}

// Muda um atributo do <html>, que o React não altera, e monta o sw.js de novo.
function publicarVersao(pasta, nome) {
  const arquivo = path.join(pasta, 'index.html');
  const html = fs.readFileSync(arquivo, 'utf8').replace(/<html(?: data-versao="[^"]*")?/, `<html data-versao="${nome}"`);
  fs.writeFileSync(arquivo, html);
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

const situacao = (page) => page.locator('[aria-live="polite"]');
const botaoTentar = (page) => page.getByRole('button', { name: 'Tentar de novo' });
const aviso = (page) => page.getByText('Há uma versão nova.');

module.exports = { SAUDE, TEXTOS, abrirServidor, publicarVersao, esperarApp, situacao, botaoTentar, aviso };
