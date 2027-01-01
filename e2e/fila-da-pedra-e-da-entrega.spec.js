// Etapas 2.6a e 2.6b: vender na pedra e entregar sem internet. Servidor, banco, service worker e fila do aparelho de verdade, em 360 px.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { esperarApp, faixa } = require('./helpers');
const { voltarParaFrente } = require('./contas');
const { principal, conferir } = require('./loja');
const { ENVIOS, abrirColetas, naFila, esperarFila } = require('./coletas');
const { desenhar } = require('./fotos');
const { estaNaTela, VENDA_NA_PEDRA } = require('./telas');

const ENTREGAS = ['Entregas', '/equipe/entregas/'];
const PAPEL = 'funcionario';
let tudo;
let contas, servidor, sql, vinculo, rui, celular;
let ana;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, vinculo, rui, celular } = tudo);
  ana = await tudo.novaPessoa('Ana');
});
test.beforeEach(async () => {
  test.setTimeout(90_000);
  await sql('truncate vendas_pedra, notas cascade');
  await tudo.preparar();
});
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const botao = (page, name) => page.getByRole('button', { name, exact: true });
const aguardando = (page, n) => page.getByRole('region', { name: `Aguardando envio (${n})` });
const vendas = () => sql('select id, valor_total::float as total, extract(epoch from vendida_em)::float as em from vendas_pedra order by vendida_em');
const entregue = (id) => sql('select n.status, extract(epoch from n.entregue_em)::float as em, (select count(*)::int from nota_fotos f where f.nota_id = n.id) as fotos from notas n where n.id = $1', [id]).then(([nota]) => nota);

async function nota() {
  const [{ id }] = await sql(
    `insert into notas (cliente_id, endereco_id, data_entrega, status)
     select $1, e.id, (now() at time zone 'America/Sao_Paulo')::date, 'em_rota' from enderecos e where e.cliente_id = $1 limit 1 returning id`,
    [ana.clienteId]
  );
  const pedido = randomUUID();
  await sql('insert into pedidos (id, nota_id, criado_por) select $1, $2, id from perfis where telefone = $3', [pedido, id, ana.telefone]);
  await sql("insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario) values ($1, $2, 'Tomate italiano', 'Caixa', 4, 4, 75)", [pedido, await vinculo('Tomate italiano', 'Caixa')]);
  return id;
}
// Abre Entregas uma vez com internet: guarda as notas e as telas.
async function preparado(browser) {
  const { page, context } = await celular(browser, rui);
  await page.goto(servidor.url + ENTREGAS[1]);
  await estaNaTela(page, PAPEL, ENTREGAS);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('entregas'))).not.toBeNull();
  await esperarApp(page);
  const foto = await desenhar(page, { largura: 1600, altura: 1200 });
  return { page, context, foto };
}
async function vender(page, valor) {
  await page.getByLabel('Pix, em R$').fill(valor);
  await botao(page, 'Salvar e nova venda').evaluate((b) => { b.click(); b.click(); });
  await expect(page.getByLabel('Pix, em R$')).toHaveValue('');
}
async function entregar(page, foto) {
  await page.getByLabel('Foto da entrega').and(page.locator('input')).setInputFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: foto });
  await expect(page.getByAltText('Foto que você tirou')).toBeVisible();
  await botao(page, 'Entregar').evaluate((b) => { b.click(); b.click(); });
  await estaNaTela(page, PAPEL, ENTREGAS);
}
const verNota = (page, id) => page.goto(`${servidor.url}/equipe/entregas/ver/?id=${id}`);

test('modo avião, com o app aberto do zero: duas vendas e uma entrega guardadas, e ao voltar a internet vão uma vez só, com a hora do toque', async ({ browser }) => {
  const id = await nota();
  const { page, context, foto } = await preparado(browser);
  await context.setOffline(true);
  await page.goto(servidor.url + VENDA_NA_PEDRA[1]);
  await expect(faixa(page)).toBeVisible();
  await vender(page, '255');
  await vender(page, '90');
  await expect(principal(page)).toContainText(/Falta enviar: R\$\s345,00/);
  await expect(principal(page)).toContainText(/Venda guardada: R\$\s90,00\./);
  await expect(page.getByText(/salva/)).toHaveCount(0);
  await conferir(page, 'Venda na pedra sem internet');

  await page.goto(servidor.url + ENTREGAS[1]);
  await expect(principal(page)).toContainText('Sem internet. Lista vista em');
  await page.waitForTimeout(700);
  await principal(page).getByRole('link').filter({ hasText: 'Loja de Ana' }).tap();
  await expect(principal(page)).toContainText('Portão azul');
  await entregar(page, foto);
  await expect(aguardando(page, 1)).toContainText(/Entrega da nota \d{4}, Loja de Ana/);
  await expect(page.getByRole('region', { name: /^Em rota/ })).toHaveCount(0);
  await conferir(page, 'Entregas sem internet');
  // Fechar e abrir não perde a foto nem oferece outra.
  await verNota(page, id);
  await expect(page.getByText('Entrega guardada. Falta enviar.')).toBeVisible();
  await expect(page.getByAltText('Foto que você tirou')).toBeVisible();
  await expect(page.getByRole('button', { name: /foto/ })).toHaveCount(0);
  await conferir(page, 'Entrega guardada');

  const guardados = await naFila(page);
  expect(guardados.map(({ tipo }) => tipo)).toEqual(['pedra', 'pedra', 'entrega']);
  await page.waitForTimeout(3000);
  await context.setOffline(false);
  await esperarFila(page, 0, 30_000);
  const gravadas = await vendas();
  expect(gravadas.map(({ id: venda, total }) => [venda, total])).toEqual([[guardados[0].id, 255], [guardados[1].id, 90]]);
  const depois = await entregue(id);
  expect(depois).toMatchObject({ status: 'entregue', fotos: 1 });
  [...gravadas, depois].forEach(({ em }, i) => expect(Math.abs(em - guardados[i].em / 1000)).toBeLessThan(2.5));
  await page.goto(servidor.url + ENTREGAS[1]);
  await expect(page.getByRole('region', { name: 'Entregues hoje (1)' })).toBeVisible();
});

