// Etapa 2.1a: a rota no celular, com banco de verdade: ver Entregas, sair com várias notas, abrir uma e o mapa.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { voltarParaFrente } = require('./contas');
const { naFila, esperarFila } = require('./coletas');
const { principal, alerta, conferir, abrirLoja } = require('./loja');
const { SEGREDO, comoDoCelular, desenhar, olhar } = require('./fotos');
const { estaNaTela } = require('./telas');

const ENTREGAS = ['Entregas', '/equipe/entregas/'];
const SAIR = ['Sair para a rota', '/equipe/entregas/sair/'];
const ENTREGA = ['Entrega', '/equipe/entregas/ver/'];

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
  await sql('truncate notas cascade');
  const [{ falta }] = await sql("select extract(epoch from date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day' - (now() at time zone 'America/Sao_Paulo'))::float as falta");
  if (falta > 90) return;
  test.setTimeout(test.info().timeout + 100_000);
  await new Promise((resolve) => setTimeout(resolve, (falta + 1) * 1000));
});
const outros = [];
test.afterEach(() => {
  servidor.antes = null;
  return Promise.all(outros.splice(0).map((c) => c.close()));
});
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
const lojas = new Map();
// Uma nota emitida, com um pedido de quatro caixas.
async function nota(nome, { dia = 0, status = 'confirmada', rua } = {}) {
  if (!lojas.has(nome)) lojas.set(nome, await novaPessoa(nome, rua && { ruas: [rua] }));
  const { clienteId, telefone } = lojas.get(nome);
  const [{ id }] = await sql(
    `insert into notas (cliente_id, endereco_id, data_entrega, status)
     select $1, e.id, (now() at time zone 'America/Sao_Paulo')::date + $2::int, $3 from enderecos e where e.cliente_id = $1 limit 1 returning id`,
    [clienteId, dia, status]
  );
  const pedido = randomUUID();
  await sql('insert into pedidos (id, nota_id, criado_por) select $1, $2, id from perfis where telefone = $3', [pedido, id, telefone]);
  await sql("insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario) values ($1, $2, 'Tomate italiano', 'Caixa', 4, 4, 75)", [pedido, await vinculo('Tomate italiano', 'Caixa')]);
  return id;
}
const situacoes = async (...ids) => (await sql('select id, status from notas')).filter(({ id }) => ids.includes(id)).map(({ status }) => status);
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const cartaoDe = (page, nome) => principal(page).getByRole('link').filter({ hasText: `Loja de ${nome}` });
const marcar = (page, nome) => page.getByRole('checkbox', { name: `Loja de ${nome}`, exact: true });

