// Etapa 4.6: "Corrigir" a coleta, a venda na pedra e a perda, em 360 px, com servidor e banco de verdade. As regras da API estão em backend/src/services/corrigir.test.js.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { LONGO, campo, principal, conferir } = require('./loja');
const { estaNaTela, inicioDe, CADASTROS, CORRIGIR_VENDA, DENTRO_DE_MAIS, DE_PEDRA, VENDA_NA_PEDRA } = require('./telas');
const { LANCAR, CAIXA, abrirColetas, lancados, irLancar, escolherProduto, escolherFornecedor, lancarTudo } = require('./coletas');

const CORRIGIR_COLETA = ['Corrigir lançamento', '/equipe/coleta/corrigir/'];
const CORRIGIR_PERDA = CADASTROS.find(([nome]) => nome === 'Corrigir perda');
const PERDAS = DENTRO_DE_MAIS.find(([nome]) => nome === 'Perdas');
const ESTOQUE = '/equipe/mais/estoque/';
const [, VENDAS] = DE_PEDRA;
const [VENDA, PRODUTO] = CORRIGIR_VENDA;
const INCERTO = 'A correção pode ter sido salva. Tente de novo: não vai corrigir duas vezes.';

let tudo;
let contas, servidor, sql, vinculo, rui, celular, gravar, diaDaqui, abrir;
const ids = {};
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, vinculo, rui, celular, gravar, diaDaqui, abrir } = tudo);
  for (const { id, papel } of await sql('select id, papel from perfis')) ids[papel] = id;
});
test.beforeEach(async () => {
  await sql('truncate vendas_pedra, perdas, contagens, coleta_precos cascade');
  await tudo.preparar();
});
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const salvar = (page) => page.getByRole('button', { name: 'Salvar correção', exact: true });
const corrigir = (page, texto) => principal(page).getByRole('link', { name: new RegExp(`^Corrigir ${texto}`) });
const valor = (page, forma) => page.getByLabel(`${forma}, em R$`);
const total = (page) => page.getByLabel('Total da venda, em R$');
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const marcar = (page, nome) => page.locator('label', { has: page.getByRole('radio', { name: nome, exact: true }) });
const posts = () => servidor.pedidos.filter(({ metodo }) => metodo === 'POST');
const foto = (page, nome) => page.screenshot({ path: test.info().outputPath(`${nome}.png`), fullPage: true });
// Como fica na mão, com o que é preso embaixo, em letra normal e a 200%.
async function fotos(page, nome) {
  await foto(page, nome);
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await foto(page, `${nome}-200`);
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
}

// A hora vai até o milissegundo, como a da API: a correção tem a mesma, e a que vale aparece antes da errada.
async function gravarVenda({ por = ids.funcionario, pix = '225.00', itens = [['Tomate italiano', 'Caixa', 3, '75.00']] } = {}) {
  const id = randomUUID();
  await sql("insert into vendas_pedra (id, data, valor_pix, vendido_por, vendida_em) values ($1, (now() at time zone 'America/Sao_Paulo')::date, $2, $3, date_trunc('milliseconds', now()))", [id, pix, por]);
  for (const [nome, unidade, quantidade, preco] of itens) {
    await sql(
      `insert into venda_pedra_itens (venda_id, produto_unidade_id, nome, unidade, conteudo, quantidade, preco_unitario) select $1, id, $3, $4, conteudo, $5, $6 from produto_unidades where id = $2`,
      [id, await vinculo(nome, unidade), nome, unidade, quantidade, preco]
    );
  }
  return id;
}
async function gravarPerda({ quantidade = 5, motivo = 'Estragou' } = {}) {
  const id = randomUUID();
  await sql(
    `insert into perdas (id, produto_unidade_id, nome, unidade, conteudo, quantidade, motivo, lancado_por, lancado_em) select $1, id, 'Tomate italiano', 'Caixa', conteudo, $3, $4, $5, date_trunc('milliseconds', now()) from produto_unidades where id = $2`,
    [id, await vinculo('Tomate italiano', 'Caixa'), quantidade, motivo, ids.admin]
  );
  return id;
}
const contar = async (quantidade) => {
  await sql(`insert into contagens (id, produto_unidade_id, nome, unidade, quantidade, contado_por) values ($1, $2, 'Tomate italiano', 'Caixa', $3, $4)`, [randomUUID(), await vinculo('Tomate italiano', 'Caixa'), quantidade, ids.admin]);
};
async function galpaoMostra(page, quantidade) {
  await page.goto(servidor.url + ESTOQUE);
  await expect(principal(page).getByRole('listitem').filter({ hasText: CAIXA })).toContainText(new RegExp(`No galpão: ${quantidade}(?!\\d)`));
}

