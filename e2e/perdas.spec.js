// 1.12: lançar, ver e anular perda, em 360 px e com banco de verdade. As regras da API estão em backend/src/services/perdas.test.js.
const { test, expect } = require('@playwright/test');
const { LONGO, campo, principal, conferir } = require('./loja');
const { estaNaTela, inicioDe, DENTRO_DE_MAIS, CADASTROS } = require('./telas');
const { CAIXA, abrirColetas, escolherProduto, escreverProduto } = require('./coletas');

const PERDAS = DENTRO_DE_MAIS.find(([nome]) => nome === 'Perdas');
const [LANCAR, ANULAR] = ['Lançar perda', 'Anular perda'].map((qual) => CADASTROS.find(([nome]) => nome === qual));
let tudo;
let contas, servidor, sql, rui, celular;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, rui, celular } = tudo);
});
test.beforeEach(async () => {
  await sql('truncate perdas');
  await tudo.preparar();
});
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const gravadas = () => sql('select nome, unidade, quantidade::float as qtd, motivo, motivo_anulacao as anulada from perdas order by lancado_em, id');
const opcao = (page, nome) => page.locator('label', { has: page.getByRole('radio', { name: nome, exact: true }) });
const lancar = (page) => page.getByRole('button', { name: 'Lançar perda', exact: true });
const letra = (page, tamanho) => page.evaluate((t) => (document.documentElement.style.fontSize = t), tamanho);
async function abrirLancar(page) {
  await page.goto(servidor.url + LANCAR[1]);
  await estaNaTela(page, 'admin', LANCAR);
}

test('o caminho completo: do catálogo com motivo, escrita à mão sem motivo, e anular', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page } = await celular(browser, contas.admin);
  await page.goto(servidor.url + PERDAS[1]);
  await estaNaTela(page, 'admin', PERDAS);
  await expect(principal(page)).toContainText('Nenhuma perda lançada.');
  await page.getByRole('link', { name: 'Lançar perda', exact: true }).tap();
  await estaNaTela(page, 'admin', LANCAR);
  await escolherProduto(page, CAIXA);
  await lancar(page).tap();
  await expect(page.getByText('Diga quanto.')).toBeVisible();
  await campo(page, CAIXA).fill('2');
  await opcao(page, 'Estragou').tap();
  await conferir(page, 'Lançar perda');
  await page.screenshot({ path: test.info().outputPath('lancar.png'), fullPage: true });
  servidor.pedidos.length = 0;
  await lancar(page).evaluate((b) => { b.click(); b.click(); });
  await estaNaTela(page, 'admin', PERDAS);
  expect(servidor.pedidos.filter(({ metodo }) => metodo === 'POST')).toHaveLength(1);
  await expect(page.getByText('Perda lançada: 2 Caixa de Tomate italiano.')).toBeVisible();
  await expect(principal(page).getByRole('listitem')).toContainText(['2, Estragou']);

  await abrirLancar(page);
  await escreverProduto(page, 'Jiló', 'Kg');
  await campo(page, 'Jiló, Kg').fill('3,5');
  // Tocar no marcado desmarca: o motivo é opcional.
  await opcao(page, 'Sumiu').tap();
  await expect(page.getByRole('radio', { name: 'Sumiu' })).toBeChecked();
  await opcao(page, 'Sumiu').tap();
  await expect(page.getByRole('radio', { name: 'Sumiu' })).not.toBeChecked();
  await lancar(page).tap();
  await estaNaTela(page, 'admin', PERDAS);
  expect(await gravadas()).toEqual([
    { nome: 'Tomate italiano', unidade: 'Caixa', qtd: 2, motivo: 'Estragou', anulada: null },
    { nome: 'Jiló', unidade: 'Kg', qtd: 3.5, motivo: null, anulada: null },
  ]);

  await page.waitForTimeout(600);
  await page.getByRole('link', { name: /^Anular 2 Caixa de Tomate italiano/ }).tap();
  await estaNaTela(page, 'admin', ANULAR);
  await page.getByRole('radio', { name: 'Quantidade errada' }).check();
  await conferir(page, 'Anular perda');
  await page.getByRole('button', { name: 'Anular perda' }).tap();
  await estaNaTela(page, 'admin', PERDAS);
  await expect(page.getByText('Perda anulada.')).toBeVisible();
  await expect(principal(page)).toContainText('Anulada: Quantidade errada');
  await expect(page.getByRole('link', { name: /^Anular / })).toHaveCount(1);
  await conferir(page, 'Perdas');
  await page.screenshot({ path: test.info().outputPath('perdas.png'), fullPage: true });
  const [{ id }] = await sql('select id from perdas where anulado_em is not null');
  await page.goto(`${servidor.url}${ANULAR[1]}?id=${id}`);
  await expect(page.getByText('Esta perda já foi anulada.')).toBeVisible();
});

