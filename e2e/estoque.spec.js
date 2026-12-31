// 2.7: contar, ver o estoque e o aviso ao emitir, em 360 px e com banco de verdade. As regras da API estão em backend/src/services/estoque.test.js.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { EMITIR, LONGO, campo, principal, conferir } = require('./loja');
const { estaNaTela, item, inicioDe, DENTRO_DE_MAIS, CADASTROS } = require('./telas');
const { CAIXA, abrirColetas, escolherProduto } = require('./coletas');

const ESTOQUE = DENTRO_DE_MAIS.find(([nome]) => nome === 'Estoque');
const CONTAR = CADASTROS.find(([nome]) => nome === 'Contar produto');
const SOMA = ['Somar por produto', '/equipe/pedidos/por-produto/'];
let tudo;
let contas, servidor, sql, vinculo, novaPessoa, rui, celular;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, vinculo, novaPessoa, rui, celular } = tudo);
});
test.beforeEach(async () => {
  await sql('truncate contagens');
  await sql("update pedidos set status = 'cancelado'");
  await tudo.preparar();
});
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const link = (page, name) => page.getByRole('link', { name, exact: true });
const cartao = (page, nome) => principal(page).getByRole('listitem').filter({ hasText: nome });
const salvar = (page) => page.getByRole('button', { name: 'Salvar contagem', exact: true });
const foto = (page, nome) => page.screenshot({ path: test.info().outputPath(`${nome}.png`), fullPage: true });
async function abrirEstoque(page) {
  await page.goto(servidor.url + ESTOQUE[1]);
  await estaNaTela(page, 'admin', ESTOQUE);
}
// Um pedido para amanhã, já com preço. Devolve a nota.
async function pedir(context, nome, quantidade) {
  const { clienteId } = await novaPessoa(nome);
  const [{ id: enderecoId }] = await sql('select id from enderecos where cliente_id = $1', [clienteId]);
  const id = randomUUID();
  const itens = [{ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade, precoCentavos: 7500 }];
  const res = await context.request.post(`${servidor.url}/api/pedir-para/${clienteId}/pedidos`, { headers: { Origin: servidor.url }, data: { id, dataEntrega: await tudo.diaDaqui(1), enderecoId, itens } });
  expect(res.status()).toBe(201);
  return (await sql('select nota_id from pedidos where id = $1', [id]))[0].nota_id;
}
const encomendar = async (quantidade) =>
  sql(
    `insert into encomendas (id, fornecedor_id, produto_unidade_id, nome, unidade, quantidade, encomendado_por)
     select $1, f.id, $2, 'Tomate italiano', 'Caixa', $3, p.id from fornecedores f, perfis p where f.nome = 'João' and p.telefone = $4`,
    [randomUUID(), await vinculo('Tomate italiano', 'Caixa'), quantidade, contas.admin.telefone]
  );
async function contarNoCartao(page, quantidade) {
  await link(page, `Contar ${CAIXA}`).tap();
  await estaNaTela(page, 'admin', CONTAR);
  await campo(page, CAIXA).fill(quantidade);
  await salvar(page).tap();
  await estaNaTela(page, 'admin', ESTOQUE);
}

test('1, 4, 9: a primeira contagem liga o estoque; galpão 3, a chegar 10, pedidos 20: faltam 7; contar com zero vale', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await celular(browser, contas.admin);
  await pedir(context, 'Ana', 20);
  await encomendar(10);
  await page.goto(servidor.url);
  await estaNaTela(page, 'admin', inicioDe('admin'));
  await item(page, 'Mais').tap();
  await principal(page).getByRole('link', { name: 'Estoque', exact: true }).tap();
  await estaNaTela(page, 'admin', ESTOQUE);
  await expect(principal(page)).toHaveText('Para começar, conte o que tem no galpão. Só o que acontecer depois da contagem entra na conta.');
  await conferir(page, 'Estoque, desligado');

  await link(page, 'Contar produto').tap();
  await estaNaTela(page, 'admin', CONTAR);
  await escolherProduto(page, CAIXA);
  await salvar(page).tap();
  await expect(page.getByText('Diga quanto.')).toBeVisible();
  await campo(page, CAIXA).fill('3');
  await conferir(page, 'Contar produto');
  await foto(page, 'contar');
  servidor.pedidos.length = 0;
  await salvar(page).evaluate((b) => { b.click(); b.click(); });
  await estaNaTela(page, 'admin', ESTOQUE);
  expect(servidor.pedidos.filter(({ metodo }) => metodo === 'POST')).toHaveLength(1);
  await expect(page.getByText('Contado: 3 Caixa de Tomate italiano.')).toBeVisible();
  await expect(cartao(page, CAIXA)).toContainText(/No galpão: 3A chegar: 10Com o que vai chegar: 13Pedidos: 20Faltam 7Contado em \d\d\/\d\d, \d\d:\d\d/);
  await conferir(page, 'Estoque');
  await foto(page, 'estoque');

  await page.waitForTimeout(600);
  await contarNoCartao(page, '0');
  await expect(cartao(page, CAIXA)).toContainText('No galpão: 0');
  await expect(cartao(page, CAIXA)).toContainText('Faltam 10');
  expect(await sql('select quantidade::float as qtd from contagens order by contado_em')).toEqual([{ qtd: 3 }, { qtd: 0 }]);

  // Por Somar por produto também se chega.
  await page.goto(servidor.url + SOMA[1]);
  await link(page, 'Ver estoque').tap();
  await estaNaTela(page, 'admin', ESTOQUE);
});

