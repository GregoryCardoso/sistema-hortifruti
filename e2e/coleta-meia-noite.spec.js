// 1.10b, critério 7: a meia-noite passa com o celular na mão. O servidor é de verdade, e o relógio dele e o do celular andam juntos.
const { test, expect } = require('@playwright/test');
const { esperarApp } = require('./helpers');
const { principal, campo, conferir } = require('./loja');
const { estaNaTela, item } = require('./telas');
const { COLETA, LANCAR, ANULAR, CAIXA, abrirColetas, diaEMes, tituloDo, linhas, lancados, lancar, irLancar, escolherProduto, escolherFornecedor, esperarFila } = require('./coletas');

const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;
// A próxima meia-noite de São Paulo (03:00 em UTC): convites e sessões criados agora continuam valendo.
const MEIA_NOITE = Math.ceil((Date.now() - 3 * 60 * MINUTO) / DIA) * DIA + 3 * 60 * MINUTO;
const dia = (dias) => new Date(MEIA_NOITE - 4 * 60 * MINUTO + dias * DIA).toISOString().slice(0, 10);
// Vistos às 23:50: hoje, ontem e o que vira hoje à meia-noite.
const [HOJE, ONTEM, AMANHA] = [dia(0), dia(-1), dia(1)];

let adiantado = 0;
const agora = () => Date.now() + adiantado;
let tudo;
let contas, servidor, sql, rui, celular, gravar;
test.beforeAll(async () => {
  tudo = await abrirColetas({ now: () => new Date(agora()) });
  ({ contas, servidor, sql, rui, celular, gravar } = tudo);
});
test.beforeEach(async () => {
  await sql('truncate coletas, encomendas cascade');
  adiantado = MEIA_NOITE - 10 * MINUTO - Date.now();
});
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

async function noCelular(browser, pessoa) {
  const { page, context } = await celular(browser, pessoa);
  await page.clock.install({ time: agora() });
  return { page, context };
}
// De 23:50 para 00:10.
async function passarMeiaNoite(page) {
  adiantado += 20 * MINUTO;
  await page.clock.fastForward(20 * MINUTO);
}
// `dias` contados de `HOJE`, ao meio-dia.
async function lancado(pessoa, dados, dias = 0) {
  const id = await gravar(pessoa, dados);
  await sql('update coletas set lancado_em = $2, recebido_em = $2 where id = $1', [id, new Date(MEIA_NOITE - DIA / 2 + dias * DIA)]);
  return id;
}
const anulados = () => sql('select quantidade::int as qtd, motivo_anulacao as motivo, anulado_em from coletas where anulado_em is not null');
async function abrirColeta(page, papel) {
  await page.goto(servidor.url + COLETA[1]);
  await estaNaTela(page, papel, COLETA);
  await expect(tituloDo(page, HOJE)).toBeVisible();
}
async function escolherMotivo(page) {
  await page.getByRole('radio', { name: 'Quantidade errada' }).check();
  await page.getByRole('button', { name: 'Anular lançamento' }).tap();
}

