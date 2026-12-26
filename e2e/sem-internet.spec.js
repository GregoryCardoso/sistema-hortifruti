// Fatia 0.4, critérios 19 a 21: o app sem internet, com e sem pessoa guardada, e com o servidor que não responde.
const { test, expect } = require('@playwright/test');
const { TEXTOS, abrirServidor, conferirTamanhos, esperarApp, situacao, faixa, quemEntrou, botaoTentar } = require('./helpers');
const { hashDoToken } = require('../backend/src/lib/token');
const { abrirContas, botaoSair, estaDentro, estaFora, abrirConta, sair, voltarParaFrente } = require('./contas');
const { MENUS, telasDe, menu, item, estaNaTela, anotarQuadros } = require('./telas');

let contas;
let servidor;
const pessoas = {};
test.beforeAll(async () => {
  contas = await abrirContas();
  const s = await abrirServidor({ pool: contas.banco.pool });
  for (const papel of Object.keys(MENUS)) {
    pessoas[papel] = papel === 'admin' ? { ...contas.admin, caminho: await contas.novoLinkDoAdmin() } : await contas.convidar(`Pessoa ${papel}`, papel);
    await contas.criarPelaApi(s.url, pessoas[papel]);
  }
  await s.fechar();
});
test.afterAll(() => contas?.banco.apagar());
test.beforeEach(async () => {
  servidor = await abrirServidor({ pool: contas.banco.pool });
});
test.afterEach(async ({ context }) => {
  await context.close();
  await servidor.fechar();
});

// Entra uma vez com internet, com o app já guardado no aparelho.
async function entrarUmaVez(page, context, papel) {
  await contas.entrarPelaApi(context, servidor.url, pessoas[papel]);
  await page.goto(servidor.url);
  await estaDentro(page, pessoas[papel]);
  await esperarApp(page);
}
async function reabrir(page, context) {
  await page.close();
  const outra = await context.newPage();
  await outra.goto(servidor.url);
  return outra;
}

for (const papel of Object.keys(MENUS)) {
  test(`19: ${papel}: com o servidor desligado, abre no início com menu e faixa, e todas as telas abrem`, async ({ page, context }) => {
    await entrarUmaVez(page, context, papel);
    await servidor.desligar();
    const app = await reabrir(page, context);
    await estaDentro(app, pessoas[papel]);
    await expect(faixa(app)).toContainText(TEXTOS.semInternet);
    await conferirTamanhos(app);

    // Pelo menu, sem recarregar.
    await app.evaluate(() => (window.semRecarregar = true));
    for (const tela of [...MENUS[papel]].reverse()) {
      await item(app, tela[0]).tap();
      await estaNaTela(app, papel, tela);
      await expect(faixa(app)).toBeVisible();
    }
    await abrirConta(app, pessoas[papel]);
    expect(await app.evaluate(() => window.semRecarregar)).toBe(true);
    // Pelo endereço.
    for (const tela of telasDe(papel)) {
      await app.goto(`${servidor.url}${tela[1]}?id=5`);
      await estaNaTela(app, papel, tela);
    }

    await servidor.religar();
    // Telas de cadastro têm também o próprio botão, no conteúdo.
    await botaoTentar(faixa(app)).tap();
    await expect(faixa(app)).toHaveCount(0);
  });
}

test('19: a internet cai e volta com o app aberto: a faixa some sozinha', async ({ page, context }) => {
  await entrarUmaVez(page, context, 'cliente');
  await context.setOffline(true);
  await voltarParaFrente(page);
  await expect(faixa(page)).toContainText(TEXTOS.semInternet);
  await context.setOffline(false);
  await expect(faixa(page)).toHaveCount(0);
  await estaDentro(page, pessoas.cliente);
});

test('19: o app é aberto já sem internet, e ela volta: a faixa some sozinha', async ({ page, context }) => {
  await entrarUmaVez(page, context, 'cliente');
  await context.setOffline(true);
  const app = await reabrir(page, context);
  await expect(faixa(app)).toContainText(TEXTOS.semInternet);
  await context.setOffline(false);
  await expect(faixa(app)).toHaveCount(0);
});

