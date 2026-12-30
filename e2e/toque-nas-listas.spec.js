// 1.10d: com posições de verdade, em 360 px, o que chega muda os links e botões de lugar em Coleta, Encomendas, Encomenda e Somar por produto.
// O toque logo depois abre o mirado ou nada. O que não move nada não segura o toque. Os casos com posição simulada estão em toque.test.tsx.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { voltarParaFrente } = require('./contas');
const { principal } = require('./loja');
const { titulo } = require('./telas');
const { COLETA, abrirColetas } = require('./coletas');

const RAIZ = '/equipe/pedidos/encomendas/';
const SOMA = '/equipe/pedidos/por-produto/';

let tudo;
let contas, servidor, sql, vinculo, criarProduto, novaPessoa, rui, celular, gravar;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, vinculo, criarProduto, novaPessoa, rui, celular, gravar } = tudo);
  for (let i = 10; i < 20; i += 1) await criarProduto(`Verdura ${i}`, 'Caixa', null);
  for (const nome of ['Sítio Boa Esperança', 'Chácara Santa Luzia']) await sql('insert into fornecedores (nome) values ($1)', [nome]);
});
test.beforeEach(() => tudo.preparar());
test.afterEach(async () => {
  await tudo.limpar();
  await sql("update pedidos set status = 'cancelado'");
});
test.afterAll(() => tudo?.fechar());

async function encomendar({ produto = 'Tomate italiano', quantidade = 10.5, minutos = 5, preco } = {}) {
  const id = randomUUID();
  await sql(
    `insert into encomendas (id, fornecedor_id, produto_unidade_id, nome, unidade, conteudo, quantidade, encomendado_por, encomendado_em)
     select $1, f.id, v.id, $3, 'Caixa', v.conteudo, $4, p.id, now() - $5 * interval '1 minute' from fornecedores f, produto_unidades v, perfis p where f.nome = 'João' and v.id = $2 and p.telefone = $6`,
    [id, await vinculo(produto, 'Caixa'), produto, quantidade, minutos, contas.admin.telefone]
  );
  if (preco) await sql('insert into encomenda_precos (encomenda_id, preco_unitario, definido_por) select id, $2, encomendado_por from encomendas where id = $1', [id, preco]);
  return id;
}
async function chegar(encomendaId, quantidade) {
  const coleta = await gravar(rui, { quantidade });
  await sql('insert into encomenda_coletas (encomenda_id, coleta_id, quantidade) values ($1, $2, $3)', [encomendaId, coleta, quantidade]);
}
// Abre com a letra do tamanho dado e espera a tela parar.
async function abrir(page, caminho, alvo, tamanho = '') {
  await page.goto(servidor.url + caminho);
  await expect(alvo).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate((t) => (document.documentElement.style.fontSize = t), tamanho);
  // Sem a correção de rolagem do Chrome, que o iPhone não tem.
  await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
  await alvo.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(700);
}
// O dedo cai onde a beira de cima do alvo estava antes de `mudar`. Devolve quanto o alvo andou e se algo abriu.
async function tocarOndeEstava(page, alvo, mudar) {
  const { x, y, width } = await alvo.boundingBox();
  const antes = page.url();
  await mudar();
  const andou = Math.round((await alvo.boundingBox()).y - y);
  await page.touchscreen.tap(x + width / 2, y + 4);
  await page.waitForTimeout(900);
  return { andou, abriu: page.url() !== antes };
}
const atualizar = async (page, texto) => {
  await voltarParaFrente(page);
  await expect(principal(page)).toContainText(texto);
};
const deBaixo = (page) => page.getByRole('link', { name: /^Verdura 10, Caixa/ });