test('8: a resposta se perde, a quantidade muda e a pessoa tenta de novo: uma perda só, a primeira, com o aviso', async ({ browser }) => {
  const { page } = await celular(browser, contas.admin);
  await abrirLancar(page);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('2');
  servidor.antes = (req, res) => {
    if (req.method === 'POST' && req.url.endsWith('/perdas')) res.end = () => res.destroy();
    return false;
  };
  await lancar(page).tap();
  await expect(page.getByText('Sem resposta. Tente de novo: não vai lançar duas vezes.')).toBeVisible();
  servidor.antes = null;
  await campo(page, CAIXA).fill('3');
  await lancar(page).tap();
  await estaNaTela(page, 'admin', PERDAS);
  await expect(page.getByText(/O primeiro envio já tinha chegado.*Ficou: 2 Caixa de Tomate italiano/)).toBeVisible();
  expect(await gravadas()).toMatchObject([{ qtd: 2 }]);
});

test('8: sem internet não grava, e o que foi digitado continua', async ({ browser }) => {
  const { page, context } = await celular(browser, contas.admin);
  await abrirLancar(page);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('4');
  await opcao(page, 'Outro motivo').tap();
  await page.getByLabel('Escreva o motivo').fill('Choveu na carga');
  await context.setOffline(true);
  await lancar(page).tap();
  await expect(page.getByText('Sem resposta. Tente de novo: não vai lançar duas vezes.')).toBeVisible();
  await expect(campo(page, CAIXA)).toHaveValue('4');
  await expect(page.getByLabel('Escreva o motivo')).toHaveValue('Choveu na carga');
  expect(await gravadas()).toEqual([]);
  await context.setOffline(false);
  await lancar(page).tap();
  await estaNaTela(page, 'admin', PERDAS);
  expect(await gravadas()).toMatchObject([{ qtd: 4, motivo: 'Choveu na carga' }]);
});

test('5: o funcionário não abre nenhuma das telas pelo endereço', async ({ browser }) => {
  const { page } = await celular(browser, rui);
  for (const [, caminho] of [PERDAS, LANCAR, ANULAR]) {
    await page.goto(servidor.url + caminho);
    await estaNaTela(page, 'funcionario', inicioDe('funcionario'));
  }
});

test('10: letra a 200% com nome e motivo longos, sem nada cortado nem rolagem lateral', async ({ browser }) => {
  await sql(
    `insert into perdas (id, unidade_digitada_id, nome, unidade, quantidade, motivo, lancado_por)
     select gen_random_uuid(), u.id, $1, u.nome, 99999.999, $2, p.id from unidades u, perfis p where u.nome = 'Kg' and p.telefone = $3`,
    [LONGO, 'Caiu da carroceria na subida da serra e amassou quase tudo', contas.admin.telefone]
  );
  const { page } = await celular(browser, contas.admin);
  await page.goto(servidor.url + PERDAS[1]);
  await expect(principal(page).getByRole('listitem')).toHaveCount(1);
  await letra(page, '200%');
  await conferir(page, 'Perdas a 200%');
  await abrirLancar(page);
  await escolherProduto(page, CAIXA);
  await letra(page, '200%');
  await conferir(page, 'Lançar perda a 200%');
});