// Tempo entre as tentativas que o app faz sozinho depois de uma falha.
const INSISTIR = 20_000;
const consultas = () => servidor.pedidos.filter((p) => p.metodo === 'GET' && p.url === '/api/sessao').length;
for (const guardada of [true, false]) {
  test(`19: o servidor estava fora ao abrir e volta, sem o navegador avisar: recupera sozinho, ${guardada ? 'com' : 'sem'} pessoa guardada`, async ({ page, context }) => {
    await entrarUmaVez(page, context, 'cliente');
    if (!guardada) await page.evaluate(() => localStorage.clear());
    await servidor.desligar();
    await page.close();
    const app = await context.newPage();
    // O relógio do navegador é adiantado pelo teste.
    await app.clock.install();
    await app.addInitScript(() => {
      window.avisos = 0;
      for (const nome of ['online', 'offline', 'visibilitychange']) window.addEventListener(nome, () => (window.avisos += 1));
    });
    await app.goto(servidor.url);
    const falha = guardada ? faixa(app) : situacao(app);
    await expect(falha).toContainText(TEXTOS.semInternet);
    // A primeira tentativa ainda encontra o servidor fora.
    // Os 20 s seguintes só contam depois de ela falhar: sem esperar, o relógio andaria antes da hora.
    const falhou = app.waitForEvent('requestfailed', (req) => req.url().endsWith('/api/sessao'));
    await app.clock.runFor(INSISTIR);
    await falhou;
    await app.waitForTimeout(150);
    await expect(falha).toContainText(TEXTOS.semInternet);

    const antes = consultas();
    await servidor.religar();
    await app.clock.runFor(INSISTIR / 2);
    await expect(falha).toBeVisible();
    expect(consultas()).toBe(antes);
    await app.clock.runFor(INSISTIR / 2);
    await estaDentro(app, pessoas.cliente);
    await expect(faixa(app)).toHaveCount(0);
    expect(await app.evaluate(() => window.avisos)).toBe(0);

    // Recuperado, para de insistir.
    const depois = consultas();
    await app.clock.runFor(3 * INSISTIR);
    await app.waitForTimeout(200);
    expect(consultas()).toBe(depois);
  });
}

test('20: servidor mudo: em até 4 s o menu aparece, sem faixa, e a resposta atrasada não atrapalha', async ({ page, context }) => {
  await entrarUmaVez(page, context, 'funcionario');
  // Recebe tudo e não responde nada.
  const presas = [];
  servidor.antes = (req, res) => presas.push([req, res]) > 0;
  await page.close();
  const app = await context.newPage();
  const inicio = Date.now();
  await app.goto(servidor.url);
  await expect(situacao(app)).toHaveText(TEXTOS.verificando);
  await expect(menu(app)).toBeVisible();
  expect(Date.now() - inicio).toBeLessThan(4000);
  await estaDentro(app, pessoas.funcionario);
  await expect(faixa(app)).toHaveCount(0);
  await item(app, 'Receber').tap();
  await estaNaTela(app, 'funcionario', ['Receber', '/equipe/receber/']);

  servidor.antes = null;
  for (const [req, res] of presas) if (!res.destroyed) servidor.responder(req, res);
  await expect.poll(async () => (await quemEntrou(app)).em).toBeGreaterThan(inicio);
  await estaNaTela(app, 'funcionario', ['Receber', '/equipe/receber/']);
  await expect(faixa(app)).toHaveCount(0);
});

test('20: servidor mudo e ninguém guardado: em 15 s avisa, e "Tentar de novo" recupera', async ({ page, context }) => {
  await contas.entrarPelaApi(context, servidor.url, pessoas.cliente);
  await page.clock.install();
  let mudo = true;
  servidor.antes = (req) => mudo && req.url === '/api/sessao' && req.method === 'GET';
  await page.goto(servidor.url);
  await expect.poll(() => servidor.pedidos.filter((p) => p.metodo === 'GET' && p.url === '/api/sessao').length).toBe(1);
  await page.clock.runFor(14_000);
  await expect(situacao(page)).toHaveText(TEXTOS.verificando);
  await expect(menu(page)).toHaveCount(0);
  await page.clock.runFor(1_500);
  await expect(situacao(page)).toHaveText(TEXTOS.semInternet);
  mudo = false;
  await botaoTentar(page).tap();
  await estaDentro(page, pessoas.cliente);
});