// O que é igual nas três: como abrir, o que mudar e como ler o que ficou.
const TIPOS = {
  coleta: {
    tabela: 'coletas', por: 'anulado_por', quantidade: 'quantidade', corrigido: 'Lançamento corrigido.', jaFoi: 'Este lançamento já foi anulado ou corrigido.',
    gravar: () => gravar(rui, { quantidade: 10 }),
    abrir: async (id) => `${CORRIGIR_COLETA[1]}?lancamento=${id}&data=${await diaDaqui(0)}`,
    tela: CORRIGIR_COLETA, volta: LANCAR, url: '/api/coleta/lancamentos',
    mudar: (page, quantos) => campo(page, CAIXA).fill(quantos),
  },
  venda: {
    tabela: 'vendas_pedra', por: 'anulada_por', quantidade: 'valor_total', corrigido: 'Venda corrigida.', jaFoi: 'Esta venda já foi anulada ou corrigida.',
    gravar: () => gravarVenda({ pix: '10.00', itens: [] }),
    abrir: async (id) => `${VENDA[1]}?venda=${id}&data=${await diaDaqui(0)}`,
    tela: VENDA, volta: VENDAS, url: '/api/vendas-pedra',
    async mudar(page, quantos) {
      await total(page).fill(quantos);
      await valor(page, 'Pix').fill(quantos);
    },
  },
  perda: {
    tabela: 'perdas', por: 'anulado_por', quantidade: 'quantidade', corrigido: 'Perda corrigida.', jaFoi: 'Esta perda já foi anulada ou corrigida.',
    gravar: () => gravarPerda({ quantidade: 10 }),
    abrir: async (id) => `${CORRIGIR_PERDA[1]}?id=${id}`,
    tela: CORRIGIR_PERDA, volta: PERDAS, url: '/api/perdas',
    mudar: (page, quantos) => campo(page, CAIXA).fill(quantos),
  },
};
const noBanco = ({ tabela, por, quantidade }) => sql(`select id, corrige_id, ${quantidade}::float as qtd, ${por} as anulou, motivo_anulacao as motivo from ${tabela} order by corrige_id nulls first, id`);
const resumo = async (tipo) => (await noBanco(tipo)).map(({ qtd, motivo }) => [qtd, motivo]);
async function abrirCorrecao(browser, tipo, id, pessoa = contas.admin) {
  const { page, context } = await celular(browser, pessoa);
  await page.goto(servidor.url + (await tipo.abrir(id)));
  await estaNaTela(page, pessoa.papel, tipo.tela);
  await expect(salvar(page)).toBeVisible();
  return { page, context };
}

