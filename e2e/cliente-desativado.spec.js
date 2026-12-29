// RN52 na tela: desativar o cadastro do cliente tira as pessoas dele do app, e reativar devolve. Ainda não há tela para isso: o teste muda o banco.
const { test, expect } = require('@playwright/test');
const { TEXTOS, abrirServidor, esperarApp, situacao, faixa, quemEntrou } = require('./helpers');
const { SENHA, abrirContas, campoSenha, botaoSalvar, estaDentro, estaFora, abrirConta, voltarParaFrente, criarSenha, entrar } = require('./contas');
const { item, estaNaTela, titulo, anotarQuadros } = require('./telas');

const INVALIDO = 'Este link não vale mais. Peça um novo para quem enviou.';
const alerta = (page) => page.getByRole('main').getByRole('alert');

let contas;
let servidor;
test.beforeAll(async () => {
  contas = await abrirContas();
});
test.afterAll(() => contas.banco.apagar());
test.beforeEach(async () => {
  servidor = await abrirServidor({ pool: contas.banco.pool });
});
test.afterEach(async ({ context }) => {
  await context.close();
  await servidor.fechar();
});
const outroCelular = (browser) => browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

test('duas pessoas do cliente, em dois celulares, saem na hora; a de outro cliente fica; reativar devolve com a mesma senha', async ({ page, browser }) => {
  const rosa = await contas.convidar('Rosa', 'cliente');
  const saulo = await contas.convidar('Saulo', 'cliente', rosa);
  const tina = await contas.convidar('Tina', 'cliente');
  const celulares = [await outroCelular(browser), await outroCelular(browser)];
  try {
    const [doSaulo, daTina] = await Promise.all(celulares.map((c) => c.newPage()));
    for (const [p, pessoa] of [[page, rosa], [doSaulo, saulo], [daTina, tina]]) {
      await criarSenha(p, servidor.url, pessoa.caminho);
      await estaDentro(p, pessoa);
      await item(p, 'Notas').tap();
      await estaNaTela(p, 'cliente', ['Notas', '/cliente/notas/']);
    }

    await contas.ligarCliente(rosa, false);
    for (const p of [page, doSaulo, daTina]) await voltarParaFrente(p);
    for (const p of [page, doSaulo]) {
      await estaFora(p);
      expect(await quemEntrou(p)).toBeNull();
    }
    await abrirConta(daTina, tina);
    await entrar(page, rosa.telefone);
    await expect(alerta(page)).toHaveText('Telefone ou senha errados.');
    expect(await quemEntrou(page)).toBeNull();
    await expect(page.getByLabel('Telefone com DDD')).toHaveValue(rosa.telefone);

    await contas.ligarCliente(rosa, true);
    // Quem abriu o app nesse período entra de novo com a mesma senha.
    await page.reload();
    await estaFora(page);
    for (const [p, pessoa] of [[page, rosa], [doSaulo, saulo]]) {
      await entrar(p, pessoa.telefone);
      await estaDentro(p, pessoa);
      await abrirConta(p, pessoa);
    }
  } finally {
    await Promise.all(celulares.map((c) => c.close()));
  }
});

test('link pendente: não vale com o cliente desativado, nem se a tela já estava aberta, e volta a valer', async ({ page, browser }) => {
  const vera = await contas.convidar('Vera', 'cliente');
  const ze = await contas.convidar('Zé', 'cliente', vera);
  const celular = await outroCelular(browser);
  try {
    // A Vera já estava digitando a senha.
    await page.goto(servidor.url + vera.caminho);
    await campoSenha(page).fill(SENHA);
    await contas.ligarCliente(vera, false);
    await botaoSalvar(page).tap();
    await expect(situacao(page)).toHaveText(INVALIDO);
    const doZe = await celular.newPage();
    await doZe.goto(servidor.url + ze.caminho);
    await expect(situacao(doZe)).toHaveText(INVALIDO);
    const { rowCount } = await contas.banco.pool.query(
      'select 1 from credenciais c join perfis p on p.id = c.perfil_id where p.telefone = any($1)', [[vera.telefone, ze.telefone]]
    );
    expect(rowCount).toBe(0);

    await contas.ligarCliente(vera, true);
    for (const [p, pessoa] of [[page, vera], [doZe, ze]]) {
      await p.reload();
      await expect(titulo(p)).toHaveText(`Olá, ${pessoa.nome}`);
      await campoSenha(p).fill(SENHA);
      await botaoSalvar(p).tap();
      await estaDentro(p, pessoa);
      await abrirConta(p, pessoa);
    }
  } finally {
    await celular.close();
  }
});

test('desativado sem internet: ainda abre o menu vazio, e a primeira resposta do servidor tira da tela', async ({ page, context }) => {
  const iris = await contas.convidar('Íris', 'cliente');
  await criarSenha(page, servidor.url, iris.caminho);
  await estaDentro(page, iris);
  await esperarApp(page);
  await context.setOffline(true);
  await contas.ligarCliente(iris, false);
  await page.reload();
  await estaDentro(page, iris);
  await expect(faixa(page)).toContainText(TEXTOS.semInternet);
  await expect(page.getByRole('main')).toHaveText('Próxima entregaSem conexão com o sistema. Confira sua internet.Tentar de novo');

  // Reconectado, o app consulta sozinho.
  await context.setOffline(false);
  await estaFora(page);
  expect(await quemEntrou(page)).toBeNull();
  // Reabrir não mostra mais nada dela, nem sem internet.
  await context.setOffline(true);
  const vistos = await anotarQuadros(context);
  const outra = await context.newPage();
  await outra.goto(servidor.url);
  await expect(situacao(outra)).toHaveText(TEXTOS.semInternet);
  expect(vistos.join('\n')).not.toMatch(/Íris|Catálogo/);
});
