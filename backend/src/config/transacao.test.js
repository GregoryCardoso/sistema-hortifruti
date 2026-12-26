const { randomUUID } = require('crypto');
const { escrever, lerComo } = require('./transacao');
const { criarBanco } = require('../../tests/bancoTemporario');

let banco;
let pool;
beforeAll(async () => {
  banco = await criarBanco();
  pool = banco.pool;
});
afterAll(() => banco.apagar());

const criarUnidade = (db, nome) => db.query('insert into unidades (nome) values ($1)', [nome]);
const contar = async (nome) => (await pool.query('select 1 from unidades where nome = $1', [nome])).rowCount;

test('escrever grava e devolve o resultado da função', async () => {
  await expect(escrever(pool, async (db) => (await criarUnidade(db, 'A')).rowCount)).resolves.toBe(1);
  expect(await contar('A')).toBe(1);
});

test('erro desfaz tudo e sobe igual', async () => {
  const erro = new Error('falhou');
  await expect(
    escrever(pool, async (db) => {
      await criarUnidade(db, 'B');
      throw erro;
    })
  ).rejects.toBe(erro);
  expect(await contar('B')).toBe(0);
});

test('erro do banco engolido pela função também falha', async () => {
  const engolir = async (db) => {
    await criarUnidade(db, 'C');
    await db.query('select 1/0').catch(() => {});
    return 'ok';
  };
  await expect(escrever(pool, engolir)).rejects.toThrow('nada foi salvo');
  expect(await contar('C')).toBe(0);
});

test('conexão perdida no meio: o erro sobe, a conexão é descartada e o pool continua', async () => {
  let pid;
  await expect(
    escrever(pool, async (db) => {
      pid = (await db.query('select pg_backend_pid() as pid')).rows[0].pid;
      await pool.query('select pg_terminate_backend($1)', [pid]);
      await db.query('select 1');
    })
  ).rejects.toThrow();
  expect((await pool.query('select pg_backend_pid() as pid')).rows[0].pid).not.toBe(pid);
});

test('se o rollback falhar, a conexão não volta ao pool', async () => {
  const defeito = new Error('rollback falhou');
  const erro = new Error('original');
  const db = {
    on: jest.fn(),
    off: jest.fn(),
    release: jest.fn(),
    query: jest.fn(async (sql) => {
      if (sql === 'rollback') throw defeito;
    }),
  };
  await expect(escrever({ connect: async () => db }, () => Promise.reject(erro))).rejects.toBe(erro);
  expect(db.release).toHaveBeenCalledWith(defeito);
});

test('lerComo usa app_leitura e o usuário, recusa escrita e devolve a conexão limpa', async () => {
  const id = randomUUID();
  const quem = `select current_user as papel, nullif(current_setting('app.usuario_id', true), '') as usuario`;
  const dono = (await pool.query(quem)).rows[0];
  expect(dono.usuario).toBeNull();
  expect((await lerComo(pool, id, (db) => db.query(quem))).rows).toEqual([{ papel: 'app_leitura', usuario: id }]);
  await expect(lerComo(pool, id, (db) => criarUnidade(db, 'D'))).rejects.toMatchObject({ code: '25006' });
  expect((await pool.query(quem)).rows).toEqual([dono]);
});

test.each([undefined, null, '', 'abc', 123, `${randomUUID()}'`])('lerComo recusa o usuário %p sem usar o banco', async (id) => {
  const semBanco = { connect: jest.fn() };
  await expect(lerComo(semBanco, id, jest.fn())).rejects.toThrow(TypeError);
  expect(semBanco.connect).not.toHaveBeenCalled();
});
