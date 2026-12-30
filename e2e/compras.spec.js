// 1.11a: o preço de compra, do lançamento a Preços da compra, em 360 px e com banco de verdade. As regras da API estão em backend/src/services/compras.test.js.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, esperarApp, faixa, semIds } = require('./helpers');
const { voltarParaFrente } = require('./contas');
const { LONGO, principal, campo, conferir, conferirPergunta } = require('./loja');
const { estaNaTela, titulo, DA_COMPRA: [PRECOS] } = require('./telas');
const { COLETA, LANCAR, ENVIOS, CAIXA, abrirColetas, irLancar, lancar, lancarTudo, escolherProduto, escolherFornecedor, naFila, esperarFila } = require('./coletas');

const COMPRIDO = `${LONGO} de tomate italiano`;
let tudo;
let contas, servidor, sql, vinculo, criarProduto, rui, celular, gravar, gravadas, abrir;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, vinculo, criarProduto, rui, celular, gravar, gravadas, abrir } = tudo);
  for (let i = 10; i < 22; i += 1) await criarProduto(`Verdura ${i}`, 'Kg', null);
  await criarProduto(COMPRIDO, 'Caixa', null, '20 kg');
});
test.beforeEach(() => tudo.preparar());
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const PRECO = 'Preço de 1 Caixa, em R$ (opcional)';
const letra = (page, tamanho) => page.evaluate((t) => (document.documentElement.style.fontSize = t), tamanho);
const preco = (page, nome) => page.getByLabel(new RegExp(`^Preço em R\\$ de ${nome}`));
const botaoSalvar = (page) => page.getByRole('button', { name: 'Salvar preços', exact: true });
const confirmar = (page) => page.getByRole('dialog').getByRole('button', { name: 'Salvar', exact: true });
const precos = () =>
  sql(`select k.nome, p.preco_unitario::text as preco, p.da_encomenda as herdado, a.nome as por, p.trocado_em is not null as trocado
    from coleta_precos p join coletas k on k.id = p.coleta_id join perfis a on a.id = p.definido_por order by p.definido_em, trocado desc`);
async function abrirPrecos(page) {
  await page.goto(servidor.url + PRECOS[1]);
  await estaNaTela(page, 'admin', PRECOS);
  await expect(principal(page)).not.toContainText('Carregando');
}
async function encomendar(quantidade, valor) {
  const id = randomUUID();
  await sql(
    `insert into encomendas (id, fornecedor_id, produto_unidade_id, nome, unidade, conteudo, quantidade, encomendado_por, encomendado_em)
     select $1, f.id, v.id, 'Tomate italiano', 'Caixa', v.conteudo, $3, p.id, now() - interval '5 minutes' from fornecedores f, produto_unidades v, perfis p where f.nome = 'João' and v.id = $2 and p.telefone = $4`,
    [id, await vinculo('Tomate italiano', 'Caixa'), quantidade, contas.admin.telefone]
  );
  await sql('insert into encomenda_precos (encomenda_id, preco_unitario, definido_por) select id, $2, encomendado_por from encomendas where id = $1', [id, valor]);
}
// Espera as letras e as faixas assentarem.
const assentar = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
});
// Onde está cada campo e cada botão, na página e não na janela: focar pode rolar. O que é preso conta pela janela.
async function lugares(page) {
  await assentar(page);
  return page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('main :is(input, select, button, a), nav a, nav')].map((el, i) => [`${i} ${el.getAttribute('aria-label') ?? el.innerText?.slice(0, 30) ?? el.name}`, Math.round(el.getBoundingClientRect().top + (el.closest('nav') ? 0 : scrollY))])
    )
  );
}
const presos = (page) => page.evaluate(() => Math.round([...document.querySelectorAll('button')].find((b) => /^(Salvar preços|Lançar)$/.test(b.innerText)).getBoundingClientRect().top));

