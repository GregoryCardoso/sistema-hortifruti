// Etapa 1.9b: emitir a nota por Pedidos, mudar a data, e duas notas no mesmo dia só com o "sim" do admin. Em 360 px, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { voltarParaFrente } = require('./contas');
const { EMITIR, LONGO, principal, alerta, conferir, conferirPergunta, abrirLoja } = require('./loja');
const { estaNaTela, item } = require('./telas');

const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const NOTAS = ['Notas', '/equipe/notas/'];
const NOTA = ['Nota', '/equipe/notas/ver/'];
const PEDIDO = ['Pedido', '/cliente/pedidos/ver/'];

let loja;
let contas, servidor, sql, vinculo, novaPessoa;
let rui;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, vinculo, novaPessoa } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  rui = await contas.convidar('Rui', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
});
// O relógio é o de verdade. Um teste não pode começar em um dia e acabar no outro.
test.beforeEach(async () => {
  const [{ falta }] = await sql("select extract(epoch from date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day' - (now() at time zone 'America/Sao_Paulo'))::float as falta");
  if (falta > 120) return;
  test.setTimeout(test.info().timeout + 130_000);
  await new Promise((resolve) => setTimeout(resolve, (falta + 1) * 1000));
});
const outros = [];
test.afterEach(async () => {
  await Promise.all(outros.splice(0).map((c) => c.close()));
  // Nada fica pendente para o próximo teste.
  await sql("update pedidos set status = 'cancelado'");
});
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
const mandar = (context, metodo, caminho, data) => context.request[metodo](`${servidor.url}/api${caminho}`, { headers: { Origin: servidor.url }, data });
const ler = async (context, caminho) => (await (await context.request.get(`${servidor.url}/api${caminho}`)).json()).data;
const diaDaqui = async (dias) => (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + $1::int)::text as dia", [dias]))[0].dia;
const diaEMes = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
async function pedir(context, { clienteId }, dia, quantidade = 8) {
  const [{ id: enderecoId }] = await sql('select id from enderecos where cliente_id = $1', [clienteId]);
  const id = randomUUID();
  const itens = [{ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade, precoCentavos: 7500 }];
  const res = await mandar(context, 'post', `/pedir-para/${clienteId}/pedidos`, { id, dataEntrega: await diaDaqui(dia), enderecoId, itens });
  expect([res.status(), (await res.json()).error]).toEqual([201, undefined]);
  const [{ nota_id: notaId, numero }] = await sql('select p.nota_id, n.numero from pedidos p join notas n on n.id = p.nota_id where p.id = $1', [id]);
  return { id, notaId, numero: String(numero).padStart(4, '0') };
}
async function emitirPelaApi(context, notaId) {
  const { marca } = (await ler(context, `/notas/${notaId}`)).nota;
  expect((await mandar(context, 'post', `/notas/${notaId}/confirmar`, { marca })).status()).toBe(200);
}
const notasDe = ({ clienteId }) => sql('select numero, status, data_entrega::text as dia, repetida_no_dia as repetida from notas where cliente_id = $1 order by numero', [clienteId]);
const link = (page, name) => page.getByRole('link', { name, exact: true });
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const pergunta = (page) => page.getByRole('dialog');
const campoData = (page) => page.getByLabel('Data da entrega');
const foto = (page, nome, fullPage = true) => page.screenshot({ path: test.info().outputPath(`${nome}.png`), fullPage });
async function irEmitir(page, { numero }) {
  await page.goto(servidor.url + PEDIDOS[1]);
  await link(page, `Emitir nota ${numero}`).tap();
  await estaNaTela(page, 'admin', EMITIR);
  await expect(campoData(page)).toBeVisible();
}

