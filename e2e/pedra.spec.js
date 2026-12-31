// 2.4: vender na pedra só com o total e com itens, repetir sem duplicar, anular e voltar, em 360 px e com banco de verdade.
const { test, expect } = require('@playwright/test');
const { campo, principal, conferir } = require('./loja');
const { estaNaTela, item, inicioDe, VENDA_NA_PEDRA, DE_PEDRA, ANULAR_VENDA } = require('./telas');
const { CAIXA, abrirColetas, escolherProduto, escreverProduto } = require('./coletas');

const [ADICIONAR, VENDAS] = DE_PEDRA;
const RECEBER = ['Receber', '/equipe/receber/'];
let tudo;
let contas, servidor, sql, rui, celular;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, rui, celular } = tudo);
});
test.beforeEach(async () => {
  await sql('truncate vendas_pedra cascade');
  await tudo.preparar();
});
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const total = (page) => page.getByLabel('Total da venda, em R$');
const valor = (page, forma) => page.getByLabel(`${forma}, em R$`);
const forma = (page, nome) => page.getByRole('button', { name: `${nome}: pôr o que falta` });
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const modo = (page, nome) => page.locator('label', { has: page.getByRole('radio', { name: nome, exact: true }) });
const gravadas = () => sql(`select v.valor_total::float as total, v.valor_pix::float as pix, v.valor_dinheiro::float as dinheiro, v.valor_cartao::float as cartao, p.nome as por, v.motivo_anulacao as anulada
  from vendas_pedra v join perfis p on p.id = v.vendido_por order by v.criado_em, v.id`);
async function abrir(browser, pessoa, papel) {
  const { page, context } = await celular(browser, pessoa);
  await page.goto(servidor.url + VENDA_NA_PEDRA[1]);
  await estaNaTela(page, papel, VENDA_NA_PEDRA);
  return { page, context };
}

test('só o total: duas vendas seguidas, dividida e com o toque duplo, sem nada mudar de lugar', async ({ browser }) => {
  const { page } = await abrir(browser, rui, 'funcionario');
  await expect(total(page)).toBeFocused();
  await expect(principal(page)).toContainText(/Você vendeu hoje: R\$\s0,00/);
  const lugares = () => Promise.all([valor(page, 'Cartão'), page.getByRole('link', { name: 'Ver vendas do dia' }), botao(page, 'Salvar')].map(async (el) => (await el.boundingBox()).y));
  const antes = await lugares();
  await total(page).fill('255');
  await botao(page, 'Salvar').tap();
  await expect(principal(page)).toContainText(/O recebido não bate com o total\. Falta R\$\s255,00\./);
  await forma(page, 'Pix').tap();
  await valor(page, 'Dinheiro').fill('100');
  await forma(page, 'Pix').tap();
  await expect(valor(page, 'Pix')).toHaveValue('155,00');
  await expect(principal(page)).toContainText(/Certo: R\$\s255,00/);
  // A página pode ter rolado para mostrar o campo com o foco.
  await page.evaluate(() => scrollTo(0, 0));
  expect(await lugares()).toEqual(antes);
  await conferir(page, 'Venda na pedra');
  await page.screenshot({ path: test.info().outputPath('venda.png'), fullPage: true });
  await botao(page, 'Salvar e nova venda').evaluate((b) => { b.click(); b.click(); });
  await expect(page.getByText(/^Venda salva: R\$\s255,00\.$/)).toBeVisible();
  await expect(total(page)).toHaveValue('');
  await expect(total(page)).toBeFocused();
  await total(page).fill('90');
  await forma(page, 'Cartão').tap();
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'funcionario', VENDAS);
  await expect(principal(page)).toContainText(/Suas vendas de hoje.*Total R\$\s345,00/);
  await expect(page.getByRole('link', { name: /^Anular/ })).toHaveCount(0);
  expect(await gravadas()).toEqual([
    { total: 255, pix: 155, dinheiro: 100, cartao: 0, por: 'Rui', anulada: null },
    { total: 90, pix: 0, dinheiro: 0, cartao: 90, por: 'Rui', anulada: null },
  ]);
});

