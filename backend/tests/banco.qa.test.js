// Critérios 3, 6 e 11 da fatia 0.2.
const { randomBytes, randomUUID } = require('crypto');
const { Pool } = require('pg');
const env = require('../src/config/env');
const { createClient, createPool } = require('../src/config/database');
const { migrar, migrarBanco } = require('../src/config/migrar');
const { MIGRATIONS } = require('../src/config/migrations');
const { escrever, lerComo } = require('../src/config/transacao');
const { criarBanco } = require('./bancoTemporario');

const TODAS = MIGRATIONS.map((m) => m.version);
const abertos = [];
async function novoBanco(opcoes) {
  const banco = await criarBanco(opcoes);
  abertos.push(banco);
  return banco;
}
afterEach(async () => {
  for (const banco of abertos.splice(0)) await banco.apagar();
});

describe('6: dono sem superusuário', () => {
  const PREFIXO = 'qa_dono_';
  let dono;
  let senha;

  async function apagarPapel(nome) {
    await comoAdmin((db) => db.query(`drop role if exists "${nome}"`));
  }
  async function comoAdmin(fn) {
    const db = createClient(env.db);
    await db.connect();
    try {
      return await fn(db);
    } finally {
      await db.end();
    }
  }

  beforeEach(async () => {
    senha = randomBytes(16).toString('hex');
    dono = `${PREFIXO}${Date.now()}_${randomBytes(4).toString('hex')}`;
    await comoAdmin((db) => db.query(`create role "${dono}" login password '${senha}' nosuperuser nobypassrls nocreaterole`));
  });
  afterEach(async () => {
    // O papel só sai depois do banco de que ele é dono.
    for (const banco of abertos.splice(0)) await banco.apagar();
    await apagarPapel(dono);
    // Sobra de execução interrompida: só os antigos, porque outra execução pode estar em andamento.
    const { rows } = await comoAdmin((db) => db.query('select rolname from pg_roles where starts_with(rolname, $1)', [PREFIXO]));
    for (const { rolname } of rows) {
      const idade = Date.now() - Number(rolname.slice(PREFIXO.length).split('_')[0]);
      if (idade > 60 * 60 * 1000) await apagarPapel(rolname).catch(() => {});
    }
  });

  test('sem permissão sobre app_leitura, diz o que fazer; seguindo a mensagem, migra, escreve e lê com RLS', async () => {
    const banco = await novoBanco({ migrar: false });
    await comoAdmin((db) => db.query(`alter database "${banco.nome}" owner to "${dono}"`));
    const config = { ...env.db, user: dono, password: senha, database: banco.nome };

    const erro = await migrarBanco(config).catch((err) => err);
    expect(erro.message).toContain('A migração 1 (papel_leitura) falhou');
    expect(erro.message).not.toContain(senha);
    const comando = /para rodar uma vez: (.+;)$/.exec(erro.message)[1];
    expect(comando).toBe(`grant app_leitura to ${dono} with inherit false, set true;`);

    await comoAdmin((db) => db.query(comando));
    expect((await migrarBanco(config)).aplicadas).toEqual(TODAS);

    const pool = createPool(config);
    try {
      expect((await pool.query('select rolsuper, rolbypassrls from pg_roles where rolname = current_user')).rows).toEqual([
        { rolsuper: false, rolbypassrls: false },
      ]);
      const [a, b] = [randomUUID(), randomUUID()];
      const usuario = randomUUID();
      await escrever(pool, async (db) => {
        await db.query("insert into clientes (id, nome, telefone) values ($1, 'A', '1'), ($2, 'B', '2')", [a, b]);
        await db.query("insert into perfis (id, nome, telefone, papel, cliente_id) values ($1, 'A', '1', 'cliente', $2)", [usuario, a]);
      });
      expect((await pool.query('select 1 from clientes')).rowCount).toBe(2);
      expect((await lerComo(pool, usuario, (db) => db.query('select id from clientes'))).rows).toEqual([{ id: a }]);
      expect((await lerComo(pool, randomUUID(), (db) => db.query('select id from clientes'))).rows).toEqual([]);
      await expect(lerComo(pool, usuario, (db) => db.query('select 1 from credenciais'))).rejects.toMatchObject({ code: '42501' });
    } finally {
      await pool.end();
    }
  });
});