test('dois toques emitem no dia do pedido; com data nova, o cliente, o funcionário e o histórico mostram a mudança', async ({ browser }) => {
  test.setTimeout(60_000);
  const [ana, beto] = [await novaPessoa('Ana'), await novaPessoa('Beto')];
  const { page, context } = await celular(browser, contas.admin);
  const [daAna, doBeto] = [await pedir(context, ana, 1), await pedir(context, beto, 1, 3)];
  const [amanha, depois] = [await diaDaqui(1), await diaDaqui(2)];
  await page.goto(servidor.url + PEDIDOS[1]);
  await page.getByLabel('Buscar cliente').fill('beto');
  await expect(link(page, `Emitir nota ${daAna.numero}`)).toHaveCount(0);
  await foto(page, 'e1-pedidos');
  await conferir(page, 'pedidos com emitir');
  await link(page, `Emitir nota ${doBeto.numero}`).tap();
  await estaNaTela(page, 'admin', EMITIR);
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(page.getByText(new RegExp(`^Nota ${doBeto.numero} emitida para .+, ${diaEMes(amanha)}\\.$`))).toBeVisible();
  // O que estava escolhido em Pedidos continua, e o cartão sumiu.
  await expect(page.getByLabel('Buscar cliente')).toHaveValue('beto');
  await expect(principal(page)).toContainText('Nenhum');
  expect(await notasDe(beto)).toMatchObject([{ status: 'confirmada', dia: amanha }]);

  const { page: dele } = await celular(browser, rui);
  await dele.goto(`${servidor.url}/equipe/hoje/`);
  await campoData(dele).selectOption(amanha);
  await expect(principal(dele)).toContainText('Loja de Ana');

  await page.getByLabel('Buscar cliente').fill('');
  await link(page, `Emitir nota ${daAna.numero}`).tap();
  await expect(campoData(page)).toHaveValue(amanha);
  await foto(page, 'e2-emitir');
  await conferir(page, 'emitir');
  await campoData(page).fill(await diaDaqui(15));
  await botao(page, 'Emitir nota').tap();
  await expect(principal(page)).toContainText(/Escolha uma data de \d\d\/\d\d a \d\d\/\d\d\./);
  await expect(campoData(page)).toBeFocused();
  await conferir(page, 'data recusada');
  await campoData(page).fill(depois);
  await expect(principal(page)).toContainText(/O cliente pediu para .+\. O cliente vai ver a data nova\./);
  await foto(page, 'e3-data-nova');
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await foto(page, 'e4-emitida', false);
  expect(await notasDe(ana)).toMatchObject([{ status: 'confirmada', dia: depois, repetida: false }]);

  await voltarParaFrente(dele);
  await expect(principal(dele)).toContainText('Loja de Beto');
  await expect(principal(dele)).not.toContainText('Loja de Ana');
  const { page: cliente } = await celular(browser, ana);
  await cliente.goto(`${servidor.url}${PEDIDO[1]}?id=${daAna.id}`);
  await expect(principal(cliente)).toContainText(`A entrega mudou de ${diaEMes(amanha)} para ${diaEMes(depois)}.`);
  await expect(principal(cliente)).toContainText('Confirmado');
  await expect(principal(cliente)).not.toContainText('Tio do Teste');
  await foto(cliente, 'e5-cliente');
  await conferir(cliente, 'pedido com a data mudada');
  await page.goto(`${servidor.url}${NOTA[1]}?id=${daAna.notaId}`);
  await expect(principal(page)).toContainText(new RegExp(`Emitida por Tio do Teste em .+\\. Entrega de ${diaEMes(amanha)} para ${diaEMes(depois)}\\.`));
  await conferir(page, 'histórico com as datas');
});