test('com itens: do catálogo e escrito à mão; "Tirar" duas vezes seguidas tira um só', async ({ browser }) => {
  const { page } = await abrir(browser, contas.admin, 'admin');
  await modo(page, 'Com itens').tap();
  const adicionar = async (escolher, nome, quantidade, unidade, preco) => {
    await page.getByRole('link', { name: 'Adicionar produto' }).tap();
    await estaNaTela(page, 'admin', ADICIONAR);
    await escolher();
    await campo(page, nome).fill(quantidade);
    await page.getByLabel(`Preço de 1 ${unidade}, em R$`).fill(preco);
    await conferir(page, 'Adicionar produto');
    await botao(page, 'Adicionar').tap();
    await estaNaTela(page, 'admin', VENDA_NA_PEDRA);
  };
  await adicionar(() => escolherProduto(page, CAIXA), CAIXA, '3', 'Caixa', '75');
  await adicionar(() => escreverProduto(page, 'Jiló', 'Kg'), 'Jiló, Kg', '2,5', 'Kg', '4');
  await adicionar(() => escreverProduto(page, 'Coentro', 'Molho'), 'Coentro, Molho', '1', 'Molho', '3');
  await expect(principal(page)).toContainText(/Total R\$\s238,00/);
  await conferir(page, 'Venda com itens');
  await page.screenshot({ path: test.info().outputPath('itens.png'), fullPage: true });
  await page.waitForTimeout(600);
  const tirar = page.getByRole('button', { name: /^Tirar / });
  const caixa = await tirar.nth(1).boundingBox();
  const [x, y] = [caixa.x + caixa.width / 2, caixa.y + caixa.height / 2];
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(600);
  await expect(tirar).toHaveCount(2);
  await forma(page, 'Pix').tap();
  await expect(valor(page, 'Pix')).toHaveValue('228,00');
  await botao(page, 'Salvar e nova venda').tap();
  await expect(page.getByText(/^Venda salva: R\$\s228,00\.$/)).toBeVisible();
  expect(await sql('select nome, unidade, quantidade::float as qtd, preco_unitario::float as preco from venda_pedra_itens order by nome')).toEqual([
    { nome: 'Coentro', unidade: 'Molho', qtd: 1, preco: 3 }, { nome: 'Tomate italiano', unidade: 'Caixa', qtd: 3, preco: 75 },
  ]);
  expect(await gravadas()).toMatchObject([{ total: 228, por: 'Tio do Teste' }]);
});

test('a resposta se perde: tocar de novo, também depois de sair e voltar, não duplica', async ({ browser }) => {
  const { page } = await abrir(browser, rui, 'funcionario');
  await total(page).fill('255');
  await forma(page, 'Pix').tap();
  await page.route('**/api/vendas-pedra', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await route.fetch();
    return route.abort();
  });
  await botao(page, 'Salvar e nova venda').tap();
  await expect(page.getByText('Sem resposta do sistema. Toque de novo em salvar: a venda não entra duas vezes.')).toBeVisible();
  await page.unroute('**/api/vendas-pedra');
  await page.getByRole('link', { name: 'Ver vendas do dia' }).tap();
  await estaNaTela(page, 'funcionario', VENDAS);
  await page.getByRole('link', { name: 'Nova venda' }).tap();
  await expect(total(page)).toHaveValue('255,00');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('255,00');
  await botao(page, 'Salvar e nova venda').tap();
  await expect(page.getByText(/^Venda salva: R\$\s255,00\.$/)).toBeVisible();
  expect(await gravadas()).toHaveLength(1);
});

test('o admin vê todas e anula; o funcionário não abre Anular; "Voltar" de cada papel', async ({ browser }) => {
  const { page: doRui } = await abrir(browser, rui, 'funcionario');
  await doRui.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(doRui, 'funcionario', RECEBER);
  await principal(doRui).getByRole('link', { name: 'Venda na pedra' }).tap();
  await total(doRui).fill('80');
  await forma(doRui, 'Dinheiro').tap();
  await botao(doRui, 'Salvar').tap();
  await estaNaTela(doRui, 'funcionario', VENDAS);

  const { page } = await abrir(browser, contas.admin, 'admin');
  await expect(principal(page)).toContainText(/Vendido na pedra hoje: R\$\s80,00/);
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'admin', ['Mais', '/equipe/mais/']);
  await principal(page).getByRole('link', { name: 'Venda na pedra' }).tap();
  await page.getByRole('link', { name: 'Ver vendas do dia' }).tap();
  await estaNaTela(page, 'admin', VENDAS);
  await expect(principal(page).getByRole('listitem')).toContainText([/R\$\s80,00.*, Rui.*Só o total/]);
  await page.waitForTimeout(600);
  await page.getByRole('link', { name: /^Anular venda de/ }).tap();
  await estaNaTela(page, 'admin', ANULAR_VENDA);
  const { pathname, search } = new URL(page.url());
  await page.getByRole('radio', { name: 'Valor errado' }).check();
  await conferir(page, 'Anular venda');
  await botao(page, 'Anular venda').tap();
  await estaNaTela(page, 'admin', VENDAS);
  await expect(principal(page)).toContainText('Anulada: Valor errado');
  await expect(principal(page)).toContainText(/Total R\$\s0,00/);
  await conferir(page, 'Vendas do dia');
  await page.screenshot({ path: test.info().outputPath('vendas.png'), fullPage: true });
  expect(await gravadas()).toMatchObject([{ total: 80, por: 'Rui', anulada: 'Valor errado' }]);

  await doRui.goto(servidor.url + pathname + search);
  await estaNaTela(doRui, 'funcionario', inicioDe('funcionario'));
  await item(doRui, 'Receber').tap();
  await estaNaTela(doRui, 'funcionario', RECEBER);
});
