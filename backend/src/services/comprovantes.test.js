// A foto do comprovante pela API, com banco e disco de verdade: guardar, repetir, falhar no meio, e quem pode ver.
const { randomUUID } = require('crypto');
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, LOCAL, ligar } = require('../../tests/loginApoio');
const { bloco, montarJpeg } = require('../lib/jpegDeTeste');

let banco;
let sistema;
let combustivel;
let log;
const pessoas = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco);
  pessoas.admin = await sistema.admin();
  pessoas.tia = await sistema.dentro({ nome: 'Tia', telefone: '10900000004', papel: 'admin' });
  pessoas.ana = await sistema.dentro(FUNCIONARIO);
  pessoas.cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000011'));
  pessoas.ninguem = sistema.navegador();
  combustivel = (await sql("select id from categorias_financeiras where nome = 'Combustível'"))[0].id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
const pasta = () => path.join(sistema.pastaDeFotos, 'comprovantes');
const arquivos = () => (fs.existsSync(pasta()) ? fs.readdirSync(pasta()) : []);
beforeEach(async () => {
  await sql('truncate lancamentos');
  fs.rmSync(pasta(), { recursive: true, force: true });
  log = jest.spyOn(console, 'error').mockImplementation(() => {});
});
// Em nenhum caso sobra arquivo, nem lançamento apontando para o que não existe.
afterEach(async () => {
  sistema.app.locals.pool = banco.pool;
  sistema.app.locals.fotos = sistema.fotos;
  log.mockRestore();
  const usados = (await sql('select comprovante_path as p from lancamentos where comprovante_path is not null')).map(({ p }) => p);
  expect(arquivos().map((nome) => `comprovantes/${nome}`).sort()).toEqual(usados.sort());
});

const erroDe = ({ status, body }) => [status, body.error?.code];
async function lancar() {
  const corpo = { id: randomUUID(), tipo: 'despesa', categoriaId: combustivel, valorCentavos: 12000, data: '2026-01-10' };
  const res = await pessoas.admin.chamar('post', '/financeiro/lancamentos', corpo);
  expect(res.status).toBe(201);
  return res.body.data.lancamento;
}
const enviar = (id, foto = montarJpeg(), { quem = 'admin', tipo = 'image/jpeg', busca = '' } = {}) =>
  request(sistema.servidor).put(`/api/financeiro/lancamentos/${id}/comprovante${busca}`)
    .set({ ...LOCAL, 'Content-Type': tipo, ...(pessoas[quem].cookies.sessao && { Cookie: `sessao=${pessoas[quem].cookies.sessao}` }) }).serialize((x) => x).send(foto);
const anular = (id) => pessoas.admin.chamar('post', `/financeiro/lancamentos/${id}/anular`, { motivo: 'Valor errado' });
const ver = (quem, id) => pessoas[quem].chamar('get', `/fotos/comprovantes/${id}`);

test('guarda sem localização no disco e na resposta, sem mostrar o caminho, e o anulado continua abrindo', async () => {
  const lancamento = await lancar();
  expect(lancamento.temComprovante).toBe(false);
  expect(erroDe(await ver('admin', lancamento.id))).toEqual([404, 'FOTO_NAO_ENCONTRADA']);
  const comLocal = montarJpeg({ extras: [bloco(0xe1, 'Exif\0\0GPS-SEGREDO')], depois: 'GPS-SEGREDO' });
  const res = await enviar(lancamento.id, comLocal);
  expect([res.status, res.body.data]).toEqual([200, { lancamento: { ...lancamento, temComprovante: true }, repetido: false }]);
  expect(arquivos()).toHaveLength(1);
  expect(arquivos()[0]).not.toContain(lancamento.id);
  const guardada = fs.readFileSync(path.join(pasta(), arquivos()[0]));
  await anular(lancamento.id);
  const vista = await ver('tia', lancamento.id);
  expect([vista.status, vista.headers['content-type'], vista.headers['cache-control'], vista.headers['x-content-type-options']]).toEqual([200, 'image/jpeg', 'no-store', 'nosniff']);
  expect(vista.body).toEqual(guardada);
  expect(guardada.includes('SEGREDO')).toBe(false);
  for (const url of [`/financeiro/lancamentos/${lancamento.id}`, '/financeiro/lancamentos?mes=2026-01']) {
    const { text } = await pessoas.admin.chamar('get', url);
    expect(text).toContain('"temComprovante":true');
    expect(text).not.toMatch(/comprovantes\/|comprovantePath|\.jpg/);
  }
});