test('outra nota no dia novo: mostra, "Ver nota" e voltar mantém a data, "Não" não grava, a que surge depois é perguntada também, e ficam as duas', async ({ browser }) => {
  test.setTimeout(60_000);
  const ana = await novaPessoa('Ana Dois');
  const { page, context } = await celular(browser, contas.admin);
  const [um, dois] = [await pedir(context, ana, 1), await pedir(context, ana, 3, 4)];
  await emitirPelaApi(context, dois.notaId);
  const tresDias = await diaDaqui(3);
  await irEmitir(page, um);
  await expect(principal(page)).not.toContainText('Este cliente já tem');
  await campoData(page).fill(tresDias);
  await expect(principal(page)).toContainText(/Este cliente já tem nota para .+, neste endereço:/);
  await expect(principal(page)).toContainText(new RegExp(`Nota ${dois.numero}\\s*Emitida\\s*R\\$\\s300,00`));
  await foto(page, 'd1-outra-nota');
  await conferir(page, 'outra nota no dia');
  await link(page, `Ver nota ${dois.numero}`).tap();
  await estaNaTela(page, 'admin', NOTA);
  await expect(principal(page)).toContainText(`Nota ${dois.numero}`);
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', EMITIR);
  await expect(campoData(page)).toHaveValue(tresDias);
  await expect(link(page, `Ver nota ${dois.numero}`)).toBeVisible();

  await botao(page, 'Emitir nota').tap();
  await expect(pergunta(page)).toHaveAccessibleName('Ficar com 2 notas para o mesmo dia?');
  await expect(pergunta(page)).toHaveAccessibleDescription(`A nota ${dois.numero} continua separada.`);
  await expect(botao(page, 'Não')).toBeFocused();
  await foto(page, 'd2-pergunta', false);
  await conferirPergunta(page, 'duas notas');
  await botao(page, 'Não').tap();
  await expect(pergunta(page)).toHaveCount(0);
  await expect(botao(page, 'Emitir nota')).toBeFocused();
  expect((await notasDe(ana)).map(({ status }) => status)).toEqual(['aberta', 'confirmada']);

  // Entre a pergunta e o "sim", a outra sai para entrega e a equipe pede mais: nasce a terceira.
  await botao(page, 'Emitir nota').tap();
  await sql("update notas set status = 'em_rota' where id = $1", [dois.notaId]);
  const tres = await pedir(context, ana, 3, 1);
  await botao(page, 'Sim, emitir').tap();
  await expect(pergunta(page)).toHaveCount(0);
  await expect(alerta(page)).toHaveText(`Este cliente já tem outra nota para ${diaEMes(tresDias)} neste endereço. Veja antes de emitir.`);
  await expect(link(page, `Ver nota ${tres.numero}`)).toBeVisible();
  await foto(page, 'd3-surgiu-outra');
  await conferir(page, 'surgiu outra nota');
  await botao(page, 'Emitir nota').tap();
  await expect(pergunta(page)).toHaveAccessibleName('Ficar com 3 notas para o mesmo dia?');
  await expect(pergunta(page)).toHaveAccessibleDescription(`As notas ${dois.numero} e ${tres.numero} continuam separadas.`);
  await botao(page, 'Sim, emitir').evaluate((b) => [b.click(), b.click()]);
  await estaNaTela(page, 'admin', PEDIDOS);
  expect(await notasDe(ana)).toMatchObject([{ status: 'confirmada', dia: tresDias, repetida: true }, { status: 'em_rota', repetida: false }, { status: 'aberta', repetida: false }]);
  expect(await sql("select data_antes::text as de, data_depois::text as para from nota_historico where nota_id = $1 and status_depois = 'confirmada'", [um.notaId])).toEqual([{ de: await diaDaqui(1), para: tresDias }]);

  // O cliente vê os dois pedidos, cada um na sua nota. Recomeçar por Pedidos traz a data da nota.
  const { page: cliente } = await celular(browser, ana);
  await cliente.goto(`${servidor.url}${PEDIDO[1]}?id=${um.id}`);
  await expect(principal(cliente)).toContainText(`Nota ${um.numero}`);
  await expect(principal(cliente)).toContainText(`para ${diaEMes(tresDias)}.`);
  await item(page, 'Notas').tap();
  await estaNaTela(page, 'admin', NOTAS);
  await expect(principal(page).getByRole('link').filter({ hasText: `Nota ${um.numero}` })).toContainText('Emitida');
});

test('só com o teclado, e com nomes e valores longos em letra a 200%', async ({ browser }) => {
  const bia = await novaPessoa('Bia', { ruas: [`${LONGO} ${'com nome comprido '.repeat(4)}`.trim()] });
  await sql('update clientes set nome = $2 where id = $1', [bia.clienteId, `Mercado ${LONGO}${LONGO}`]);
  const { page, context } = await celular(browser, contas.admin);
  const [um, dois] = [await pedir(context, bia, 1, 99999), await pedir(context, bia, 2, 99999)];
  const doisDias = await diaDaqui(2);
  await irEmitir(page, um);
  await campoData(page).fill(doisDias);
  await expect(link(page, `Ver nota ${dois.numero}`)).toBeVisible();
  await conferir(page, 'emitir com nomes longos');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await foto(page, 't1-200');
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  await link(page, `Ver nota ${dois.numero}`).focus();
  await page.keyboard.press('Tab');
  await expect(botao(page, 'Emitir nota')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(botao(page, 'Não')).toBeFocused();
  await conferirPergunta(page, 'pergunta com nomes longos');
  await page.keyboard.press('Escape');
  await expect(pergunta(page)).toHaveCount(0);
  await expect(botao(page, 'Emitir nota')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(botao(page, 'Não')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(botao(page, 'Sim, emitir')).toBeFocused();
  await page.keyboard.press('Enter');
  await estaNaTela(page, 'admin', PEDIDOS);
  expect(await notasDe(bia)).toMatchObject([{ status: 'confirmada', dia: doisDias, repetida: true }, { status: 'aberta', dia: doisDias }]);
});