test('coleta, pelo funcionário: muda a quantidade depois de uma contagem; a hora, o dia e o galpão continuam certos', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page } = await celular(browser, rui);
  await abrir(page);
  await irLancar(page).tap();
  await escolherProduto(page, CAIXA);
  await lancarTudo(page, 'funcionario', { nome: CAIXA, quantidade: '10', fornecedor: 'João' });
  await contar(12);
  const [antes] = await sql('select id, lancado_em, recebido_em from coletas');

  // A linha acabou de chegar: o toque logo em seguida é ignorado de propósito (lib/toque.ts).
  await page.waitForTimeout(600);
  await page.getByRole('link', { name: /^Tomate italiano/ }).tap();
  await expect(lancados(page)).toHaveText(/^10 de João, \d\d:\d\d, vocêCorrigirAnular$/);
  await conferir(page, 'lista com Corrigir');
  await fotos(page, 'coleta-lista');
  await corrigir(page, '10 de João').tap();
  await estaNaTela(page, 'funcionario', CORRIGIR_COLETA);
  await expect(principal(page)).toContainText(/Era: 10 Caixa de Tomate italiano, de João, \d\d:\d\d, você/);
  await expect(principal(page)).toContainText('O dia e a hora continuam os mesmos.');
  await expect(campo(page, CAIXA)).toHaveValue('10');
  await expect(page.getByRole('radio', { name: 'João', exact: true })).toBeChecked();
  await expect(principal(page)).not.toContainText(/preço/i);
  await salvar(page).tap();
  await expect(principal(page)).toContainText('Nada mudou. Mude o que está errado e salve.');
  await conferir(page, 'Corrigir lançamento');
  await campo(page, CAIXA).fill('12');
  await fotos(page, 'coleta-corrigir-funcionario');
  servidor.pedidos.length = 0;
  await salvar(page).evaluate((b) => { b.click(); b.click(); });
  await estaNaTela(page, 'funcionario', LANCAR);
  await expect(page.getByText('Lançamento corrigido.')).toBeVisible();
  expect(posts()).toHaveLength(1);
  await expect(lancados(page)).toHaveText([/^10 de João, .*Anulado: Corrigido$/, /^12 de João, \d\d:\d\d, vocêCorrigirAnular$/]);
  await fotos(page, 'coleta-lista-corrigida');

  const gravadas = await sql('select id, corrige_id, quantidade::int as qtd, lancado_em, recebido_em, lancado_por, anulado_por, motivo_anulacao as motivo from coletas order by corrige_id nulls first');
  expect(gravadas).toMatchObject([
    { id: antes.id, corrige_id: null, qtd: 10, lancado_por: ids.funcionario, anulado_por: ids.funcionario, motivo: 'Corrigido' },
    { corrige_id: antes.id, qtd: 12, lancado_por: ids.funcionario, anulado_por: null, lancado_em: antes.lancado_em },
  ]);
  expect(gravadas[1].recebido_em > antes.recebido_em).toBe(true);
  const { page: doAdmin } = await celular(browser, contas.admin);
  await galpaoMostra(doAdmin, 12);
});

test('coleta, pelo admin: troca o fornecedor; o autor continua o funcionário, e o preço sai', async ({ browser }) => {
  const errado = await gravar(rui, { quantidade: 6 });
  await sql('insert into coleta_precos (coleta_id, preco_unitario, definido_por) values ($1, 50, $2)', [errado, ids.admin]);
  const { page } = await celular(browser, contas.admin);
  await abrir(page, 'admin');
  await page.getByRole('link', { name: /^Tomate italiano/ }).tap();
  await corrigir(page, '6 de João').tap();
  await estaNaTela(page, 'admin', CORRIGIR_COLETA);
  await expect(principal(page)).toContainText(/Era: 6 Caixa de Tomate italiano, de João, \d\d:\d\d, Rui/);
  await expect(principal(page)).toContainText('Se mudar o fornecedor ou o produto, ponha o preço de novo em Preços da compra.');
  await expect(page.getByLabel(/^Preço/)).toHaveCount(0);
  await escolherFornecedor(page, 'Maria');
  await conferir(page, 'Corrigir lançamento, admin');
  await fotos(page, 'coleta-corrigir-admin');
  await salvar(page).tap();
  await estaNaTela(page, 'admin', LANCAR);
  await expect(lancados(page)).toHaveText([/^6 de João, \d\d:\d\d, RuiAnulado: Corrigido$/, /^6 de Maria, \d\d:\d\d, RuiCorrigirAnular$/]);
  expect(await sql('select f.nome as de, k.lancado_por, k.anulado_por, c.preco_unitario as preco from coletas k join fornecedores f on f.id = k.fornecedor_id left join coleta_precos c on c.coleta_id = k.id order by k.corrige_id nulls first')).toEqual([
    { de: 'João', lancado_por: ids.funcionario, anulado_por: ids.admin, preco: '50.00' },
    { de: 'Maria', lancado_por: ids.funcionario, anulado_por: null, preco: null },
  ]);
  // O Rui corrige de novo o que o admin corrigiu por ele.
  const { page: doRui } = await celular(browser, rui);
  await abrir(doRui);
  await doRui.getByRole('link', { name: /^Tomate italiano/ }).tap();
  await corrigir(doRui, '6 de Maria, .*, você').tap();
  await expect(campo(doRui, CAIXA)).toHaveValue('6');
});

