const { defineConfig } = require('@playwright/test');

// Vale também para o processo dos testes: um teste que carregue o env.js nunca pode cair no banco de desenvolvimento.
process.env.NODE_ENV = 'test';
process.env.PGDATABASE = 'pedidos_teste';

const HOST = '127.0.0.1';
const PORT = 3101;
const baseURL = `http://${HOST}:${PORT}`;

module.exports = defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/globalSetup.js',
  forbidOnly: true,
  // Mais que isso só gasta memória: não termina antes.
  workers: 3,
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node backend/server.js',
    url: `${baseURL}/api/health`,
    env: { NODE_ENV: 'test', PGDATABASE: 'pedidos_teste', HOST, PORT: String(PORT) },
    // Nunca aproveitar um servidor já aberto: ele pode estar no banco de desenvolvimento.
    reuseExistingServer: false,
  },
});