const UM_DIA = 24 * 60 * 60 * 1000;
test('21: depois de sair, com o guardado vencido ou estragado, sem internet não aparece nome nem menu', async ({ page, context }) => {
  await entrarUmaVez(page, context, 'cliente');
  const valido = await quemEntrou(page);
  await sair(page, pessoas.cliente);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await context.setOffline(true);

  const vistos = await anotarQuadros(context);
  const app = await context.newPage();
  const { usuario } = valido;
  const agora = Date.now();
  for (const [caso, texto] of [
    ['saiu', null],
    ['mais de 30 dias', JSON.stringify({ usuario, em: agora - 30 * UM_DIA - 1000 })],
    ['data no futuro', JSON.stringify({ usuario, em: agora + 40 * UM_DIA })],
    ['sem data', JSON.stringify({ usuario })],
    ['papel que não existe', JSON.stringify({ usuario: { ...usuario, papel: 'gerente' }, em: agora })],
    ['sem nome', JSON.stringify({ usuario: { ...usuario, nome: undefined }, em: agora })],
    ['cortado', JSON.stringify(valido).slice(0, -5)],
    ['nulo', 'null'],
    ['vazio', ''],
    ['lista', '[]'],
  ]) {
    await app.goto(`${servidor.url}/entrar/`);
    await app.evaluate((t) => (t === null ? localStorage.clear() : localStorage.setItem('quem-entrou', t)), texto);
    for (const caminho of ['/', '/cliente/notas/', '/conta/']) {
      await app.goto(servidor.url + caminho);
      await expect(situacao(app), `${caso} em ${caminho}`).toHaveText(TEXTOS.semInternet);
      await expect(menu(app)).toHaveCount(0);
    }
  }
  expect(vistos.join('\n')).not.toMatch(/Pessoa cliente|Catálogo/);

  // Prova de que o caso contrário abre: quase 30 dias.
  await app.evaluate((t) => localStorage.setItem('quem-entrou', t), JSON.stringify({ usuario, em: agora - 30 * UM_DIA + 60_000 }));
  await app.goto(servidor.url);
  await estaDentro(app, pessoas.cliente);
});

test('sair sem receber a resposta: avisa e mantém dentro; na consulta seguinte, sai e esquece quem era', async ({ page, context }) => {
  await entrarUmaVez(page, context, 'cliente');
  await abrirConta(page, pessoas.cliente);
  // O servidor encerra a sessão, mas a resposta não chega.
  servidor.antes = (req, res) => {
    if (req.method === 'DELETE') res.end = () => res.destroy();
    return false;
  };
  await botaoSair(page).tap();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Não foi possível sair. Confira sua internet e tente de novo.');
  await expect(page.getByRole('main')).toContainText(pessoas.cliente.nome);
  servidor.antes = null;
  await voltarParaFrente(page);
  await estaFora(page);
  expect(await quemEntrou(page)).toBeNull();
});

test('sair sem resposta, com o servidor fora: aviso e faixa juntos, com tempo para ler; quando volta já sem sessão, sai sozinho', async ({ page, context }) => {
  await page.clock.install();
  await entrarUmaVez(page, context, 'cliente');
  await abrirConta(page, pessoas.cliente);
  // Encerra a sessão, perde a resposta e sai do ar.
  servidor.antes = (req, res) => {
    if (req.method === 'DELETE') res.end = () => res.destroy();
    return false;
  };
  await botaoSair(page).tap();
  const avisoDeSaida = page.getByRole('main').getByRole('alert');
  await expect(avisoDeSaida).toHaveText('Não foi possível sair. Confira sua internet e tente de novo.');
  await servidor.desligar();
  servidor.antes = null;
  await expect(faixa(page)).toContainText(TEXTOS.semInternet);
  await conferirTamanhos(page);
  const { rows } = await contas.banco.pool.query('select count(*)::int as abertas from sessoes s join perfis p on p.id = s.perfil_id where p.telefone = $1 and s.token_hash = $2 and s.revogada_em is null', [
    pessoas.cliente.telefone, hashDoToken((await context.cookies()).find((c) => c.name === 'sessao').value),
  ]);
  expect(rows).toEqual([{ abertas: 0 }]);

  await servidor.religar();
  await page.clock.runFor(INSISTIR / 2);
  await expect(avisoDeSaida).toBeVisible();
  await expect(faixa(page)).toBeVisible();
  await expect(page.getByRole('main')).toContainText(pessoas.cliente.nome);
  await page.clock.runFor(INSISTIR / 2);
  await estaFora(page);
  expect(await quemEntrou(page)).toBeNull();
});

test('armazenamento bloqueado pelo navegador: entra e usa normalmente com internet', async ({ page, context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('bloqueado', 'SecurityError'); } });
  });
  const erros = [];
  page.on('pageerror', (err) => erros.push(err.message));
  await contas.entrarPelaApi(context, servidor.url, pessoas.cliente);
  await page.goto(servidor.url);
  await estaDentro(page, pessoas.cliente);
  await sair(page, pessoas.cliente);
  expect(erros).toEqual([]);
});