test('venda na pedra: com um produto adicionado dentro da correção, e a venda aberta fica como estava', async ({ browser }) => {
  test.setTimeout(90_000);
  const errada = await gravarVenda();
  await contar(7);
  const { page } = await celular(browser, contas.admin);
  await page.goto(servidor.url + VENDA_NA_PEDRA[1]);
  // A venda em andamento: 2 kg a R$ 5,00, com R$ 4,00 em dinheiro.
  await marcar(page, 'Com itens').tap();
  await page.getByRole('link', { name: 'Adicionar produto' }).tap();
  await escolherProduto(page, 'Tomate italiano, Kg');
  await campo(page, 'Tomate italiano, Kg').fill('2');
  await page.getByLabel('Preço de 1 Kg, em R$').fill('5');
  await botao(page, 'Adicionar').tap();
  await estaNaTela(page, 'admin', VENDA_NA_PEDRA);
  await valor(page, 'Dinheiro').fill('4');

  await page.getByRole('link', { name: 'Ver vendas do dia' }).tap();
  await estaNaTela(page, 'admin', VENDAS);
  await page.waitForTimeout(600);
  await conferir(page, 'Vendas do dia com Corrigir');
  await fotos(page, 'venda-lista');
  await corrigir(page, 'venda de').tap();
  await estaNaTela(page, 'admin', VENDA);
  await expect(principal(page)).toContainText(/Era: R\$\s225,00, .*, Rui/);
  await expect(page.getByRole('radio', { name: 'Com itens' })).toBeChecked();
  await expect(valor(page, 'Pix')).toHaveValue('225,00');
  await valor(page, 'Pix').fill('200');
  await page.getByRole('link', { name: 'Adicionar produto' }).tap();
  await estaNaTela(page, 'admin', PRODUTO);
  // Voltar sem escolher não perde o que foi mudado.
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'admin', VENDA);
  await expect(valor(page, 'Pix')).toHaveValue('200,00');
  await page.getByRole('link', { name: 'Adicionar produto' }).tap();
  await escolherProduto(page, 'Rúcula, Molho');
  await campo(page, 'Rúcula, Molho').fill('5');
  await page.getByLabel('Preço de 1 Molho, em R$').fill('3');
  await conferir(page, 'Adicionar produto na correção');
  await fotos(page, 'venda-produto-da-correcao');
  await botao(page, 'Adicionar').tap();
  await estaNaTela(page, 'admin', VENDA);
  await expect(page.getByRole('list', { name: 'Produtos desta venda' }).getByRole('listitem')).toHaveCount(2);
  await expect(valor(page, 'Pix')).toHaveValue('200,00');
  await expect(principal(page)).toContainText(/Total R\$\s240,00/);
  // A soma não bate: nada sai.
  servidor.pedidos.length = 0;
  await salvar(page).tap();
  await expect(principal(page)).toContainText(/O recebido não bate com o total\. Falta R\$\s40,00\./);
  expect(posts()).toEqual([]);
  await botao(page, 'Dinheiro: pôr o que falta').tap();
  await expect(valor(page, 'Dinheiro')).toHaveValue('40,00');
  await conferir(page, 'Corrigir venda');
  await fotos(page, 'venda-corrigir');
  await salvar(page).evaluate((b) => { b.click(); b.click(); });
  await estaNaTela(page, 'admin', VENDAS);
  await expect(page.getByText('Venda corrigida.')).toBeVisible();
  await expect(principal(page).getByRole('listitem').filter({ hasText: 'Rui' })).toHaveText([/^R\$\s240,00.*CorrigirAnular$/, /^R\$\s225,00.*Anulada: Corrigido/]);
  await expect(principal(page)).toContainText(/Total R\$\s240,00.*Pix R\$\s200,00.*Dinheiro R\$\s40,00/);
  await fotos(page, 'venda-lista-corrigida');
  expect(posts()).toHaveLength(1);
  const gravadas = await sql('select id, corrige_id, vendida_em, data::text, vendido_por, anulada_por, valor_total::int as total from vendas_pedra order by corrige_id nulls first');
  expect(gravadas).toMatchObject([
    { id: errada, total: 225, vendido_por: ids.funcionario, anulada_por: ids.admin },
    { corrige_id: errada, total: 240, vendido_por: ids.funcionario, anulada_por: null, vendida_em: gravadas[0].vendida_em, data: gravadas[0].data },
  ]);

  await page.getByRole('link', { name: 'Nova venda' }).tap();
  await estaNaTela(page, 'admin', VENDA_NA_PEDRA);
  await expect(page.getByRole('list', { name: 'Produtos desta venda' }).getByRole('listitem')).toHaveText([/^Tomate italiano, Kg/]);
  await expect(valor(page, 'Dinheiro')).toHaveValue('4,00');
  await expect(valor(page, 'Pix')).toHaveValue('');
  // A venda foi antes da contagem: as mesmas 3 caixas não saem de novo do galpão.
  await galpaoMostra(page, 7);
});

