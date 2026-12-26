// Fatia 1.1, critérios 17 a 20: o arquivo da foto. Se ela continua abrindo no navegador, quem confere é o e2e/produtos.spec.js.
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');
const request = require('supertest');
const { bloco, montarJpeg } = require('../src/lib/jpegDeTeste');
const { gerarLinkDoAdmin } = require('../src/services/conviteService');
const { criarBanco } = require('./bancoTemporario');
const { closedPort } = require('./helpers');
const { ADMIN, LOCAL, SENHA, ligar, tokenDe } = require('./loginApoio');

const RAIZ = path.join(__dirname, '..', '..');
const FOTOS = path.join(RAIZ, 'dados', 'fotos');

let banco;
let sistema;
let admin;
let produto;
let log;
beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco);
  admin = await sistema.admin();
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
let ultimo = 0;
beforeEach(async () => {
  log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const { unidades } = (await admin.chamar('get', '/unidades')).body.data;
  const res = await admin.chamar('post', '/produtos', { nome: `Produto ${(ultimo += 1)}`, disponivel: true, unidades: [{ unidadeId: unidades[0].id, principal: true }] });
  produto = res.body.data.produto;
});
afterEach(async () => {
  sistema.app.locals.fotos = sistema.fotos;
  sistema.app.locals.pool = banco.pool;
  log.mockRestore();
  await admin.chamar('delete', `/produtos/${produto.id}/foto`);
  expect(sistema.arquivosDeFoto()).toEqual([]);
});

const enviar = (bytes, headers = {}) =>
  request(sistema.servidor).put(`/api/produtos/${produto.id}/foto`)
    .set({ ...LOCAL, 'Content-Type': 'image/jpeg', Cookie: `sessao=${admin.cookies.sessao}`, ...headers }).serialize((x) => x).send(bytes);
const tirar = () => admin.chamar('delete', `/produtos/${produto.id}/foto`);
const urlAtual = async () => (await admin.chamar('get', `/produtos/${produto.id}`)).body.data.produto.fotoUrl;
const nomeDe = (url) => url.split('/').at(-1);

// Pedido cru: o cliente comum arruma `..` antes de enviar.
function cru(caminho, { method = 'GET', headers = {}, corpo = [] } = {}) {
  const { port } = sistema.servidor.address();
  return new Promise((resolve, reject) => {
    const req = http.request({ port, host: '127.0.0.1', path: caminho, method, headers: { ...LOCAL, ...headers } }, (res) => {
      const partes = [];
      res.on('data', (p) => partes.push(p)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, texto: Buffer.concat(partes).toString('latin1') }));
    });
    req.on('error', reject);
    for (const parte of corpo) req.write(parte);
    req.end();
  });
}

test('17: arquivo falso, grande ou compactado é recusado, e a foto antiga continua', async () => {
  const antiga = nomeDe((await enviar(montarJpeg())).body.data.produto.fotoUrl);
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.alloc(500)]);
  const casos = [
    ['PNG', png, {}, 400, 'FOTO_INVALIDA'],
    ['HTML renomeado', Buffer.from('<html><script>alert(1)</script></html>'), {}, 400, 'FOTO_INVALIDA'],
    ['HTML depois de FFD8', Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from('<script>alert(1)</script>')]), {}, 400, 'FOTO_INVALIDA'],
    ['cortado', montarJpeg().subarray(0, 60), {}, 400, 'FOTO_INVALIDA'],
    ['vazio', Buffer.alloc(0), {}, 400, 'FOTO_INVALIDA'],
    ['1601 px', montarJpeg({ largura: 1601 }), {}, 400, 'FOTO_INVALIDA'],
    ['65535 px', montarJpeg({ largura: 65535, altura: 65535 }), {}, 400, 'FOTO_INVALIDA'],
    ['1 MB e 1 byte', Buffer.concat([montarJpeg(), Buffer.alloc(1024 * 1024 + 1 - montarJpeg().length)]), {}, 413, 'CORPO_GRANDE_DEMAIS'],
    ['pequeno que vira 50 MB', zlib.gzipSync(Buffer.alloc(50 * 1024 * 1024)), { 'Content-Encoding': 'gzip' }, 413, 'CORPO_GRANDE_DEMAIS'],
    ['tipo PNG', montarJpeg(), { 'Content-Type': 'image/png' }, 415, 'TIPO_NAO_SUPORTADO'],
    ['tipo HTML', montarJpeg(), { 'Content-Type': 'text/html' }, 415, 'TIPO_NAO_SUPORTADO'],
    ['formulário', montarJpeg(), { 'Content-Type': 'multipart/form-data; boundary=x' }, 415, 'TIPO_NAO_SUPORTADO'],
  ];
  for (const [nome, bytes, headers, ...esperado] of casos) {
    const res = await enviar(bytes, headers);
    expect([nome, res.status, res.body.error.code]).toEqual([nome, ...esperado]);
  }
  // Sem dizer o tamanho no começo, o limite vale igual.
  const semTamanho = await cru(`/api/produtos/${produto.id}/foto`, {
    method: 'PUT', headers: { 'Content-Type': 'image/jpeg', 'Transfer-Encoding': 'chunked', Cookie: `sessao=${admin.cookies.sessao}` }, corpo: Array(20).fill(Buffer.alloc(64 * 1024)),
  });
  expect(semTamanho.status).toBe(413);
  expect(sistema.arquivosDeFoto()).toEqual([antiga]);
  expect(nomeDe(await urlAtual())).toBe(antiga);
  // Exatamente 1 MB e exatamente 1600 px passam.
  const noLimite = montarJpeg({ largura: 1600, altura: 1600 });
  expect((await enviar(Buffer.concat([noLimite, Buffer.alloc(1024 * 1024 - noLimite.length)]))).status).toBe(200);
});

