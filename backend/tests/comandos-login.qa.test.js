// Critérios 24 a 26 da fatia 0.3: os comandos em processos de verdade, em banco temporário.
const { execFile, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const env = require('../src/config/env');
const { criarBanco } = require('./bancoTemporario');
const { closedPort } = require('./helpers');
const { ADMIN, SENHA, ligar, tokenDe } = require('./loginApoio');

const BACKEND = path.join(__dirname, '..');
const AVISO = 'Se você abre o sistema em outro endereço, troque o começo do link. Com npm run dev, use a porta 3000.';
const LINK = /^\s*http:\/\/localhost:3777(\/convite\/#[\w-]{43})$/gm;

let banco;
let sistema;
beforeAll(async () => {
  banco = await criarBanco();
  // Os comandos usam o relógio do computador.
  sistema = await ligar(banco, { get agora() { return Date.now(); } });
});
afterAll(async () => {
  await sistema.desligar();
  await banco.apagar();
});
beforeEach(() => banco.pool.query('truncate clientes, perfis, produtos, unidades cascade'));

function rodar(script, args = [], extra = {}) {
  const ambiente = { ...process.env, NODE_ENV: 'test', PGDATABASE: banco.nome, PORT: '3777', ...extra };
  return new Promise((resolve) => {
    execFile(process.execPath, [path.join('scripts', script), ...args], { cwd: BACKEND, env: ambiente }, (err, stdout, stderr) => {
      const links = [...stdout.matchAll(LINK)].map((m) => ({ caminho: m[1] }));
      resolve({ status: err ? err.code : 0, stdout, stderr: stderr.trim(), links });
    });
  });
}
const foto = async () => (await banco.pool.query(`select (select count(*)::int from convites) as convites,
  (select jsonb_agg(p order by id) from perfis p) as perfis, (select count(*)::int from sessoes where revogada_em is null) as sessoes`)).rows[0];

describe('24: npm run admin', () => {
  test('cria o primeiro admin em produção, e com o telefone dele gera outro link e encerra as sessões', async () => {
    const primeira = await rodar('admin.js', ['(10) 90000-0001', 'José da Conceição'], { NODE_ENV: 'production' });
    expect([primeira.status, primeira.stderr, primeira.links.length]).toEqual([0, '', 1]);
    expect(primeira.stdout).toContain(`Banco ${banco.nome}. Link para José da Conceição criar a senha, válido por 7 dias e para um uso só:`);
    expect(primeira.stdout).toContain(AVISO);
    expect(primeira.stdout).not.toContain(env.db.password);
    const aparelho = sistema.navegador();
    expect((await aparelho.usar(primeira.links[0])).body.data.usuario).toMatchObject({ nome: 'José da Conceição', papel: 'admin' });
    const { rows } = await banco.pool.query('select c.criado_por = p.id as dele from convites c, perfis p');
    expect(rows).toEqual([{ dele: true }]);

    const segunda = await rodar('admin.js', [ADMIN.telefone]);
    expect([segunda.status, segunda.links.length]).toEqual([0, 1]);
    expect(await aparelho.quem()).toBeNull();
    const terceira = await rodar('admin.js', [ADMIN.telefone, 'Outro nome']);
    expect(terceira.stdout).toContain('Link para José da Conceição');
    expect((await aparelho.chamar('post', '/convites/abrir', { token: tokenDe(segunda.links[0]) })).status).toBe(410);
    expect((await aparelho.usar(terceira.links[0], 'outra senha boa')).status).toBe(200);
  });

  test('duas execuções ao mesmo tempo criam um admin só', async () => {
    const duas = await Promise.all([rodar('admin.js', ['10900000001', 'Um']), rodar('admin.js', ['10900000002', 'Dois'])]);
    expect(duas.map((r) => r.status).sort()).toEqual([0, 1]);
    expect(duas.find((r) => r.status === 1).stderr).toBe(
      'Não foi possível gerar o link. Já existe um administrador. Use o telefone dele para gerar um novo link.'
    );
    expect((await foto()).perfis).toHaveLength(1);
  });

  test('nos demais casos, recusa e explica, sem gravar', async () => {
    const semNada = await foto();
    const recusas = async (casos) => {
      const antes = await foto();
      const saidas = await Promise.all(casos.map(([args]) => rodar('admin.js', args)));
      saidas.forEach((s, i) => {
        expect([casos[i][0], s.status, s.links]).toEqual([casos[i][0], 1, []]);
        expect(s.stderr).toMatch(/^Não foi possível gerar o link\. /);
        expect(s.stderr).toContain(casos[i][1]);
        expect(s.stderr).not.toMatch(/\bat .+:\d+:\d+/);
      });
      expect(await foto()).toEqual(antes);
    };
    await recusas([
      [[], 'Use assim: npm run admin'],
      [['10900000001', 'José', 'da', 'Conceição'], 'Use assim: npm run admin'],
      [['900000001', 'José'], 'Digite o telefone com DDD.'],
      [['10900000001'], 'Informe também o nome, entre aspas.'],
    ]);
    expect(semNada.perfis).toBeNull();
    await sistema.admin();
    await banco.pool.query("insert into perfis (nome, telefone, papel, ativo) values ('Ana', '10900000002', 'funcionario', true), ('Ex', '10900000003', 'admin', false)");
    await recusas([
      [['10900000009', 'Novo'], 'Já existe um administrador.'],
      [['10900000002', 'Ana'], 'não é administradora'],
      [['10900000003'], 'Esta pessoa está desativada.'],
    ]);
  });

  test('recusa migração pendente e explica o banco fora do ar', async () => {
    const vazio = await criarBanco({ migrar: false });
    try {
      const pendente = await rodar('admin.js', ['10900000001', 'José'], { PGDATABASE: vazio.nome });
      expect([pendente.status, pendente.stderr]).toEqual([1, 'Não foi possível gerar o link. Há migrações pendentes. Rode "npm run migrar".']);
    } finally {
      await vazio.apagar();
    }
    const semBanco = await rodar('admin.js', ['10900000001', 'José'], { PGPORT: String(await closedPort()) });
    expect([semBanco.status, semBanco.stderr]).toEqual([1, expect.stringContaining('npm run banco')]);
  });
});

describe('25: npm run exemplo', () => {
  test('links para os três papéis; repetir preserva quem tem senha; "links" vale para as cinco pessoas', async () => {
    const primeira = await rodar('exemplo.js');
    expect([primeira.status, primeira.stderr, primeira.links.length]).toEqual([0, '', 5]);
    expect(primeira.stdout).toContain(AVISO);
    expect(primeira.stdout).toMatch(/- Admin \(exemplo\), admin, 10900000001\n/);
    const aparelhos = [];
    for (const [i, telefone, papel] of [[0, '10900000001', 'admin'], [1, '10900000002', 'funcionario'], [3, '10900000004', 'cliente']]) {
      const aparelho = sistema.navegador();
      expect((await aparelho.usar(primeira.links[i])).body.data.usuario.papel).toBe(papel);
      await aparelho.sair();
      expect((await aparelho.entrar(telefone)).status).toBe(200);
      aparelhos.push(aparelho);
    }

    const segunda = await rodar('exemplo.js');
    expect(segunda.links).toHaveLength(2);
    expect(await Promise.all(aparelhos.map((a) => a.quem()))).toEqual(['Admin (exemplo)', 'Funcionário 1 (exemplo)', 'João (exemplo)']);

    const todas = await rodar('exemplo.js', ['links']);
    expect(todas.stdout).toContain('Links para criar uma nova senha:');
    expect(todas.links).toHaveLength(5);
    expect(await Promise.all(aparelhos.map((a) => a.quem()))).toEqual([null, null, null]);
    for (const link of todas.links) expect((await sistema.navegador().usar(link, 'outra senha boa')).status).toBe(200);

    const semLinks = await rodar('exemplo.js');
    expect(semLinks.stdout).toContain('Todas as pessoas de exemplo já têm senha. Para gerar links novos, rode "npm run exemplo links".');
    expect((await sistema.navegador().entrar('10900000001', SENHA)).status).toBe(401);
  });

  test('opção errada e banco com pessoas reais: recusa sem gravar, também com "links"', async () => {
    const vazio = await foto();
    for (const args of [['--links'], ['link'], ['links', 'mais']]) {
      const { status, stderr } = await rodar('exemplo.js', args);
      expect([status, stderr]).toEqual([1, 'Não foi possível criar os dados de exemplo. Use "npm run exemplo" ou "npm run exemplo links".']);
    }
    expect(await foto()).toEqual(vazio);
    await sistema.admin();
    const antes = await foto();
    for (const args of [[], ['links']]) expect(await rodar('exemplo.js', args)).toMatchObject({ status: 1, links: [], stderr: expect.stringContaining('não são de exemplo') });
    expect((await rodar('exemplo.js', ['links'], { NODE_ENV: 'production' })).stderr).toContain('não roda em produção');
    expect(await foto()).toEqual(antes);
  });
});

test('26: nenhum link com token nem hash de senha nos arquivos do projeto', () => {
  const raiz = path.join(BACKEND, '..');
  const arquivos = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: raiz, encoding: 'utf8' }).split('\0');
  const suspeito = /convite\/?#[\w-]{43}(?![\w-])|scrypt\$\d+\$\d+\$\d+\$[\w-]{22}\$[\w-]{43}/;
  const achados = arquivos.filter((nome) => nome && fs.existsSync(path.join(raiz, nome)) && suspeito.test(fs.readFileSync(path.join(raiz, nome), 'utf8')));
  expect(achados).toEqual([]);
});