for (const tamanho of ['', '200%']) {
  const letra = `letra ${tamanho || 'normal'}`;
  test(`Encomendas, ${letra}: a de cima que quebra a linha empurra a mirada, e nada abre; depois, a mirada abre`, async ({ browser }) => {
    const { page } = await celular(browser, contas.admin);
    const primeira = await encomendar({ minutos: 60 * 24 * 12 });
    await encomendar({ produto: 'Verdura 10', minutos: 60 * 24 * 11 });
    await abrir(page, RAIZ, deBaixo(page), tamanho);
    const { andou, abriu } = await tocarOndeEstava(page, deBaixo(page), async () => {
      await chegar(primeira, 2.5);
      await atualizar(page, /Chegou 2,5 de 10,5/);
    });
    expect(andou).toBeGreaterThan(4);
    expect(abriu).toBe(false);
    await deBaixo(page).tap();
    await expect(titulo(page)).toHaveText('Encomenda');
    await expect(principal(page).getByRole('heading', { level: 2 }).first()).toHaveText('Verdura 10, Caixa');
  });

  test(`Coleta, ${letra}: outro fornecedor que quebra a linha de cima empurra a mirada, e nada abre; depois, a mirada abre`, async ({ browser }) => {
    const { page } = await celular(browser, rui);
    await gravar(rui, { quantidade: 6, fornecedor: 'Sítio Boa Esperança' });
    await gravar(rui, { produto: 'Verdura 10', quantidade: 3 });
    await abrir(page, COLETA[1], deBaixo(page), tamanho);
    const { andou, abriu } = await tocarOndeEstava(page, deBaixo(page), async () => {
      await gravar(rui, { quantidade: 2, fornecedor: 'Chácara Santa Luzia' });
      await atualizar(page, /Chácara Santa Luzia/);
    });
    expect(andou).toBeGreaterThan(4);
    expect(abriu).toBe(false);
    await deBaixo(page).tap();
    await expect(page.getByRole('heading', { level: 2, name: /, Caixa/ })).toHaveText('Verdura 10, Caixa');
  });

  test(`Encomenda, ${letra}: o texto que quebra desce os botões, e nada abre; quando chega tudo, eles somem`, async ({ browser }) => {
    const { page } = await celular(browser, contas.admin);
    const id = await encomendar({ quantidade: 1000.5 });
    const cancelar = page.getByRole('link', { name: 'Cancelar o que falta', exact: true });
    await abrir(page, `${RAIZ}ver/?id=${id}`, cancelar, tamanho);
    const { andou, abriu } = await tocarOndeEstava(page, cancelar, async () => {
      // A 200%, o texto do que chegou já ocupa as mesmas linhas, e quem quebra é o preço.
      await sql("insert into encomenda_precos (encomenda_id, preco_unitario, definido_por) select id, 99999.99, encomendado_por from encomendas where id = $1", [id]);
      await chegar(id, 500.125);
      await atualizar(page, 'Chegou 500,125');
    });
    expect(andou).toBeGreaterThan(4);
    expect(abriu).toBe(false);
    const { x, y, width, height } = await cancelar.boundingBox();
    const antes = page.url();
    await chegar(id, 500.375);
    await atualizar(page, 'Chegou tudo.');
    await expect(cancelar).toHaveCount(0);
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await page.waitForTimeout(900);
    expect(page.url()).toBe(antes);
  });

  test(`Encomendas, ${letra}: outro preço da mesma altura, com a página rolada no meio, não segura o toque`, async ({ browser }) => {
    const { page } = await celular(browser, contas.admin);
    const primeira = await encomendar({ minutos: 60 * 24 * 12, preco: '40.00' });
    for (let i = 10; i < 20; i += 1) await encomendar({ produto: `Verdura ${i}`, minutos: 60 * 24 * 11 - i });
    await abrir(page, RAIZ, deBaixo(page), tamanho);
    await page.evaluate(() => scrollBy(0, 60));
    await sql('update encomenda_precos set preco_unitario = 41 where encomenda_id = $1', [primeira]);
    await atualizar(page, /41,00/);
    // Sem esperar: o toque vale na hora.
    await deBaixo(page).tap();
    await expect(titulo(page)).toHaveText('Encomenda');
    await expect(principal(page).getByRole('heading', { level: 2 }).first()).toHaveText('Verdura 10, Caixa');
  });
}

test('Somar por produto: "A chegar" que entra em cima segura o toque; trocar a data, não', async ({ browser }) => {
  const { page, context } = await celular(browser, contas.admin);
  const { clienteId } = await novaPessoa('Bia');
  const [{ id: enderecoId }] = await sql('select id from enderecos where cliente_id = $1', [clienteId]);
  const pedir = async (dias, produtos) => {
    const itens = [];
    for (const produto of produtos) itens.push({ produtoUnidadeId: await vinculo(produto, 'Caixa'), quantidade: 5 });
    const res = await context.request.post(`${servidor.url}/api/pedir-para/${clienteId}/pedidos`, {
      headers: { Origin: servidor.url },
      data: { id: randomUUID(), dataEntrega: await tudo.diaDaqui(dias), enderecoId, itens },
    });
    expect(res.status()).toBe(201);
  };
  await pedir(1, ['Verdura 10', 'Verdura 11']);
  await pedir(2, ['Verdura 11']);
  const alvo = page.getByRole('link', { name: 'Encomendar Verdura 11, Caixa', exact: true });
  await abrir(page, SOMA, alvo);
  const { andou, abriu } = await tocarOndeEstava(page, alvo, async () => {
    await encomendar({ produto: 'Verdura 10' });
    await atualizar(page, /A chegar: 10,5/);
  });
  expect(andou).toBeGreaterThan(4);
  expect(abriu).toBe(false);

  // Outra data e de volta: a soma já vista aparece na hora, com as linhas em outro lugar, e o toque vale.
  const linhas = principal(page).getByRole('listitem');
  await page.getByLabel('Data da entrega').fill(await tudo.diaDaqui(2));
  await expect(linhas).toHaveCount(1);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Todas as datas', exact: true }).tap();
  await expect(linhas).toHaveCount(2);
  await alvo.tap();
  await expect(titulo(page)).toHaveText('Nova encomenda');
  await expect(principal(page).getByRole('heading', { level: 2 }).first()).toHaveText('Verdura 11, Caixa');
});