test('do lançamento ao preço: com preço, sem preço e da encomenda; salvar tira da lista, e o total é o do banco', async ({ browser }) => {
  test.setTimeout(90_000);
  await encomendar(15, 38);
  const { page } = await celular(browser, contas.admin);
  await abrir(page, 'admin');
  await conferir(page, 'Coleta do admin');
  await irLancar(page).tap();
  await escolherProduto(page, CAIXA);
  await expect(page.getByText('Sem preço, você pode pôr depois.')).toBeVisible();
  await page.getByLabel(PRECO).fill('40,5');
  await campo(page, CAIXA).fill('10');
  await expect(principal(page)).toContainText(/Total R\$\s405,00/);
  await conferir(page, 'Lançar com preço');
  await page.screenshot({ path: test.info().outputPath('lancar.png'), fullPage: true });
  await escolherFornecedor(page, 'João');
  await lancar(page).tap();
  await estaNaTela(page, 'admin', COLETA);
  await expect(page.getByText('Lançado: 10 Caixa de Tomate italiano, de João.')).toBeVisible();
  await esperarFila(page);
  expect(await precos()).toEqual([{ nome: 'Tomate italiano', preco: '40.50', herdado: false, por: contas.admin.nome, trocado: false }]);

  // O funcionário lança pela tela dele, e um herda os 5 que faltam da encomenda.
  const doRui = await celular(browser, rui);
  await abrir(doRui.page);
  await expect(principal(doRui.page).getByRole('link', { name: 'Preços da compra' })).toHaveCount(0);
  for (const quantidade of ['7', '3']) {
    await irLancar(doRui.page).tap();
    await escolherProduto(doRui.page, CAIXA);
    await expect(principal(doRui.page)).not.toContainText(/preço|R\$/i);
    await lancarTudo(doRui.page, 'funcionario', { nome: CAIXA, quantidade, fornecedor: 'João' });
  }
  await gravar(rui, { produto: COMPRIDO, quantidade: 3, fornecedor: 'Maria' });
  await gravar(rui, { produto: 'Verdura 10', unidade: 'Kg', quantidade: 0.335, fornecedor: 'Maria' });

  await page.getByRole('link', { name: 'Preços da compra', exact: true }).tap();
  await estaNaTela(page, 'admin', PRECOS);
  await expect(principal(page)).toContainText('3 lançamentos sem preço');
  await conferir(page, 'Preços da compra');
  await preco(page, COMPRIDO).fill('99999,99');
  await preco(page, 'Verdura 10').fill('1,5');
  await conferir(page, 'Preços da compra, com preço comprido');
  await page.screenshot({ path: test.info().outputPath('precos.png'), fullPage: true });
  await botaoSalvar(page).tap();
  await conferirPergunta(page, 'Salvar 2 preços');
  await confirmar(page).tap();
  await expect(page.getByText('2 preços salvos.')).toBeVisible();
  await expect(titulo(page)).toBeFocused();
  await expect(principal(page)).toContainText('1 lançamento sem preço');
  await expect(preco(page, COMPRIDO)).toHaveCount(0);

  await page.getByLabel('Mostrar').selectOption('Hoje');
  await expect(principal(page)).toContainText('Preço da encomenda');
  await conferir(page, 'Preços de hoje');
  const doBanco = await sql(`select f.nome, (sum(round(k.quantidade * p.preco_unitario, 2)))::text as total from coletas k join fornecedores f on f.id = k.fornecedor_id
    join coleta_precos p on p.coleta_id = k.id and p.trocado_em is null group by 1 order by 1`);
  expect(doBanco).toEqual([{ nome: 'João', total: '671.00' }, { nome: 'Maria', total: '300000.47' }]);
  const secoes = await principal(page).getByRole('region').allInnerTexts();
  expect(secoes.map((t) => /Total com preço: R\$\s([\d.,]+)/.exec(t)[1])).toEqual(['671,00', '300.000,47']);
  await page.getByLabel('Mostrar').selectOption('Escolher o dia');
  await conferir(page, 'Escolher o dia');
});

test('dois admins: o preço de agora aparece na linha, o digitado fica, e o anulado sai', async ({ browser }) => {
  const ids = [await gravar(rui, { quantidade: 10 }), await gravar(rui, { produto: 'Verdura 10', unidade: 'Kg', quantidade: 2 }), await gravar(rui, { produto: 'Verdura 11', unidade: 'Kg', quantidade: 3 })];
  const { page, context } = await celular(browser, contas.admin);
  await abrirPrecos(page);
  await preco(page, 'Tomate').fill('40');
  await preco(page, 'Verdura 10').fill('5');
  const api = (caminho, data) => context.request.post(`${servidor.url}/api${caminho}`, { headers: { Origin: servidor.url }, data });
  expect((await api('/compras/precos', { precos: [{ lancamentoId: ids[0], precoCentavos: 4200 }] })).status()).toBe(200);
  await botaoSalvar(page).tap();
  await confirmar(page).tap();
  await expect(principal(page)).toContainText(/Preço de agora: R\$\s42,00/);
  await expect(principal(page)).toContainText('Outra pessoa mudou o preço: Tomate italiano, de João. Confira e salve de novo.');
  await expect(preco(page, 'Tomate')).toBeFocused();
  await expect(preco(page, 'Tomate')).toHaveValue('40,00');
  await conferir(page, 'Preço de agora');
  expect((await api(`/coleta/lancamentos/${ids[1]}/anular`, { motivo: 'Produto errado' })).status()).toBe(200);
  await botaoSalvar(page).tap();
  await confirmar(page).tap();
  await expect(page.getByText('Foi anulado depois que você abriu: Verdura 10, de João. Confira e salve de novo.').last()).toBeFocused();
  await expect(preco(page, 'Verdura 10')).toHaveCount(0);
  await botaoSalvar(page).tap();
  await confirmar(page).tap();
  await expect(page.getByText('1 preço salvo.')).toBeVisible();
  expect((await precos()).map((p) => [p.nome, p.preco, p.trocado])).toEqual([['Tomate italiano', '42.00', true], ['Tomate italiano', '40.00', false]]);
});