for (const papel of ['funcionario', 'admin']) {
  test(`${papel}: a lista de hoje aberta às 23:50 leva a Lançar e a Anular do mesmo dia às 00:10`, async ({ browser }) => {
    const pessoa = papel === 'admin' ? contas.admin : rui;
    await lancado(rui, { quantidade: 6 });
    const { page } = await noCelular(browser, pessoa);
    await abrirColeta(page, papel);
    await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 6, de João`]);
    await passarMeiaNoite(page);
    // A tela ainda mostra o que mostrava. O toque é nela.
    await page.getByRole('link', { name: /^Tomate italiano/ }).tap();
    await estaNaTela(page, papel, LANCAR);
    await expect(lancados(page)).toHaveText(/^6 de João, 12:00, (você|Rui)CorrigirAnular$/);
    await expect(principal(page)).toContainText(`O que você lançar agora entra em hoje`);
    await expect(principal(page)).toContainText(diaEMes(AMANHA));
    await conferir(page, 'Lançar depois da meia-noite');
    await principal(page).getByRole('link', { name: /^Anular 6 de João/ }).tap();
    await estaNaTela(page, papel, ANULAR);
    // "Voltar" e recarregar não perdem o dia.
    await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
    await estaNaTela(page, papel, LANCAR);
    await expect(lancados(page)).toHaveCount(1);
    await principal(page).getByRole('link', { name: /^Anular 6 de João/ }).tap();
    await estaNaTela(page, papel, ANULAR);
    await page.reload();
    await expect(principal(page)).toContainText(/6 de João, 12:00/);
    await escolherMotivo(page);
    await estaNaTela(page, papel, LANCAR);
    await expect(page.getByText('Lançamento anulado.')).toBeVisible();
    await expect(lancados(page)).toContainText('Anulado: Quantidade errada');
    const [k, ...mais] = await anulados();
    expect([k.qtd, k.motivo, mais.length, k.anulado_em.getTime() > MEIA_NOITE]).toEqual([6, 'Quantidade errada', 0, true]);
    await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
    await expect(tituloDo(page, AMANHA)).toBeVisible();
    await expect(principal(page)).toContainText('Nada lançado neste dia.');
  });
}

test('Anular já aberto às 23:50 e confirmado às 00:10: anula o de ontem', async ({ browser }) => {
  await lancado(rui, { quantidade: 6 });
  const { page } = await noCelular(browser, rui);
  await abrirColeta(page, 'funcionario');
  await page.getByRole('link', { name: /^Tomate italiano/ }).tap();
  await principal(page).getByRole('link', { name: /^Anular 6 de João/ }).tap();
  await estaNaTela(page, 'funcionario', ANULAR);
  await expect(principal(page)).toContainText(/6 de João/);
  await passarMeiaNoite(page);
  await escolherMotivo(page);
  await estaNaTela(page, 'funcionario', LANCAR);
  await expect(lancados(page)).toContainText('Anulado: Quantidade errada');
  expect(await anulados()).toHaveLength(1);
});

test('o de ontem, aberto às 23:50, já não é do funcionário às 00:10: nada é anulado, e a tela explica; o admin continua anulando', async ({ browser }) => {
  await lancado(rui, { quantidade: 6 }, -1);
  const abrirOntem = async (pessoa, papel) => {
    const { page } = await noCelular(browser, pessoa);
    await abrirColeta(page, papel);
    const campoDoDia = page.getByLabel('Dia da coleta');
    if (papel === 'admin') await campoDoDia.fill(ONTEM);
    else await campoDoDia.selectOption(ONTEM);
    await expect(tituloDo(page, ONTEM)).toBeVisible();
    await page.getByRole('link', { name: /^Tomate italiano/ }).tap();
    await principal(page).getByRole('link', { name: /^Anular 6 de João/ }).tap();
    await estaNaTela(page, papel, ANULAR);
    await expect(principal(page)).toContainText(/6 de João/);
    return page;
  };
  const doRui = await abrirOntem(rui, 'funcionario');
  const doAdmin = await abrirOntem(contas.admin, 'admin');
  adiantado += 20 * MINUTO;
  for (const page of [doRui, doAdmin]) await page.clock.fastForward(20 * MINUTO);
  await escolherMotivo(doRui);
  await expect(principal(doRui)).toContainText('Lançamento não encontrado.');
  expect(await anulados()).toEqual([]);
  await conferir(doRui, 'fora da janela');
  await item(doRui, 'Coleta').tap();
  await expect(tituloDo(doRui, AMANHA)).toBeVisible();
  await escolherMotivo(doAdmin);
  await estaNaTela(doAdmin, 'admin', LANCAR);
  expect(await anulados()).toHaveLength(1);
});

for (const [caso, chegou] of [['a resposta se perde', true], ['não há internet', false]]) {
  test(`lançado às 23:50, ${caso}, e às 00:10 vai sozinho: uma linha só, no dia em que foi pego`, async ({ browser }) => {
    test.setTimeout(60_000);
    const { page, context } = await noCelular(browser, rui);
    await abrirColeta(page, 'funcionario');
    // Na primeira visita ao app.
    await esperarApp(page);
    await irLancar(page).tap();
    await escolherProduto(page, CAIXA);
    await campo(page, CAIXA).fill('6');
    await escolherFornecedor(page, 'João');
    if (chegou) {
      servidor.antes = (req, res) => {
        if (req.method === 'POST') res.end = () => res.destroy();
        return false;
      };
    } else await context.setOffline(true);
    await lancar(page).tap();
    await estaNaTela(page, 'funcionario', COLETA);
    await expect(page.getByText('Lançado: 6 Caixa de Tomate italiano, de João.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Aguardando envio (1)' })).toContainText(`${diaEMes(HOJE)}, 23:5`);
    await expect.poll(async () => (await sql('select 1 from coletas')).length).toBe(chegou ? 1 : 0);
    await passarMeiaNoite(page);
    servidor.antes = null;
    await context.setOffline(false);
    // O envio que falhou não é repetido na hora: vai na próxima tentativa, em até 20 segundos.
    await esperarFila(page, 0, 30_000);
    await expect(page.getByText(/primeiro envio/)).toHaveCount(0);
    const [k, ...mais] = await sql('select quantidade::int as qtd, lancado_em, recebido_em from coletas');
    expect([k.qtd, mais.length]).toEqual([6, 0]);
    // A hora é a do primeiro toque, e a chegada, a de quando chegou.
    expect(Math.abs(k.lancado_em.getTime() - (MEIA_NOITE - 10 * MINUTO))).toBeLessThan(MINUTO);
    expect(k.recebido_em.getTime() > MEIA_NOITE).toBe(!chegou);
    await expect(tituloDo(page, AMANHA)).toBeVisible();
    await expect(principal(page)).toContainText('Nada lançado neste dia.');
    await page.getByLabel('Dia da coleta').selectOption(HOJE);
    await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 6, de João`]);
  });
}

test('Lançar aberto às 23:50 e tocado pela primeira vez às 00:10: entra no dia novo', async ({ browser }) => {
  const { page } = await noCelular(browser, rui);
  await abrirColeta(page, 'funcionario');
  await irLancar(page).tap();
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('6');
  await escolherFornecedor(page, 'João');
  await passarMeiaNoite(page);
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  await expect(tituloDo(page, AMANHA)).toBeVisible();
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 6, de João`]);
});