test('venda só com o total: passa a ter itens, e começa do gravado depois de uma correção abandonada', async ({ browser }) => {
  await gravarVenda({ pix: '150.00', itens: [] });
  const { page } = await celular(browser, contas.admin);
  await page.goto(servidor.url + VENDAS[1]);
  await page.waitForTimeout(600);
  await corrigir(page, 'venda de').tap();
  await expect(total(page)).toHaveValue('150,00');
  await total(page).fill('90');
  await fotos(page, 'venda-corrigir-so-total');
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'admin', VENDAS);
  await page.waitForTimeout(600);
  await corrigir(page, 'venda de').tap();
  await expect(total(page)).toHaveValue('150,00');
  await marcar(page, 'Com itens').tap();
  await salvar(page).tap();
  await expect(principal(page)).toContainText('Adicione ao menos um produto.');
  await page.getByRole('link', { name: 'Adicionar produto' }).tap();
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('2');
  await page.getByLabel('Preço de 1 Caixa, em R$').fill('75');
  await botao(page, 'Adicionar').tap();
  await estaNaTela(page, 'admin', VENDA);
  await salvar(page).tap();
  await estaNaTela(page, 'admin', VENDAS);
  expect(await sql('select i.quantidade::int as qtd from venda_pedra_itens i join vendas_pedra v on v.id = i.venda_id where v.anulada_em is null')).toEqual([{ qtd: 2 }]);
});

test('perda: a quantidade e o motivo, depois de uma contagem', async ({ browser }) => {
  const errada = await gravarPerda();
  await contar(20);
  const { page } = await celular(browser, contas.admin);
  await page.goto(servidor.url + PERDAS[1]);
  await page.waitForTimeout(600);
  await conferir(page, 'Perdas com Corrigir');
  await fotos(page, 'perda-lista');
  await corrigir(page, '5 Caixa de Tomate italiano').tap();
  await estaNaTela(page, 'admin', CORRIGIR_PERDA);
  await expect(principal(page)).toContainText(/Era: 5 Caixa de Tomate italiano, Estragou, .*, Tio do Teste/);
  await expect(campo(page, CAIXA)).toHaveValue('5');
  await expect(page.getByRole('radio', { name: 'Estragou' })).toBeChecked();
  await campo(page, CAIXA).fill('2');
  await marcar(page, 'Outro motivo').tap();
  await page.getByLabel('Escreva o motivo').fill('Caiu da carroceria');
  await conferir(page, 'Corrigir perda');
  await fotos(page, 'perda-corrigir');
  servidor.pedidos.length = 0;
  await salvar(page).evaluate((b) => { b.click(); b.click(); });
  await estaNaTela(page, 'admin', PERDAS);
  await expect(page.getByText('Perda corrigida.')).toBeVisible();
  await expect(principal(page).getByRole('listitem')).toHaveText([/2, Caiu da carroceria.*CorrigirAnular$/, /5, Estragou.*Anulada: Corrigido$/]);
  await fotos(page, 'perda-lista-corrigida');
  expect(posts()).toHaveLength(1);
  const gravadas = await sql('select id, corrige_id, quantidade::int as qtd, motivo, lancado_em, lancado_por, anulado_por from perdas order by corrige_id nulls first');
  expect(gravadas).toMatchObject([
    { id: errada, qtd: 5, motivo: 'Estragou', anulado_por: ids.admin },
    { corrige_id: errada, qtd: 2, motivo: 'Caiu da carroceria', anulado_por: null, lancado_em: gravadas[0].lancado_em, lancado_por: ids.admin },
  ]);
  await galpaoMostra(page, 20);
});

