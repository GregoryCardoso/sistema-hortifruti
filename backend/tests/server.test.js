const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const { closedPort } = require('./helpers');

const SERVER = path.join(__dirname, '..', 'server.js');
const SENHA = 'senhaQueNaoPodeAparecer';
const filhos = [];

// O Windows não entrega SIGTERM a outro processo. A mensagem faz o próprio servidor recebê-lo.
const CODIGO = `process.on('message', (sinal) => process.emit(sinal)); require(${JSON.stringify(SERVER)});`;

function ligar(env) {
  const filho = spawn(process.execPath, ['-e', CODIGO], {
    env: { ...process.env, HOST: '127.0.0.1', ...env },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  filhos.push(filho);
  filho.saida = '';
  for (const fluxo of [filho.stdout, filho.stderr]) {
    fluxo.setEncoding('utf8').on('data', (texto) => {
      filho.saida += texto;
      filho.emit('saida');
    });
  }
  filho.fim = new Promise((resolve) => filho.on('close', resolve));
  return filho;
}

function esperar(filho, texto) {
  return new Promise((resolve, reject) => {
    const conferir = () => filho.saida.includes(texto) && resolve();
    filho.on('saida', conferir);
    filho.on('close', () => reject(new Error(`O servidor parou antes de "${texto}": ${filho.saida}`)));
    conferir();
  });
}

afterEach(async () => {
  for (const filho of filhos.splice(0)) {
    filho.kill();
    await filho.fim;
  }
});

test.each(['PGHOST', 'PGUSER', 'PGPASSWORD', 'PGDATABASE'])('sem %s não inicia e diz qual falta', async (nome) => {
  const filho = ligar({ PORT: String(await closedPort()), PGPASSWORD: SENHA, [nome]: '' });
  expect(await filho.fim).toBe(1);
  expect(filho.saida).toContain(`Falta a variável ${nome}.`);
  expect(filho.saida).not.toContain(SENHA);
  expect(filho.saida).not.toMatch(/\bat .+:\d+:\d+/);
});

test('com NODE_ENV=test e outro banco, não inicia', async () => {
  const filho = ligar({ PORT: String(await closedPort()), NODE_ENV: 'test', PGDATABASE: 'pedidos' });
  expect(await filho.fim).toBe(1);
  expect(filho.saida).toContain('PGDATABASE');
});

test('banco fora do ar: inicia, avisa, responde 503 e continua de pé', async () => {
  const port = await closedPort();
  const filho = ligar({ PORT: String(port), PGHOST: '127.0.0.1', PGPORT: String(await closedPort()), PGPASSWORD: SENHA });
  await esperar(filho, 'npm run banco');
  for (let i = 0; i < 2; i += 1) {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('BANCO_INDISPONIVEL');
  }
  expect(filho.exitCode).toBeNull();
  expect(filho.saida).not.toContain(SENHA);
});

test('porta ocupada: explica em português e sai com código 1', async () => {
  const ocupada = http.createServer();
  await new Promise((resolve) => ocupada.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = ocupada.address();
    const filho = ligar({ PORT: String(port) });
    expect(await filho.fim).toBe(1);
    expect(filho.saida).toContain(`A porta ${port} já está em uso`);
  } finally {
    await new Promise((resolve) => ocupada.close(resolve));
  }
});

test.each(['SIGINT', 'SIGTERM'])('%s desliga com código 0 em até 2 s, mesmo com conexão aberta', async (sinal) => {
  const port = await closedPort();
  const filho = ligar({ PORT: String(port) });
  await esperar(filho, 'Sistema no ar');
  await (await fetch(`http://127.0.0.1:${port}/api/health`)).text();
  const inicio = Date.now();
  filho.send(sinal);
  expect(await filho.fim).toBe(0);
  expect(Date.now() - inicio).toBeLessThan(2500);
});
