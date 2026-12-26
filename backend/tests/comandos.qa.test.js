// Critérios 9, 13, 27 e 28 da fatia 0.2: servidor, comandos e conversões, em processos de verdade.
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const { migracoesPendentes } = require('../src/config/migrar');
const { MIGRATIONS } = require('../src/config/migrations');
const { paraCentavos, paraNumeric } = require('../src/models/modelHelpers');
const { criarBanco } = require('./bancoTemporario');
const { closedPort } = require('./helpers');

const ULTIMA = MIGRATIONS.length;
const BACKEND = path.join(__dirname, '..');

const abertos = [];
async function novoBanco(opcoes) {
  const banco = await criarBanco(opcoes);
  abertos.push(banco);
  return banco;
}
afterEach(async () => {
  for (const banco of abertos.splice(0)) await banco.apagar();
});

const tabelas = async (pool) => (await pool.query("select count(*)::int as n from pg_class where relnamespace = 'public'::regnamespace")).rows[0].n;

describe('9: servidor e comandos', () => {
  const ambiente = (nome, extra) => ({ ...process.env, NODE_ENV: 'test', PGDATABASE: nome, HOST: '127.0.0.1', ...extra });

  // Liga o servidor de verdade, espera a API responder e o texto pedido, e desliga.
  // Sem texto, espera só um pouco, para um aviso errado ter tempo de aparecer.
  async function ligarServidor(nome, texto) {
    const porta = await closedPort();
    const filho = spawn(process.execPath, ['server.js'], { cwd: BACKEND, env: ambiente(nome, { PORT: String(porta) }) });
    let saida = '';
    filho.stdout.setEncoding('utf8').on('data', (t) => (saida += t));
    filho.stderr.setEncoding('utf8').on('data', (t) => (saida += t));
    const fim = new Promise((resolve) => filho.on('close', resolve));
    const esperar = async (trecho) => {
      const limite = Date.now() + 10000;
      while (!saida.includes(trecho)) {
        if (filho.exitCode !== null || Date.now() > limite) throw new Error(`O servidor não mostrou "${trecho}": ${saida}`);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    };
    try {
      await esperar('Sistema no ar');
      const { status } = await fetch(`http://127.0.0.1:${porta}/api/health`);
      if (texto) await esperar(texto);
      else await new Promise((resolve) => setTimeout(resolve, 700));
      return { status, saida, vivo: filho.exitCode === null };
    } finally {
      filho.kill();
      await fim;
    }
  }

  const AVISO = 'Aviso: Há migrações pendentes. Rode "npm run migrar".';

  test('com migração pendente, inicia, avisa e não altera o banco', async () => {
    const banco = await novoBanco({ migrar: false });
    const { status, vivo } = await ligarServidor(banco.nome, AVISO);
    expect({ status, vivo }).toEqual({ status: 200, vivo: true });
    expect(await tabelas(banco.pool)).toBe(0);
  });

  test('com só a última pendente, também avisa e não aplica', async () => {
    const banco = await novoBanco();
    await banco.pool.query('delete from migracoes where versao = $1', [ULTIMA]);
    await ligarServidor(banco.nome, AVISO);
    expect(await migracoesPendentes(banco.pool)).toEqual([ULTIMA]);
  });

  test('28: com tudo aplicado, não avisa, e nem o servidor nem a migração criam dados de exemplo', async () => {
    const banco = await novoBanco();
    const { status, saida } = await ligarServidor(banco.nome);
    expect(status).toBe(200);
    expect(saida).not.toContain('Aviso');
    const { rows } = await banco.pool.query('select (select count(*) from clientes) + (select count(*) from perfis) + (select count(*) from produtos) as n');
    expect(rows).toEqual([{ n: '0' }]);
    const { scripts } = require('../../package.json');
    expect(Object.keys(scripts).filter((nome) => /exemplo/.test(scripts[nome]))).toEqual(['exemplo']);
    const backend = require('../package.json').scripts;
    expect(Object.keys(backend).filter((nome) => /exemplo/.test(backend[nome]))).toEqual(['exemplo']);
  });

  const rodar = (script, nome, extra) =>
    spawnSync(process.execPath, [path.join('scripts', script)], { cwd: BACKEND, env: ambiente(nome, extra), encoding: 'utf8' });

  test('migrar.js mostra o banco e as versões; repetido, não aplica nada', async () => {
    const banco = await novoBanco({ migrar: false });
    const primeira = rodar('migrar.js', banco.nome);
    expect([primeira.status, primeira.stdout.trim()]).toEqual([0, `Banco ${banco.nome}: migrações aplicadas: ${MIGRATIONS.map((m) => m.version).join(', ')}. Versão atual: ${ULTIMA}.`]);
    const segunda = rodar('migrar.js', banco.nome);
    expect([segunda.status, segunda.stdout.trim()]).toEqual([0, `Banco ${banco.nome}: nada a migrar. Versão atual: ${ULTIMA}.`]);
  });

  test('migrar.js com o banco fora do ar: explica, sai com 1 e não mostra a senha', async () => {
    const { status, stdout, stderr } = rodar('migrar.js', 'pedidos_teste', { PGPORT: String(await closedPort()), PGPASSWORD: 'senhaSecretaDeTeste' });
    expect(status).toBe(1);
    expect(stderr).toMatch(/^Não foi possível migrar\. .*npm run banco/);
    expect(stdout + stderr).not.toMatch(/senhaSecretaDeTeste|\bat .+:\d+:\d+/);
  });

  test('27: exemplo.js em produção sai com 1 e não grava nada', async () => {
    const banco = await novoBanco();
    const { status, stderr } = rodar('exemplo.js', banco.nome, { NODE_ENV: 'production' });
    expect([status, stderr.trim()]).toEqual([1, 'Não foi possível criar os dados de exemplo. Este comando não roda em produção.']);
    expect((await banco.pool.query('select 1 from clientes')).rowCount).toBe(0);
  });
});

describe('13: dinheiro e data', () => {
  test('dinheiro vai e volta do banco sem perda', async () => {
    const { pool } = await novoBanco({ migrar: false });
    for (const texto of ['1234567.89', '0', '0.10', '-12.34', '-0.01', '9999999999.99']) {
      const centavos = paraCentavos(texto);
      const { rows } = await pool.query('select $1::numeric(12,2) as valor, $1::numeric(12,2) = $2::numeric as igual', [paraNumeric(centavos), texto]);
      expect([texto, rows[0].igual, paraCentavos(rows[0].valor)]).toEqual([texto, true, centavos]);
    }
  });

  test.each([
    ['Pacific/Kiritimati', -840],
    ['Pacific/Pago_Pago', 660],
    ['America/Sao_Paulo', 180],
  ])('date volta igual com o Node no fuso %s', async (fuso, minutos) => {
    const { nome } = await novoBanco();
    // Roda em outro processo, porque o fuso do Node é do processo inteiro.
    const codigo = `
      const env = require('./src/config/env');
      const pool = require('./src/config/database').createPool(env.db);
      (async () => {
        const datas = ['2026-01-01', '2026-12-31', '2028-02-29'];
        const { rows: [v] } = await pool.query("insert into perfis (nome, telefone, papel) values ('x', 'x', 'admin') returning id");
        for (const d of datas) await pool.query('insert into vendas_pedra (id, data, valor_pix, vendido_por) values (gen_random_uuid(), $1, 1, $2)', [d, v.id]);
        const { rows } = await pool.query('select data, data::text as texto from vendas_pedra order by data');
        console.log(JSON.stringify({ minutos: new Date(2026, 0, 1).getTimezoneOffset(), rows }));
        await pool.end();
      })();`;
    const { stdout, stderr } = spawnSync(process.execPath, ['-e', codigo], {
      cwd: BACKEND, env: { ...process.env, TZ: fuso, NODE_ENV: 'test', PGDATABASE: nome }, encoding: 'utf8',
    });
    expect(stderr).toBe('');
    expect(JSON.parse(stdout)).toEqual({
      minutos,
      rows: ['2026-01-01', '2026-12-31', '2028-02-29'].map((d) => ({ data: d, texto: d })),
    });
  });
});
