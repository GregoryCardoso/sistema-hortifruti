const http = require('http');
const { createApp } = require('../src/app');

const pool = { query: async () => ({ rows: [] }) };

// Faz uma requisição HTTP real e devolve o que o Express entendeu dela.
async function pedir(headers, remoteAddress) {
  const app = createApp({ pool });
  let visto;
  const server = http.createServer((req, res) => {
    // Só muda o endereço de origem, para imitar quem vem de fora sem abrir porta na rede.
    if (remoteAddress) Object.defineProperty(req.socket, 'remoteAddress', { value: remoteAddress });
    res.on('finish', () => {
      visto = { secure: req.secure, ip: req.ip };
    });
    app(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { headers });
    await res.text();
    return visto;
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

const HTTPS = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '203.0.113.9' };

test('proxy neste computador: X-Forwarded-Proto vale', async () => {
  expect(await pedir(HTTPS)).toEqual({ secure: true, ip: '203.0.113.9' });
});

test('sem o cabeçalho, não é seguro', async () => {
  expect((await pedir({})).secure).toBe(false);
});

test.each(['192.168.0.50', '10.0.0.2', '::ffff:192.168.0.50'])('vindo de %s, é ignorado', async (origem) => {
  expect(await pedir(HTTPS, origem)).toEqual({ secure: false, ip: origem });
});
