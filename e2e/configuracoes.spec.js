// Etapa 4.5: o admin muda o horário limite em Configurações, e o cliente que já estava com Revisar pedido aberta passa a ver as datas novas.
const { test, expect } = require('@playwright/test');
const { principal, conferir, abrirLoja, montar, revisar, CATALOGO } = require('./loja');
const { DENTRO_DE_MAIS, estaNaTela } = require('./telas');

const CONFIGURACOES = DENTRO_DE_MAIS.find(([nome]) => nome === 'Configurações');
// Quinta, 31/12/2026, 15:00 em São Paulo.
const AGORA = new Date('2026-12-31T18:00:00Z');
let loja;
test.beforeAll(async () => {
  loja = await abrirLoja({ now: () => AGORA });
});
test.afterAll(() => loja?.fechar());

test('muda, a frase acompanha, volta para Mais, e o cliente vê o limite novo sem reabrir o app', async ({ page, context, browser }) => {
  const { contas, servidor, sql } = loja;
  const bia = await loja.novaPessoa('Bia');
  await sql("update sessoes set expira_em = now() + interval '30 days'");
  await loja.abrir(page, context, bia, CATALOGO);
  await montar(page);
  await revisar(page);
  const datas = () => page.getByLabel('Data da entrega').locator('option').allInnerTexts();
  expect((await datas()).join()).toContain('01/01');

  const outro = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  try {
    const doAdmin = await outro.newPage();
    await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
    await contas.entrarPelaApi(outro, servidor.url, contas.admin);
    await doAdmin.goto(`${servidor.url}/equipe/mais/`);
    await doAdmin.getByRole('link', { name: 'Configurações', exact: true }).tap();
    await estaNaTela(doAdmin, 'admin', CONFIGURACOES);
    await expect(principal(doAdmin)).toContainText('Para entrega no sábado, 02/01, o cliente pede até sexta, 01/01, às 18:00.');
    await doAdmin.screenshot({ path: test.info().outputPath('configuracoes.png'), fullPage: true });
    await conferir(doAdmin, 'Configurações');
    await doAdmin.getByLabel('Hora').fill('14:00');
    await doAdmin.getByLabel('Quando').selectOption('2 dias antes');
    await expect(principal(doAdmin)).toContainText('Para entrega no domingo, 03/01, o cliente pede até sexta, 01/01, às 14:00.');
    await doAdmin.getByRole('button', { name: 'Salvar' }).tap();
    await estaNaTela(doAdmin, 'admin', ['Mais', '/equipe/mais/']);
    await expect(doAdmin.getByText('Horário limite salvo.')).toBeVisible();
    await doAdmin.getByRole('link', { name: 'Configurações', exact: true }).tap();
    await expect(doAdmin.getByLabel('Hora')).toHaveValue('14:00');
  } finally {
    await outro.close();
  }

  // Ao voltar para o app, como quem troca de janela.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  await expect.poll(async () => (await datas()).join()).not.toMatch(/01\/01|02\/01/);
  expect((await datas()).join()).toContain('03/01');
});
