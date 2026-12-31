// Etapa 1.9c: Somar por produto, a partir de Pedidos. Em 360 px, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, esperarApp } = require('./helpers');
const { LONGO, EMITIR, principal, conferir, abrirLoja } = require('./loja');
const { estaNaTela, item, titulo } = require('./telas');

const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const SOMA = ['Somar por produto', '/equipe/pedidos/por-produto/'];
const AGUARDANDO = ['Itens aguardando', '/equipe/pedidos/aguardando/'];
const RESOLVER = ['Resolver item', '/equipe/hoje/item/'];
const NOTA = ['Nota', '/equipe/notas/ver/'];
const CANCELAR = ['Cancelar nota', '/equipe/notas/cancelar/'];
const TOMATE = 'Tomate italiano, Caixa (20 kg)';
const EXPLICA = 'Só os pedidos que ainda não viraram nota emitida, de todos os clientes.';

let loja;
let contas, servidor, sql, vinculo, novaPessoa;
let unidadeId;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, vinculo, novaPessoa } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  unidadeId = (await sql("select id from unidades where nome = 'Caixa'"))[0].id;
});
// O relógio é o de verdade. Um teste não pode começar em um dia e acabar no outro.
test.beforeEach(async () => {
  const [{ falta }] = await sql("select extract(epoch from date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day' - (now() at time zone 'America/Sao_Paulo'))::float as falta");
  if (falta > 180) return;
  test.setTimeout(test.info().timeout + 190_000);
  await new Promise((resolve) => setTimeout(resolve, (falta + 1) * 1000));
});
const outros = [];
test.afterEach(async () => {
  await Promise.all(outros.splice(0).map((c) => c.close()));
  // Nada fica pendente para o próximo teste.
  await sql("update pedidos set status = 'cancelado'");
});
test.afterAll(() => loja?.fechar());

async function doAdmin(browser) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, contas.admin);
  return { context, page: await context.newPage() };
}
const diaDaqui = async (dias) => (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + $1::int)::text as dia", [dias]))[0].dia;
const caixas = async (quantidade) => ({ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade, precoCentavos: 7500 });
const quilos = async (quantidade) => ({ produtoUnidadeId: await vinculo('Tomate italiano', 'Kg'), quantidade, precoCentavos: 450 });
const escrito = (nome, quantidade = 2) => ({ nome, unidadeId, quantidade });
async function pedir(context, { clienteId }, dia, dados) {
  const [{ id: enderecoId }] = await sql('select id from enderecos where cliente_id = $1 and ativo', [clienteId]);
  const id = randomUUID();
  const res = await context.request.post(`${servidor.url}/api/pedir-para/${clienteId}/pedidos`, { headers: { Origin: servidor.url }, data: { id, dataEntrega: await diaDaqui(dia), enderecoId, itens: [], ...dados } });
  expect(res.status()).toBe(201);
  const [nota] = await sql("select n.id, lpad(n.numero::text, 4, '0') as numero from pedidos p join notas n on n.id = p.nota_id where p.id = $1", [id]);
  return nota;
}
const link = (page, name) => page.getByRole('link', { name, exact: true });
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const campoData = (page) => page.getByLabel('Data da entrega');
const linhas = (page) => principal(page).getByRole('listitem');
const foto = (page, nome, fullPage = true) => page.screenshot({ path: test.info().outputPath(`${nome}.png`), fullPage });
async function abrirPedidos(page) {
  await page.goto(servidor.url + PEDIDOS[1]);
  await estaNaTela(page, 'admin', PEDIDOS);
}
async function irSomar(page) {
  await link(page, 'Somar por produto').tap();
  await estaNaTela(page, 'admin', SOMA);
}
async function voltar(page) {
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
}