test('resposta perdida dos dois: gravou, espera na fila, e o reenvio não duplica', async ({ browser }) => {
  const id = await nota();
  const { page, foto } = await preparado(browser);
  servidor.antes = (req, res) => {
    if (req.method === 'POST' || req.method === 'PUT') res.end = () => res.destroy();
    return false;
  };
  await verNota(page, id);
  await entregar(page, foto);
  await expect.poll(async () => (await entregue(id)).status).toBe('entregue');
  await page.goto(servidor.url + VENDA_NA_PEDRA[1]);
  await vender(page, '90');
  await expect.poll(async () => (await vendas()).length).toBe(1);
  await esperarFila(page, 2);
  servidor.antes = null;
  await voltarParaFrente(page);
  await esperarFila(page, 0, 30_000);
  expect((await vendas()).length).toBe(1);
  expect(await entregue(id)).toMatchObject({ status: 'entregue', fotos: 1 });
});

test('entrega recusada porque a nota mudou: não prende a venda, e "Conferir a nota" manda a mesma foto', async ({ browser }) => {
  const id = await nota();
  const { page, context, foto } = await preparado(browser);
  await context.setOffline(true);
  await verNota(page, id);
  await expect(principal(page)).toContainText('Sem internet. Nota vista em');
  await entregar(page, foto);
  await page.goto(servidor.url + VENDA_NA_PEDRA[1]);
  await vender(page, '90');
  await sql('update pedido_itens set qtd_entregue = 3');
  await context.setOffline(false);
  await expect.poll(async () => (await vendas()).length, { timeout: 30_000 }).toBe(1);
  await expect.poll(async () => (await naFila(page)).map(({ tipo, situacao }) => `${tipo} ${situacao}`), { timeout: 30_000 }).toEqual(['entrega recusado']);
  expect(await entregue(id)).toMatchObject({ status: 'em_rota', fotos: 0 });
  await page.goto(servidor.url + ENVIOS[1]);
  await expect(principal(page)).toContainText('Esta nota mudou depois que você abriu.');
  await conferir(page, 'Entrega recusada');
  await page.getByRole('link', { name: /^Conferir a nota/ }).tap();
  await expect(principal(page)).toContainText('Confira se foi isto que você deixou.');
  await expect(principal(page)).toContainText(/3 × R\$\s75,00/);
  await conferir(page, 'Conferir a nota');
  await botao(page, 'Entregar').tap();
  await estaNaTela(page, PAPEL, ENTREGAS);
  await esperarFila(page, 0, 30_000);
  expect(await entregue(id)).toMatchObject({ status: 'entregue', fotos: 1 });
});

test('desativado sem tocar em "Sair": sem internet nada some; com ela, a cópia das entregas sai do aparelho, e a fila espera por ele', async ({ browser }) => {
  await nota();
  const { page, context } = await preparado(browser);
  const copia = () => page.evaluate(() => localStorage.getItem('entregas'));
  await context.setOffline(true);
  await page.goto(servidor.url + VENDA_NA_PEDRA[1]);
  await expect(faixa(page)).toBeVisible();
  await vender(page, '90');
  await sql('update perfis set ativo = false where telefone = $1', [rui.telefone]);
  try {
    await voltarParaFrente(page);
    await page.waitForTimeout(700);
    expect(await copia()).toContain('Loja de Ana');
    await context.setOffline(false);
    await expect(page.getByRole('heading', { name: 'Entrar', level: 1 })).toBeVisible({ timeout: 30_000 });
    expect(await copia()).toBeNull();
    expect((await naFila(page)).map(({ tipo, situacao }) => [tipo, situacao])).toEqual([['pedra', 'aguardando']]);
    expect(await vendas()).toEqual([]);
  } finally {
    await sql('update perfis set ativo = true where telefone = $1', [rui.telefone]);
  }
  await contas.entrarPelaApi(context, servidor.url, rui);
  await page.goto(servidor.url + ENTREGAS[1]);
  await esperarFila(page, 0, 30_000);
  expect((await vendas()).map(({ total }) => total)).toEqual([90]);
});
