// Modelo do service worker. O scripts/gerar-sw.mjs preenche a versão e a lista e grava o sw.js na pasta do build.
const VERSAO = '__VERSAO__';
const ARQUIVOS = ['__ARQUIVOS__'];

const PREFIXO = 'pedidos-';
const CACHE = PREFIXO + VERSAO;
const GUARDADOS = new Set(ARQUIVOS);

self.addEventListener('install', (event) => {
  // Se um arquivo falhar, a instalação falha inteira e a versão anterior continua valendo.
  // `reload` busca no servidor, sem aproveitar cópia antiga do navegador.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ARQUIVOS.map((url) => new Request(url, { cache: 'reload' }))))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((nomes) => nomes.filter((nome) => nome.startsWith(PREFIXO) && nome !== CACHE))
      .then((antigos) => Promise.all(antigos.map((nome) => caches.delete(nome))))
      // Sem isto, a primeira visita inteira ficaria sem as telas guardadas, até recarregar.
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  // A versão nova só assume quando a pessoa toca em "Atualizar".
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // A API nunca passa por aqui: dado guardado poderia aparecer para outra pessoa ou desatualizado.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;
  if (!GUARDADOS.has(url.pathname)) return;

  // Procura só pelo caminho, para `/cliente/notas/ver/?id=...` abrir a tela guardada.
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(url.pathname))
      .then((guardado) => guardado || fetch(request))
  );
});