test('soma de vários clientes, a data que vai e volta com a busca, resolver, emitir, reabrir e cancelar', async ({ browser }) => {
  test.setTimeout(90_000);
  const [ana, beto] = [await novaPessoa('Ana'), await novaPessoa('Beto')];
  const { page, context } = await doAdmin(browser);
  const daAna = await pedir(context, ana, 1, { itens: [await caixas(10), await quilos(0.1)] });
  await pedir(context, ana, 5, { itens: [await caixas(4), await quilos(0.2)] });
  await pedir(context, beto, 1, { itens: [await caixas(6)], itensDigitados: [escrito('jiló')] });
  await abrirPedidos(page);
  await irSomar(page);
  await expect(item(page, 'Pedidos')).toHaveAttribute('aria-current', 'true');
  await expect(linhas(page)).toHaveText([`${TOMATE}20, de 2 clientesEncomendar`, 'Tomate italiano, Kg0,3, de 1 clienteEncomendar']);
  await expect(principal(page)).toContainText('1 item aguardando não entra na soma.');
  await expect(principal(page)).toContainText(EXPLICA);
  await expect(principal(page)).not.toContainText('R$');

  // A data escolhida aqui continua em Pedidos, com a busca de antes, e a de lá vem para cá.
  await voltar(page);
  await page.getByLabel('Buscar cliente').fill('ana');
  await campoData(page).fill(await diaDaqui(5));
  await irSomar(page);
  await expect(campoData(page)).toHaveValue(await diaDaqui(5));
  await expect(linhas(page)).toHaveText([`${TOMATE}4, de 1 clienteEncomendar`, 'Tomate italiano, Kg0,2, de 1 clienteEncomendar']);
  await expect(principal(page)).not.toContainText('aguardando');
  await campoData(page).fill(await diaDaqui(1));
  await expect(linhas(page)).toHaveText([`${TOMATE}16, de 2 clientesEncomendar`, 'Tomate italiano, Kg0,1, de 1 clienteEncomendar']);
  await conferir(page, 'soma com data');
  await foto(page, 's1-com-data');
  await voltar(page);
  await expect(page.getByLabel('Buscar cliente')).toHaveValue('ana');
  await expect(campoData(page)).toHaveValue(await diaDaqui(1));
  await irSomar(page);
  await botao(page, 'Todas as datas').tap();
  await expect(campoData(page)).toBeFocused();
  await expect(linhas(page)).toHaveCount(2);
  await voltar(page);
  await expect(campoData(page)).toHaveValue('');
  await page.getByLabel('Buscar cliente').fill('');

  await link(page, '1 item aguardando').tap();
  await estaNaTela(page, 'admin', AGUARDANDO);
  await linhas(page).getByRole('link').tap();
  await estaNaTela(page, 'admin', RESOLVER);
  await page.getByRole('radio', { name: 'Aceitar só desta vez' }).check();
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'admin', AGUARDANDO);
  await voltar(page);
  await irSomar(page);
  await expect(linhas(page)).toHaveText(['jiló, Caixa2, de 1 clienteSó desta vezEncomendar', `${TOMATE}20, de 2 clientesEncomendar`, 'Tomate italiano, Kg0,3, de 1 clienteEncomendar']);
  await expect(principal(page)).not.toContainText('aguardando');
  await voltar(page);

  await link(page, `Emitir nota ${daAna.numero}`).tap();
  await estaNaTela(page, 'admin', EMITIR);
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await irSomar(page);
  await expect(linhas(page)).toHaveText([/^jiló/, `${TOMATE}10, de 2 clientesEncomendar`, 'Tomate italiano, Kg0,2, de 1 clienteEncomendar']);

  await item(page, 'Notas').tap();
  await principal(page).getByRole('link').filter({ hasText: `Nota ${daAna.numero}` }).tap();
  await estaNaTela(page, 'admin', NOTA);
  await botao(page, 'Reabrir nota').tap();
  await page.getByRole('dialog').getByRole('button', { name: /^Sim/ }).tap();
  await expect(link(page, 'Emitir nota')).toBeVisible();
  await item(page, 'Pedidos').tap();
  await irSomar(page);
  await expect(linhas(page)).toHaveText([/^jiló/, `${TOMATE}20, de 2 clientesEncomendar`, 'Tomate italiano, Kg0,3, de 1 clienteEncomendar']);

  await voltar(page);
  await link(page, `Ver nota ${daAna.numero}`).tap();
  await estaNaTela(page, 'admin', NOTA);
  await link(page, 'Cancelar nota').tap();
  await estaNaTela(page, 'admin', CANCELAR);
  await page.getByLabel('Motivo').fill('Choveu');
  await botao(page, 'Cancelar nota').tap();
  await estaNaTela(page, 'admin', NOTA);
  await item(page, 'Pedidos').tap();
  await irSomar(page);
  await expect(linhas(page)).toHaveText([/^jiló/, `${TOMATE}10, de 2 clientesEncomendar`, 'Tomate italiano, Kg0,2, de 1 clienteEncomendar']);
});

test('vazia, muitos produtos com nomes longos, a 200%, com teclado, e sem internet', async ({ browser }) => {
  test.setTimeout(60_000);
  const caio = await novaPessoa('Caio');
  const { page, context } = await doAdmin(browser);
  await page.goto(servidor.url + SOMA[1]);
  await estaNaTela(page, 'admin', SOMA);
  await expect(principal(page)).toHaveText(`Ver estoque${EXPLICA}A chegar é a soma de todas as encomendas, de qualquer data.Data da entregaMostrando todas as datas.Nenhum item para somar.`);
  await foto(page, 's2-vazia');

  await pedir(context, caio, 1, { itens: [await caixas(99999), await quilos(99999.999)], itensDigitados: [...Array(18)].map((_, i) => escrito(`${i} ${LONGO}${LONGO}`.slice(0, 80), 99999)) });
  await sql("update pedido_itens i set situacao = 'ok' from pedidos p where p.id = i.pedido_id and p.status = 'enviado' and i.nome not like '17 %'");
  await page.reload();
  await expect(linhas(page)).toHaveCount(19);
  await expect(linhas(page).last()).toHaveText('Tomate italiano, Kg99999,999, de 1 clienteEncomendar');
  await conferir(page, 'soma com nomes longos');
  await foto(page, 's3-longa');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await foto(page, 's4-longa-200', false);
  await linhas(page).last().scrollIntoViewIfNeeded();
  await foto(page, 's5-fim-200', false);
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  await campoData(page).fill(await diaDaqui(2));
  await expect(principal(page)).toContainText('Nenhum item para somar neste dia.');

  // Só com o teclado: limpar a data, voltar e entrar de novo.
  await botao(page, 'Todas as datas').focus();
  await page.keyboard.press('Enter');
  await expect(campoData(page)).toBeFocused();
  await expect(linhas(page)).toHaveCount(19);
  await link(page, 'Voltar').focus();
  await page.keyboard.press('Enter');
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(titulo(page)).toBeFocused();
  await link(page, 'Somar por produto').focus();
  await page.keyboard.press('Enter');
  await estaNaTela(page, 'admin', SOMA);
  await expect(titulo(page)).toBeFocused();

  await esperarApp(page);
  await context.setOffline(true);
  await campoData(page).fill(await diaDaqui(3));
  await expect(principal(page)).toContainText(TEXTOS.semInternet);
  await expect(linhas(page)).toHaveCount(0);
  await context.setOffline(false);
  await expect(principal(page)).toContainText('Nenhum item para somar neste dia.');
});