for (const tamanho of ['', '200%']) {
  const comLetra = `letra ${tamanho || 'normal'}`;
  test(`15: Preços da compra, ${comLetra}: digitar, sair do campo, lista nova e perder o sinal não movem campo nem botão`, async ({ browser }) => {
    test.setTimeout(90_000);
    await gravar(rui, { produto: COMPRIDO, quantidade: 7 });
    for (let i = 10; i < 16; i += 1) await gravar(rui, { produto: `Verdura ${i}`, unidade: 'Kg', quantidade: 2.5, fornecedor: i % 2 ? 'João' : 'Maria' });
    const { page, context } = await celular(browser, contas.admin);
    await abrirPrecos(page);
    await letra(page, tamanho);
    await page.waitForLoadState('networkidle');
    const [antes, preso] = [await lugares(page), await presos(page)];
    const igual = async (quando) => expect([quando, await lugares(page), await presos(page)]).toEqual([quando, antes, preso]);
    for (const texto of ['4', '99999,99', '9999999999', '4x', '', '0']) {
      await preco(page, COMPRIDO).fill(texto);
      await igual(`digitou ${texto}`);
      await preco(page, 'Verdura 11').tap();
      await expect(preco(page, 'Verdura 11')).toBeFocused();
      await page.waitForTimeout(50);
      await igual(`saiu com ${texto}`);
    }
    await gravar(rui, { produto: 'Verdura 20', unidade: 'Kg', quantidade: 9, fornecedor: 'João' });
    const resposta = page.waitForResponse((res) => res.url().includes('/api/compras'));
    await voltarParaFrente(page);
    await resposta;
    await igual('lista nova');
    await expect(preco(page, 'Verdura 20')).toHaveCount(0);
    await context.setOffline(true);
    await voltarParaFrente(page);
    await expect(principal(page).getByRole('alert')).toBeAttached();
    await expect(faixa(page)).toContainText(TEXTOS.semInternet);
    // O botão preso e os campos ficam. O aviso da lista entra embaixo de tudo.
    const semAviso = Object.fromEntries(Object.entries(await lugares(page)).filter(([nome]) => nome.replace(/^\d+ /, '') !== 'Tentar de novo').map(([nome, y]) => [nome.replace(/^\d+ /, ''), y]));
    const semNumero = Object.fromEntries(Object.entries(antes).map(([nome, y]) => [nome.replace(/^\d+ /, ''), y]));
    expect(semAviso).toEqual(semNumero);
    expect(await presos(page)).toBe(preso);
  });

  test(`15: Lançar com preço, ${comLetra}: digitar, sair do campo e perder o sinal não movem "De quem" nem o botão`, async ({ browser }) => {
    const { page, context } = await celular(browser, contas.admin);
    await page.goto(servidor.url + LANCAR[1]);
    await escolherProduto(page, CAIXA);
    await letra(page, tamanho);
    await campo(page, CAIXA).fill('99999');
    await page.waitForLoadState('networkidle');
    const [antes, preso] = [await lugares(page), await presos(page)];
    for (const texto of ['4', '99999,99', '9999999999', '4x', '', '0']) {
      await page.getByLabel(PRECO).fill(texto);
      expect([texto, await lugares(page)]).toEqual([texto, antes]);
      await page.getByLabel('Buscar fornecedor').tap();
      await page.waitForTimeout(50);
      expect([`saiu com ${texto}`, await lugares(page), await presos(page)]).toEqual([`saiu com ${texto}`, antes, preso]);
    }
    await context.setOffline(true);
    await voltarParaFrente(page);
    await expect(page.getByText('Sem internet. Pode lançar: fica guardado no aparelho e vai depois.')).toBeVisible();
    expect([await lugares(page), await presos(page)]).toEqual([antes, preso]);
  });
}