test('16: localização, modelo, comentário, miniatura e sobra não chegam ao disco', async () => {
  const jfif = Buffer.concat([Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\x02\x02', 'latin1'), Buffer.from('MINIATURA123')]);
  const foto = montarJpeg({ extras: [bloco(0xe1, 'Exif\0\0GPS MODELO'), bloco(0xfe, 'COMENTARIO'), bloco(0xed, 'Photoshop IPTC')], depois: '<?php SOBRA' });
  const suja = Buffer.concat([foto.subarray(0, 2), bloco(0xe0, jfif), foto.subarray(20)]);
  const { fotoUrl } = (await enviar(suja)).body.data.produto;
  const guardada = fs.readFileSync(path.join(sistema.pastaDeFotos, 'produtos', nomeDe(fotoUrl)));
  expect(guardada).toEqual(montarJpeg());
  expect(guardada.toString('latin1')).not.toMatch(/GPS|MODELO|COMENTARIO|MINIATURA|IPTC|SOBRA/);
});

test('18: falha ao gravar o arquivo ou ao tirar a foto não deixa sobra nem perde a antiga', async () => {
  const antiga = nomeDe((await enviar(montarJpeg())).body.data.produto.fotoUrl);
  // Disco cheio.
  sistema.app.locals.fotos = { ...sistema.fotos, gravar: () => Promise.reject(Object.assign(new Error('sem espaço'), { code: 'ENOSPC' })) };
  const cheio = await enviar(montarJpeg());
  expect([cheio.status, cheio.body.error]).toEqual([500, { code: 'ERRO_INTERNO', message: 'Algo deu errado. Tente de novo.' }]);
  sistema.app.locals.fotos = sistema.fotos;
  // O banco falha ao tirar: a foto continua no produto e na pasta.
  await banco.pool.query("create function falhar() returns trigger language plpgsql as $$ begin raise exception 'x'; end $$; create trigger falhar before update of foto_path on produtos for each row execute function falhar()");
  try {
    expect((await tirar()).status).toBe(500);
    expect((await enviar(montarJpeg())).status).toBe(500);
  } finally {
    await banco.pool.query('drop trigger falhar on produtos; drop function falhar()');
  }
  expect(sistema.arquivosDeFoto()).toEqual([antiga]);
  expect(nomeDe(await urlAtual())).toBe(antiga);

  // Falha ao apagar o arquivo: a foto sai do produto, e a resposta é de sucesso.
  sistema.app.locals.fotos = { ...sistema.fotos, apagar: () => Promise.reject(new Error('arquivo em uso')) };
  const res = await tirar();
  expect([res.status, res.body.data.produto.fotoUrl]).toEqual([200, null]);
  expect(sistema.arquivosDeFoto()).toEqual([antiga]);
  await sistema.fotos.apagar(`produtos/${antiga}`);
});

test('18: enviar e tirar ao mesmo tempo nunca deixa arquivo sobrando nem foto quebrada', async () => {
  for (let i = 0; i < 6; i += 1) {
    const respostas = await Promise.all([enviar(montarJpeg()), tirar(), enviar(montarJpeg()), tirar(), enviar(montarJpeg())]);
    expect(respostas.map((r) => r.status)).toEqual(Array(5).fill(200));
    const url = await urlAtual();
    expect(sistema.arquivosDeFoto()).toEqual(url ? [nomeDe(url)] : []);
  }
});

test('19: endereço que tenta sair da pasta dá 404 sem cache; o certo tem tipo, nosniff e cache', async () => {
  const { fotoUrl } = (await enviar(montarJpeg())).body.data.produto;
  fs.writeFileSync(path.join(sistema.pastaDeFotos, 'segredo.jpg'), 'SEGREDO');
  const nome = nomeDe(fotoUrl);
  for (const fim of [
    '../segredo.jpg', '..', '.', '', '%2e%2e%2fsegredo.jpg', '..%2fsegredo.jpg', '..\\segredo.jpg', '..%5csegredo.jpg', '%2e%2e/segredo.jpg', `${nome}%00`, `${nome}%0a`, `${nome}/`.replace('.jpg/', '.JPG'),
    nome.toUpperCase(), nome.replace('.jpg', ''), `${nome}/..%2f..%2fsegredo.jpg`, '....//segredo.jpg', 'C:%5cWindows%5cwin.ini',
  ]) {
    const res = await cru(`/api/fotos/produtos/${fim}`);
    expect([fim, res.status, res.headers['cache-control']]).toEqual([fim, 404, 'no-store']);
    expect(res.texto).not.toContain('SEGREDO');
  }
  const certa = await cru(fotoUrl);
  expect(certa.headers).toMatchObject({ 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=31536000, immutable' });
  expect(certa.headers['set-cookie']).toBeUndefined();
  fs.rmSync(path.join(sistema.pastaDeFotos, 'segredo.jpg'));
  // Arquivo apagado da pasta: 404, e o produto continua abrindo.
  fs.rmSync(path.join(sistema.pastaDeFotos, 'produtos', nome));
  expect((await cru(fotoUrl)).status).toBe(404);
  expect(await urlAtual()).toBe(fotoUrl);
});

test('20: o servidor de verdade guarda em dados/fotos/<banco>, fora do Git, sem tocar nas fotos do desenvolvimento', async () => {
  const listar = () => (fs.existsSync(path.join(FOTOS, 'pedidos')) ? fs.readdirSync(path.join(FOTOS, 'pedidos'), { recursive: true }).sort() : null);
  const antes = listar();
  const pasta = path.join(FOTOS, banco.nome);
  const porta = await closedPort();
  const base = `http://127.0.0.1:${porta}`;
  const filho = spawn(process.execPath, ['server.js'], {
    cwd: path.join(RAIZ, 'backend'), env: { ...process.env, NODE_ENV: 'test', PGDATABASE: banco.nome, HOST: '127.0.0.1', PORT: String(porta) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const fim = new Promise((resolve) => filho.on('close', resolve));
  try {
    await new Promise((resolve, reject) => {
      filho.stdout.on('data', (t) => String(t).includes('Sistema no ar') && resolve());
      filho.on('close', () => reject(new Error('o servidor não iniciou')));
    });
    const chamar = (metodo, url, body, headers) => fetch(`${base}/api${url}`, { method: metodo, headers: { Origin: base, ...headers }, body });
    const link = await gerarLinkDoAdmin(sistema.contexto, { telefone: ADMIN.telefone });
    const entrada = await chamar('POST', '/convites/usar', JSON.stringify({ token: tokenDe(link), senha: SENHA }), { 'Content-Type': 'application/json' });
    const Cookie = /sessao=[^;]+/.exec(entrada.headers.get('set-cookie'))[0];
    const { data } = await (await chamar('PUT', `/produtos/${produto.id}/foto`, montarJpeg(), { 'Content-Type': 'image/jpeg', Cookie })).json();
    const arquivo = path.join(pasta, 'produtos', nomeDe(data.produto.fotoUrl));
    expect(fs.existsSync(arquivo)).toBe(true);
    expect(execFileSync('git', ['check-ignore', arquivo], { cwd: RAIZ, encoding: 'utf8' }).trim()).not.toBe('');
    expect(Buffer.from(await (await fetch(base + data.produto.fotoUrl)).arrayBuffer())).toEqual(montarJpeg());
    expect((await chamar('DELETE', `/produtos/${produto.id}/foto`, undefined, { Cookie })).status).toBe(200);
    expect(fs.existsSync(arquivo)).toBe(false);
    // A sessão daqui caiu com o link novo.
    admin.cookies.sessao = Cookie.split('=')[1];
  } finally {
    filho.kill();
    await fim;
    fs.rmSync(pasta, { recursive: true, force: true });
  }
  expect(listar()).toEqual(antes);
});