for (const [nome, tipo] of Object.entries(TIPOS)) {
  test(`${nome}: a resposta se perde, e o novo toque grava uma vez; se mudou algo, diz o que ficou`, async ({ browser }) => {
    for (const depois of ['12', '15']) {
      await sql(`truncate ${tipo.tabela} cascade`);
      const { page } = await abrirCorrecao(browser, tipo, await tipo.gravar());
      await tipo.mudar(page, '12');
      servidor.antes = (req, res) => {
        if (req.method === 'POST') res.end = () => res.destroy();
        return false;
      };
      await salvar(page).tap();
      await expect(principal(page)).toContainText(INCERTO);
      await expect.poll(() => resumo(tipo)).toEqual([[10, 'Corrigido'], [12, null]]);
      servidor.antes = null;
      if (depois === '12') await foto(page, `${nome}-sem-resposta`);
      await tipo.mudar(page, depois);
      await salvar(page).tap();
      await estaNaTela(page, 'admin', tipo.volta);
      await expect(page.getByText(depois === '12' ? tipo.corrigido : /A primeira correção já tinha chegado, e o que você mudou depois não foi gravado\. Ficou: .*12/)).toBeVisible();
      if (depois === '15') await foto(page, `${nome}-ficou-o-primeiro`);
      expect(await resumo(tipo)).toEqual([[10, 'Corrigido'], [12, null]]);
    }
  });

  test(`${nome}: sem internet avisa, nada muda nem fica na fila, e o digitado continua; com internet de volta, salva`, async ({ browser }) => {
    const { page, context } = await abrirCorrecao(browser, tipo, await tipo.gravar());
    await tipo.mudar(page, '12');
    await context.setOffline(true);
    await salvar(page).tap();
    await expect(principal(page)).toContainText(/Sem resposta do sistema|Sem conexão|Sem internet/);
    await foto(page, `${nome}-sem-internet`);
    expect(await resumo(tipo)).toEqual([[10, null]]);
    await expect(page.getByText('Aguardando envio')).toHaveCount(0);
    await expect(nome === 'venda' ? total(page) : campo(page, CAIXA)).toHaveValue(/^12/);
    await context.setOffline(false);
    await salvar(page).tap();
    await estaNaTela(page, 'admin', tipo.volta);
    expect(await resumo(tipo)).toEqual([[10, 'Corrigido'], [12, null]]);
  });

  test(`${nome}: dois aparelhos corrigem ao mesmo tempo, e só um vale; já corrigido não abre de novo`, async ({ browser }) => {
    const id = await tipo.gravar();
    const telas = [(await abrirCorrecao(browser, tipo, id)).page, (await abrirCorrecao(browser, tipo, id)).page];
    await tipo.mudar(telas[0], '12');
    await tipo.mudar(telas[1], '15');
    await Promise.all(telas.map((page) => salvar(page).tap()));
    const avisos = /já foi anulad[oa] ou corrigid[oa]\. Confira na lista\./;
    await expect.poll(async () => (await Promise.all(telas.map((page) => page.getByText(avisos).count()))).sort()).toEqual([0, 1]);
    const [errado, ...certos] = await resumo(tipo);
    expect([errado, certos.length, certos[0][1]]).toEqual([[10, 'Corrigido'], 1, null]);
    const perdeu = (await telas[0].getByText(avisos).count()) ? telas[0] : telas[1];
    await conferir(perdeu, `${nome}: chegou depois`);
    await foto(perdeu, `${nome}-ja-corrigido`);
    await perdeu.goto(servidor.url + (await tipo.abrir(id)));
    await expect(principal(perdeu)).toContainText(tipo.jaFoi);
    await expect(salvar(perdeu)).toHaveCount(0);
    await foto(perdeu, `${nome}-aberto-de-novo`);
  });
}