test('a lista muda antes de tocar em qualquer campo: o dedo que cai logo depois não põe o cursor na linha errada', async ({ browser }) => {
  for (let i = 12; i < 16; i += 1) await gravar(rui, { produto: `Verdura ${i}`, unidade: 'Kg', quantidade: 2 });
  await sql("update coletas set lancado_em = now() - interval '10 minutes'");
  const { page } = await celular(browser, contas.admin);
  await abrirPrecos(page);
  await page.waitForLoadState('networkidle');
  const { x, y, width, height } = await preco(page, 'Verdura 13').boundingBox();
  await gravar(rui, { produto: 'Verdura 10', unidade: 'Kg', quantidade: 2 });
  await sql("update coletas set lancado_em = now() - interval '20 minutes' where nome = 'Verdura 10'");
  // O toque na mesma hora em que a lista muda na tela.
  await page.evaluate(() => {
    window.focos = [];
    document.addEventListener('focusin', (event) => window.focos.push(event.target.getAttribute('aria-label')));
  });
  await voltarParaFrente(page);
  await expect(preco(page, 'Verdura 10')).toBeVisible();
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  const focos = await page.evaluate(() => window.focos.filter(Boolean));
  expect(focos.filter((nome) => !nome.includes('Verdura 13'))).toEqual([]);
  await page.waitForTimeout(700);
  await preco(page, 'Verdura 13').tap();
  await expect(preco(page, 'Verdura 13')).toBeFocused();
});

test('sem internet, o preço espera no aparelho e chega com o lançamento; não aparece na tela, nem para outra pessoa do mesmo aparelho', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await celular(browser, contas.admin);
  await abrir(page, 'admin');
  await page.waitForLoadState('networkidle');
  await esperarApp(page);
  await context.setOffline(true);
  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('6');
  await page.getByLabel(PRECO).fill('37,77');
  await escolherFornecedor(page, 'João');
  await lancar(page).tap();
  await estaNaTela(page, 'admin', COLETA);
  expect((await naFila(page)).map(({ corpo }) => corpo.precoCentavos)).toEqual([3777]);
  const semValor = async (onde) => {
    const visto = await page.evaluate(() => document.body.innerText + JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect([onde, /37[.,]?77|precoCentavos/.test(semIds(visto))]).toEqual([onde, false]);
  };
  await expect(faixa(page)).toContainText('1 aguardando envio');
  await semValor('Coleta');
  await page.goto(servidor.url + ENVIOS[1]);
  await expect(page.getByRole('button', { name: /^Desfazer/ })).toBeVisible();
  await semValor('Envios');

  servidor.antes = (req, res) => {
    if (req.method !== 'POST' || !req.url.includes('/lancamentos')) return false;
    res.writeHead(503).end();
    return true;
  };
  await context.setOffline(false);
  await contas.entrarPelaApi(context, servidor.url, rui);
  await page.goto(servidor.url + ENVIOS[1]);
  await expect(page.getByText('Tudo enviado.')).toBeVisible();
  await semValor('Envios de Rui');
  await page.goto(servidor.url + COLETA[1]);
  await expect(page.getByText('Nada lançado neste dia.')).toBeVisible();
  await semValor('Coleta de Rui');
  servidor.antes = null;
  expect(await gravadas()).toEqual([]);
  await contas.entrarPelaApi(context, servidor.url, contas.admin);
  await page.goto(servidor.url + COLETA[1]);
  await esperarFila(page);
  expect((await precos()).map((p) => p.preco)).toEqual(['37.77']);
});

test('funcionário: nenhuma resposta que chega ao aparelho dele fala em preço, com tudo já com preço', async ({ browser }) => {
  await encomendar(20, 37.77);
  const { page } = await celular(browser, rui);
  const respostas = [];
  page.on('response', async (res) => res.url().includes('/api/') && !res.url().includes('/sessao') && respostas.push(await res.text().catch(() => '')));
  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, CAIXA);
  await lancarTudo(page, 'funcionario', { nome: CAIXA, quantidade: '6', fornecedor: 'João' });
  await expect(principal(page)).toContainText('6, de João');
  expect((await precos()).map((p) => [p.preco, p.herdado])).toEqual([['37.77', true]]);
  // A lista acabou de mudar: um toque agora seria ignorado.
  await page.waitForTimeout(700);
  await principal(page).getByRole('link', { name: /^Tomate/ }).tap();
  await page.getByRole('link', { name: /^Anular/ }).tap();
  await page.getByRole('radio', { name: 'Quantidade errada' }).check();
  await page.getByRole('button', { name: /^Anular/ }).tap();
  // Volta para o produto, e o lançamento aparece anulado.
  await estaNaTela(page, 'funcionario', LANCAR);
  await expect.poll(async () => (await gravadas()).map(({ motivo }) => motivo)).toEqual(['Quantidade errada']);
  await page.goto(servidor.url + COLETA[1]);
  await expect(page.getByText('Anulados (1)')).toBeVisible();
  expect(respostas.length).toBeGreaterThan(4);
  for (const texto of respostas) expect(semIds(texto)).not.toMatch(/pre[cç]o|centavos|37[.,]?77/i);
});