test('13, 14, 16: Emitir nota mostra o que falta no galpão, nada se move depois, e a nota é emitida', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await celular(browser, contas.admin);
  const [doJoao, daAna] = [await pedir(context, 'Joaquim', 8), await pedir(context, 'Alice', 8)];
  await encomendar(10);
  await page.goto(`${servidor.url}${CONTAR[1]}?produto=${await vinculo('Tomate italiano', 'Caixa')}`);
  await campo(page, CAIXA).fill('10');
  await salvar(page).tap();
  await estaNaTela(page, 'admin', ESTOQUE);

  await page.goto(`${servidor.url}${EMITIR[1]}?id=${doJoao}`);
  await expect(page.getByLabel('Data da entrega')).toBeVisible();
  await expect(principal(page)).not.toContainText('Falta no galpão');
  await page.getByRole('button', { name: 'Emitir nota', exact: true }).tap();
  await estaNaTela(page, 'admin', inicioDe('admin'));

  // O estoque demora: a tela só aparece com ele.
  servidor.antes = (req, res) => {
    if (!req.url.startsWith('/api/estoque/notas/')) return false;
    setTimeout(() => servidor.responder(req, res), 1500);
    return true;
  };
  await page.goto(`${servidor.url}${EMITIR[1]}?id=${daAna}`);
  const total = principal(page).getByText('Total', { exact: true });
  await expect(total).toBeVisible();
  const antes = await total.boundingBox();
  await expect(principal(page)).toContainText(`Falta no galpão${CAIXA}: faltam 6Nesta nota 8, no galpão 10, já emitido para outros 8.A chegar: 10Dá para emitir assim mesmo.`);
  await page.waitForTimeout(2000);
  expect(await total.boundingBox()).toEqual(antes);
  await conferir(page, 'Emitir nota, com falta');
  await foto(page, 'emitir');
  await page.getByRole('button', { name: 'Emitir nota', exact: true }).tap();
  await estaNaTela(page, 'admin', inicioDe('admin'));
  expect(await sql('select status from notas where id = any($1)', [[doJoao, daAna]])).toEqual([{ status: 'confirmada' }, { status: 'confirmada' }]);
});

test('10: o funcionário não abre nenhuma das telas pelo endereço', async ({ browser }) => {
  const { page } = await celular(browser, rui);
  for (const [, caminho] of [ESTOQUE, CONTAR]) {
    await page.goto(servidor.url + caminho);
    await estaNaTela(page, 'funcionario', inicioDe('funcionario'));
  }
});

test('17: nome longo e números grandes, também a 200%, sem nada cortado nem rolagem lateral', async ({ browser }) => {
  await sql(
    `insert into contagens (id, unidade_digitada_id, nome, unidade, quantidade, contado_por)
     select gen_random_uuid(), u.id, $1, u.nome, 99999.999, p.id from unidades u, perfis p where u.nome = 'Kg' and p.telefone = $2`,
    [LONGO, contas.admin.telefone]
  );
  const { page } = await celular(browser, contas.admin);
  await abrirEstoque(page);
  await expect(cartao(page, LONGO)).toContainText('No galpão: 99999,999');
  await conferir(page, 'Estoque, nome longo');
});