test('permissões, na tela e na API: o funcionário não corrige o de outro, nem o de anteontem, nem venda e perda; cliente e fornecedor, nada', async ({ browser }) => {
  const [doAdmin, velho, meu, venda, perda] = [await gravar(contas.admin, { quantidade: 4, fornecedor: 'Maria' }), await gravar(rui, { quantidade: 5, dias: -2 }), await gravar(rui, { quantidade: 6 }), await gravarVenda(), await gravarPerda()];
  const { page, context } = await celular(browser, rui);
  const hoje = await diaDaqui(0);
  await page.goto(`${servidor.url}${CORRIGIR_COLETA[1]}?lancamento=${doAdmin}&data=${hoje}`);
  await expect(principal(page)).toContainText('Só quem lançou ou o dono pode corrigir.');
  await foto(page, 'coleta-de-outro');
  await page.goto(`${servidor.url}${CORRIGIR_COLETA[1]}?lancamento=${velho}&data=${await diaDaqui(-2)}`);
  await expect(principal(page)).toContainText('Lançamento não encontrado.');
  for (const url of [`${VENDA[1]}?venda=${venda}`, PRODUTO[1], `${CORRIGIR_PERDA[1]}?id=${perda}`]) {
    await page.goto(servidor.url + url);
    await estaNaTela(page, 'funcionario', inicioDe('funcionario'));
  }

  const ana = await tudo.novaPessoa('Ana');
  const vera = await contas.convidar('Vera', 'fornecedor');
  await contas.criarPelaApi(servidor.url, vera);
  const [{ id: joao }] = await sql("select id from fornecedores where nome = 'João'");
  const produtoUnidadeId = await vinculo('Tomate italiano', 'Caixa');
  const corpos = [
    ['coleta/lancamentos', { fornecedorId: joao, produtoUnidadeId, quantidade: 9 }], ['vendas-pedra', { pixCentavos: 900 }], ['perdas', { produtoUnidadeId, quantidade: 9 }],
  ];
  const tentar = async (contexto, telefone, caminho, id, corpo) => {
    const [{ id: pessoaId }] = await sql('select id from perfis where telefone = $1', [telefone]);
    return (await contexto.request.post(`${servidor.url}/api/${caminho}/${id}/corrigir`, { headers: { Origin: servidor.url }, data: { id: randomUUID(), ...(caminho !== 'perdas' && { pessoaId }), ...corpo } })).status();
  };
  const [[COLETAS, daColeta], [PEDRA, daVenda], [PERDA, daPerda]] = corpos;
  expect(await Promise.all([[COLETAS, doAdmin, daColeta], [COLETAS, velho, daColeta], [PEDRA, venda, daVenda], [PERDA, perda, daPerda]].map((a) => tentar(context, rui.telefone, ...a)))).toEqual([404, 404, 403, 403]);
  for (const pessoa of [ana, vera]) {
    const { context: dele } = await celular(browser, pessoa);
    expect(await Promise.all([[COLETAS, meu, daColeta], [PEDRA, venda, daVenda], [PERDA, perda, daPerda]].map((a) => tentar(dele, pessoa.telefone, ...a)))).toEqual([403, 403, 403]);
  }
  for (const { tabela, por } of Object.values(TIPOS)) expect(await sql(`select 1 from ${tabela} where ${por} is not null or corrige_id is not null`)).toEqual([]);
});

test('nomes longos e números grandes, também com a letra a 200%: nada corta nem rola para o lado', async ({ browser }) => {
  test.setTimeout(90_000);
  await sql('insert into fornecedores (nome) values ($1) on conflict do nothing', [`Horta ${LONGO}`]);
  await sql(
    `insert into coletas (id, unidade_digitada_id, nome, unidade, fornecedor_id, quantidade, lancado_por)
     select $1, u.id, $2, u.nome, f.id, 99999.999, $3 from unidades u, fornecedores f where u.nome = 'Kg' and f.nome = $4`,
    [randomUUID(), LONGO, ids.funcionario, `Horta ${LONGO}`]
  );
  const venda = await gravarVenda({ pix: '999999.99', itens: [] });
  const perda = await gravarPerda({ quantidade: 99999, motivo: `Caiu da carroceria na subida, ${LONGO}` });
  const [{ id }] = await sql('select id from coletas');
  const { page } = await celular(browser, contas.admin);
  const hoje = await diaDaqui(0);
  for (const [nome, caminho, pronto] of [
    ['longo-coleta-lista', `${LANCAR[1]}?id=${id}&data=${hoje}`, corrigir(page, '99999,999')], ['longo-coleta-corrigir', `${CORRIGIR_COLETA[1]}?lancamento=${id}&data=${hoje}`, salvar(page)],
    ['longo-venda-lista', `${VENDAS[1]}`, corrigir(page, 'venda de')], ['longo-venda-corrigir', `${VENDA[1]}?venda=${venda}&data=${hoje}`, salvar(page)],
    ['longo-perda-lista', PERDAS[1], corrigir(page, '99999')], ['longo-perda-corrigir', `${CORRIGIR_PERDA[1]}?id=${perda}`, salvar(page)],
  ]) {
    await page.goto(servidor.url + caminho);
    await expect(pronto).toBeVisible();
    await conferir(page, nome);
    await fotos(page, nome);
  }
});