test('arquivo errado, grande demais ou de outro tipo é recusado, e nada muda; entre 1 e 3 MB passa', async () => {
  const { id } = await lancar();
  for (const [foto, opcoes, status, code] of [
    [Buffer.alloc(0), {}, 400, 'FOTO_INVALIDA'], [Buffer.from('nada'), {}, 400, 'FOTO_INVALIDA'], [montarJpeg({ largura: 1601 }), {}, 400, 'FOTO_INVALIDA'],
    [montarJpeg({ depois: Buffer.alloc(3 * 1024 * 1024) }), {}, 413, 'CORPO_GRANDE_DEMAIS'], [montarJpeg(), { tipo: 'image/png' }, 415, 'TIPO_NAO_SUPORTADO'],
    [montarJpeg(), { busca: '?x=1' }, 400, 'CAMPO_DESCONHECIDO'],
  ]) {
    expect(erroDe(await enviar(id, foto, opcoes))).toEqual([status, code]);
  }
  for (const errado of ['x', randomUUID()]) expect(erroDe(await enviar(errado))).toEqual([404, 'LANCAMENTO_NAO_ENCONTRADO']);
  expect(arquivos()).toEqual([]);
  expect((await enviar(id, montarJpeg({ largura: 1600, depois: Buffer.alloc(2 * 1024 * 1024) }))).status).toBe(200);
});

test('reenviar, também dez vezes ao mesmo tempo, deixa um arquivo só, e a primeira foto fica', async () => {
  const { id } = await lancar();
  const respostas = await Promise.all(Array.from({ length: 10 }, (_, i) => enviar(id, montarJpeg({ altura: 100 + i }), { quem: i % 2 ? 'tia' : 'admin' })));
  expect(respostas.map(({ status }) => status)).toEqual(Array(10).fill(200));
  expect(respostas.filter(({ body }) => !body.data.repetido)).toHaveLength(1);
  const antes = (await ver('admin', id)).body;
  expect((await enviar(id, montarJpeg({ altura: 50 }))).body.data).toMatchObject({ repetido: true, lancamento: { temComprovante: true } });
  expect((await ver('admin', id)).body).toEqual(antes);
  expect(arquivos()).toHaveLength(1);
});

test('lançamento anulado não recebe foto, nem quando é anulado ao mesmo tempo', async () => {
  const anulado = await lancar();
  await anular(anulado.id);
  expect(erroDe(await enviar(anulado.id))).toEqual([409, 'LANCAMENTO_ANULADO']);
  for (let i = 0; i < 20; i += 1) {
    const { id } = await lancar();
    const [foto] = await Promise.all([enviar(id), anular(id)]);
    const [linha] = await sql('select comprovante_path is not null as tem from lancamentos where id = $1', [id]);
    expect([200, 409]).toContain(foto.status);
    expect(linha.tem).toBe(foto.status === 200);
  }
});

// A conexão cai no `commit` da gravação, antes ou depois de o banco terminar.
test.each([['antes', false], ['depois', true]])('falha %s do commit: não sobra arquivo, não há foto quebrada, e reenviar dá certo', async (_nome, gravou) => {
  const { id } = await lancar();
  let quebrou = false;
  const pool = {
    query: (...args) => banco.pool.query(...args),
    async connect() {
      const db = await banco.pool.connect();
      let guardou = false;
      return new Proxy(db, {
        get(alvo, campo) {
          if (campo !== 'query') return typeof alvo[campo] === 'function' ? alvo[campo].bind(alvo) : alvo[campo];
          return async (texto, valores) => {
            if (/update lancamentos set comprovante_path/.test(texto)) guardou = true;
            if (texto === 'commit' && guardou && !quebrou) {
              quebrou = true;
              await alvo.query(gravou ? 'commit' : 'rollback');
              throw new Error('A conexão caiu.');
            }
            return alvo.query(texto, valores);
          };
        },
      });
    },
  };
  sistema.app.locals.pool = pool;
  expect((await enviar(id)).status).toBe(500);
  sistema.app.locals.pool = banco.pool;
  expect(quebrou).toBe(true);
  expect(arquivos()).toHaveLength(gravou ? 1 : 0);
  const denovo = await enviar(id);
  expect([denovo.status, denovo.body.data.repetido]).toEqual([200, gravou]);
  expect((await ver('admin', id)).status).toBe(200);
});

test('se o disco falha, o lançamento continua sem foto', async () => {
  const { id } = await lancar();
  sistema.app.locals.fotos = { ...sistema.fotos, gravar: async () => { throw new Error('Sem espaço.'); } };
  expect((await enviar(id)).status).toBe(500);
  expect(await sql('select comprovante_path from lancamentos')).toEqual([{ comprovante_path: null }]);
});

test('8: 401 sem login e 403 para funcionário e cliente, ao pôr e ao ver; nenhum endereço público devolve a foto', async () => {
  const { id } = await lancar();
  for (const [quem, status] of [['ninguem', 401], ['ana', 403], ['cliente', 403]]) expect([quem, (await enviar(id, montarJpeg(), { quem })).status]).toEqual([quem, status]);
  expect(arquivos()).toEqual([]);
  await enviar(id);
  for (const [quem, status] of [['ninguem', 401], ['ana', 403], ['cliente', 403]]) expect([quem, (await ver(quem, id)).status]).toEqual([quem, status]);
  for (const errado of ['x', randomUUID()]) expect(erroDe(await ver('admin', errado))).toEqual([404, 'FOTO_NAO_ENCONTRADA']);
  const [nome] = arquivos();
  for (const caminho of [nome, `..%2Fcomprovantes%2F${nome}`, `%2e%2e%2fcomprovantes%2f${nome}`]) expect((await pessoas.ninguem.chamar('get', `/fotos/produtos/${caminho}`)).status).toBe(404);
});