test('3: migrações simultâneas em quatro bancos terminam sem erro', async () => {
  const bancos = [];
  for (let i = 0; i < 4; i += 1) bancos.push(await novoBanco({ migrar: false }));
  const resultados = await Promise.all(
    bancos.map(async ({ nome }) => {
      const db = createClient({ ...env.db, database: nome });
      await db.connect();
      try {
        return (await migrar(db)).aplicadas;
      } finally {
        await db.end();
      }
    })
  );
  expect(resultados).toEqual(Array(4).fill(TODAS));
});

describe('11: a conexão volta limpa e as leituras não se misturam', () => {
  const QUEM = "select current_user as papel, session_user as sessao, nullif(current_setting('app.usuario_id', true), '') as usuario, pg_backend_pid() as pid";
  let banco;
  let usuarios;
  beforeEach(async () => {
    banco = await novoBanco();
    usuarios = [];
    for (let i = 0; i < 8; i += 1) {
      const [cliente, usuario] = [randomUUID(), randomUUID()];
      await banco.pool.query('insert into clientes (id, nome, telefone) values ($1, $2, $2)', [cliente, `c${i}`]);
      await banco.pool.query("insert into perfis (id, nome, telefone, papel, cliente_id) values ($1, $2, $2, 'cliente', $3)", [usuario, `u${i}`, cliente]);
      usuarios.push({ usuario, cliente });
    }
  });

  // Lê, espera um pouco e lê de novo, para dar chance de outra leitura se intrometer.
  const lerDuasVezes = ({ usuario }) => async (db) => {
    const clientes = async () => (await db.query('select id from clientes')).rows.map((r) => r.id);
    const antes = await clientes();
    await db.query('select pg_sleep($1)', [Math.random() * 0.02]);
    const { rows } = await db.query(QUEM);
    return { antes, depois: await clientes(), papel: rows[0].papel, usuario: rows[0].usuario, esperado: usuario };
  };
  async function conferirMistura(pool, vezes) {
    const trabalhos = Array.from({ length: vezes }, (_, i) => {
      const quem = usuarios[i % usuarios.length];
      // No meio das leituras, escritas com o papel dono e leituras que falham.
      if (i % 5 === 3) return escrever(pool, async (db) => ({ ...(await db.query(QUEM)).rows[0], total: (await db.query('select 1 from clientes')).rowCount }));
      if (i % 5 === 4) return lerComo(pool, quem.usuario, (db) => db.query('select 1/0')).catch((err) => err.code);
      return lerComo(pool, quem.usuario, lerDuasVezes(quem));
    });
    const resultados = await Promise.all(trabalhos);
    const dono = env.db.user;
    resultados.forEach((r, i) => {
      const { usuario, cliente } = usuarios[i % usuarios.length];
      if (i % 5 === 3) expect(r).toMatchObject({ papel: dono, usuario: null, total: 8 });
      else if (i % 5 === 4) expect(r).toBe('22012');
      else expect(r).toEqual({ antes: [cliente], depois: [cliente], papel: 'app_leitura', usuario, esperado: usuario });
    });
  }

  test('usuários diferentes ao mesmo tempo, em várias conexões', async () => {
    await conferirMistura(banco.pool, 200);
    expect(banco.pool.totalCount).toBeGreaterThan(1);
  });

  test('usuários diferentes, todos na mesma conexão, que volta limpa depois de sucesso e de erro', async () => {
    const pool = new Pool({ ...env.db, database: banco.nome, max: 1 });
    try {
      const antes = (await pool.query(QUEM)).rows[0];
      await conferirMistura(pool, 60);
      expect((await pool.query(QUEM)).rows).toEqual([antes]);

      await expect(lerComo(pool, usuarios[0].usuario, () => Promise.reject(new Error('x')))).rejects.toThrow('x');
      expect((await pool.query(QUEM)).rows).toEqual([antes]);
      expect((await pool.query('select 1 from clientes')).rowCount).toBe(8);
      expect(antes).toMatchObject({ papel: env.db.user, sessao: env.db.user, usuario: null });
    } finally {
      await pool.end();
    }
  });
});
