const { randomUUID } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarFotosLocais } = require('./fotosLocais');

let raiz;
let fotos;
beforeEach(() => {
  raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'fotos com espaço '));
  fotos = criarFotosLocais(path.join(raiz, 'banco'));
});
afterEach(() => fs.rmSync(raiz, { recursive: true, force: true }));

test('grava, lê e apaga; repetir o apagar não é erro, e nunca grava por cima', async () => {
  const caminho = `produtos/${randomUUID()}.jpg`;
  expect(await fotos.ler(caminho)).toBeNull();
  await fotos.gravar(caminho, Buffer.from('foto'));
  expect((await fotos.ler(caminho)).toString()).toBe('foto');
  await expect(fotos.gravar(caminho, Buffer.from('outra'))).rejects.toMatchObject({ code: 'EEXIST' });
  expect((await fotos.ler(caminho)).toString()).toBe('foto');
  await fotos.apagar(caminho);
  await fotos.apagar(caminho);
  expect(await fotos.ler(caminho)).toBeNull();
});

test('caminho fora do formato não chega ao disco', async () => {
  fs.writeFileSync(path.join(raiz, 'segredo.jpg'), 'x');
  const id = randomUUID();
  for (const caminho of [
    '../segredo.jpg', 'produtos/../../segredo.jpg', `produtos\\${id}.jpg`, `produtos/${id}.jpg/..`, `produtos/${id}.png`, `produtos/${id}.jpg\n`, `${id}.jpg`, '', undefined,
  ]) {
    expect(await fotos.ler(caminho)).toBeNull();
    await expect(fotos.gravar(caminho, Buffer.from('x'))).rejects.toThrow(TypeError);
    await expect(fotos.apagar(caminho)).rejects.toThrow(TypeError);
  }
  expect(fs.readdirSync(raiz)).toEqual(['segredo.jpg']);
});