for (const papel of ['funcionario', 'admin']) {
  test(`${papel}: sai com duas notas, com toque duplo, abre uma e vê o mapa; a de fora da janela só o admin vê`, async ({ browser }) => {
    const [ana, bia, caio, longe] = [await nota('Ana', { rua: 'Praça São João, 5 & fundos' }), await nota('Bia', { dia: 1 }), await nota('Caio', { dia: -1 }), await nota('Longe', { dia: 4 })];
    const { page } = await celular(browser, papel === 'admin' ? contas.admin : rui);
    await page.goto(servidor.url + ENTREGAS[1]);
    await estaNaTela(page, papel, ENTREGAS);
    await expect(principal(page).getByRole('heading', { level: 3 })).toHaveText([/^Atrasadas$/, /^Hoje, /, /^Amanhã, /, ...(papel === 'admin' ? [/, \d\d\/\d\d$/] : [])]);
    await expect(cartaoDe(page, 'Longe')).toHaveCount(papel === 'admin' ? 1 : 0);
    await conferir(page, 'Entregas');

    await page.getByRole('link', { name: 'Sair para a rota' }).tap();
    await estaNaTela(page, papel, SAIR);
    await botao(page, 'Sair para a rota').tap();
    await expect(alerta(page)).toHaveText('Marque ao menos uma nota.');
    await marcar(page, 'Ana').check();
    await marcar(page, 'Caio').check();
    await conferir(page, 'Sair para a rota');
    await botao(page, 'Sair com 2 notas').dblclick();
    await estaNaTela(page, papel, ENTREGAS);
    await expect(page.getByText('2 notas saíram para a rota.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Em rota (2)' })).toBeVisible();
    expect([await situacoes(ana, caio), await situacoes(bia, longe)]).toEqual([['em_rota', 'em_rota'], ['confirmada', 'confirmada']]);
    expect((await sql('select h.status_antes, h.status_depois, p.papel from nota_historico h join perfis p on p.id = h.feito_por')).map(Object.values)).toEqual(Array(2).fill(['confirmada', 'em_rota', papel]));

    await page.waitForTimeout(600);
    await cartaoDe(page, 'Ana').tap();
    await estaNaTela(page, papel, ENTREGA);
    await expect(principal(page)).toContainText('Portão azul');
    await expect(principal(page)).toContainText('Total R$ 300,00');
    await expect(principal(page)).not.toContainText(/por Ana|Histórico/);
    const mapa = new URL(await page.getByRole('link', { name: 'Abrir mapa' }).getAttribute('href'));
    expect([mapa.host, mapa.searchParams.get('query')]).toEqual(['www.google.com', 'Praça São João, 5 & fundos']);
    await conferir(page, 'Entrega');
    await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
    await estaNaTela(page, papel, ENTREGAS);
  });
}

test('a nota reaberta com a tela aberta: nada se move, nenhuma sai, e as outras marcas ficam', async ({ browser }) => {
  const [ana, bia] = [await nota('Ana'), await nota('Bia')];
  const { page } = await celular(browser, rui);
  await page.goto(servidor.url + SAIR[1]);
  await marcar(page, 'Ana').check();
  await marcar(page, 'Bia').check();
  await sql("update notas set status = 'aberta' where id = $1", [ana]);
  await nota('Dora', { dia: -1 });
  await voltarParaFrente(page);
  await page.waitForTimeout(500);
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  await botao(page, 'Sair com 2 notas').tap();
  await expect(alerta(page)).toContainText('não está mais emitida. Nenhuma saiu.');
  expect(await situacoes(bia)).toEqual(['confirmada']);
  await expect(marcar(page, 'Ana')).toHaveCount(0);
  await expect(marcar(page, 'Dora')).not.toBeChecked();
  await expect(marcar(page, 'Bia')).toBeChecked();
  await botao(page, 'Sair com 1 nota').tap();
  await expect(page.getByText('1 nota saiu para a rota.')).toBeVisible();
  expect(await situacoes(bia)).toEqual(['em_rota']);
});

test('resposta perdida ao sair: tentar de novo não grava duas vezes', async ({ browser }) => {
  const id = await nota('Ana');
  const { page } = await celular(browser, rui);
  await page.goto(servidor.url + SAIR[1]);
  await marcar(page, 'Ana').check();
  await page.route('**/api/entregas/sair', async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await botao(page, 'Sair com 1 nota').tap();
  await expect(alerta(page)).toBeVisible();
  await expect(marcar(page, 'Ana')).toBeChecked();
  expect(await situacoes(id)).toEqual(['em_rota']);
  await botao(page, 'Sair com 1 nota').tap();
  await estaNaTela(page, 'funcionario', ENTREGAS);
  expect(await sql('select 1 from nota_historico')).toHaveLength(1);
});

test('de Hoje, "Abrir em Entregas" leva à entrega, que sai para a rota ali mesmo', async ({ browser }) => {
  const id = await nota('Ana');
  const { page } = await celular(browser, rui);
  await page.goto(`${servidor.url}/equipe/hoje/nota/?id=${id}`);
  await page.getByRole('link', { name: 'Abrir em Entregas' }).tap();
  await estaNaTela(page, 'funcionario', ENTREGA);
  await botao(page, 'Sair para a rota').tap();
  await expect(page.getByText(/^Nota \d{4} saiu para a rota\.$/)).toBeVisible();
  await expect(principal(page)).toContainText('Em rota');
  await expect(botao(page, 'Sair para a rota')).toHaveCount(0);
  expect(await situacoes(id)).toEqual(['em_rota']);
});

test('uma nota que muda de seção no meio do toque abre a certa ou nada', async ({ browser }) => {
  const [ana] = [await nota('Ana'), await nota('Bia'), await nota('Caio')];
  const { page } = await celular(browser, rui);
  await page.goto(servidor.url + ENTREGAS[1]);
  const alvo = cartaoDe(page, 'Bia');
  await expect(alvo).toBeVisible();
  await page.waitForTimeout(700);
  const { x, y, width, height } = await alvo.boundingBox();
  await sql("update notas set status = 'em_rota' where id = $1", [ana]);
  await voltarParaFrente(page);
  await expect(page.getByRole('region', { name: 'Em rota (1)' })).toBeVisible();
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await page.waitForTimeout(900);
  await estaNaTela(page, 'funcionario', ENTREGAS);
});

test('2.1b: entrega com foto de celular, resposta perdida no meio; o cliente vê a foto em pé e sem localização', async ({ browser }) => {
  const id = await nota('Ana', { status: 'em_rota' });
  const { page } = await celular(browser, rui);
  await page.goto(`${servidor.url}/equipe/entregas/ver/?id=${id}`);
  const original = comoDoCelular(await desenhar(page, { largura: 2400, altura: 1200 }));
  const abriu = page.waitForEvent('filechooser');
  await botao(page, 'Tirar foto e entregar').tap();
  await (await abriu).setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: original });
  await expect(page.getByAltText('Foto que você tirou')).toBeInViewport();
  await conferir(page);
  // Trocar de tela e voltar não perde a foto.
  await page.getByRole('link', { name: 'Hoje', exact: true }).tap();
  await expect(page.getByAltText('Foto que você tirou')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByAltText('Foto que você tirou')).toBeVisible();
  servidor.antes = (req, res) => {
    if (req.method === 'PUT') res.end = () => res.destroy();
    return false;
  };
  await botao(page, 'Entregar').tap();
  await estaNaTela(page, 'funcionario', ENTREGAS);
  await expect(page.getByText(/^Entrega da nota \d{4} guardada\.$/)).toBeVisible();
  await expect.poll(() => situacoes(id)).toEqual(['entregue']);
  expect(await naFila(page)).toHaveLength(1);
  servidor.antes = null;
  await voltarParaFrente(page);
  await esperarFila(page);
  await expect(page.getByRole('region', { name: 'Entregues hoje (1)' })).toBeVisible();
  expect(await situacoes(id)).toEqual(['entregue']);
  expect(await sql('select 1 from nota_fotos')).toHaveLength(1);

  const cliente = await celular(browser, lojas.get('Ana'));
  const [{ id: pedido }] = await sql('select id from pedidos where nota_id = $1', [id]);
  await cliente.page.goto(`${servidor.url}/cliente/pedidos/ver/?id=${pedido}`);
  const foto = cliente.page.getByRole('button', { name: /^Foto da entrega/ });
  await expect(foto).toBeVisible();
  const url = await foto.locator('img').evaluate((img) => img.src);
  // Orientação 6: a foto deitada foi girada para ficar em pé.
  expect(await olhar(cliente.page, url)).toMatchObject({ tamanho: [800, 1600] });
  expect((await (await cliente.context.request.get(url)).body()).includes(SEGREDO)).toBe(false);
  await conferir(cliente.page);
  await foto.tap();
  await expect(cliente.page.getByRole('dialog', { name: 'Foto da entrega' })).toBeVisible();
  await botao(cliente.page, 'Fechar').tap();
});
