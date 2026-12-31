// 1.11b: a conta do fornecedor, lançar e estornar pagamento, em 360 px e com banco de verdade. As regras da API estão em backend/src/services/pagamentosAoFornecedor.test.js.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { voltarParaFrente } = require('./contas');
const { LONGO, principal, conferir, conferirPergunta } = require('./loja');
const { estaNaTela, titulo, anotarQuadros, inicioDe, DENTRO_DE_MAIS, DO_FORNECEDOR: [VER, PAGAR, ESTORNAR], DA_COMPRA: [PRECOS] } = require('./telas');
const { abrirColetas } = require('./coletas');

const LISTA = DENTRO_DE_MAIS.find(([nome]) => nome === 'Fornecedores');
const COMPRIDO = `${LONGO} da lavoura do fim da estrada`;
let tudo;
let contas, servidor, sql, rui, celular, gravar;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, rui, celular, gravar } = tudo);
  await sql('insert into fornecedores (nome, telefone) values ($1, $2)', [COMPRIDO, '10900000009']);
});
test.beforeEach(async () => {
  await sql('truncate pagamentos_fornecedor; update fornecedores set ativo = true');
  await tudo.preparar();
});
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const idDe = async (nome) => (await sql('select id from fornecedores where nome = $1', [nome]))[0].id;
const letra = (page, tamanho) => page.evaluate((t) => (document.documentElement.style.fontSize = t), tamanho);
async function comprar(dados, preco) {
  const id = await gravar(rui, dados);
  await sql('insert into coleta_precos (coleta_id, preco_unitario, definido_por) select $1, $2, id from perfis where telefone = $3', [id, preco, contas.admin.telefone]);
  return id;
}
async function pago(valor, { fornecedor = 'João', dias = 0 } = {}) {
  const id = randomUUID();
  await sql(
    `insert into pagamentos_fornecedor (id, fornecedor_id, valor, metodo, pago_em, lancado_por)
     select $1, $2, $3, 'pix', (now() at time zone 'America/Sao_Paulo')::date + $4::int, id from perfis where telefone = $5`,
    [id, await idDe(fornecedor), valor, dias, contas.admin.telefone]
  );
  return id;
}
const pagamentos = () =>
  sql('select f.nome as de, g.valor::text as valor, g.metodo::text as metodo, g.motivo_estorno as motivo from pagamentos_fornecedor g join fornecedores f on f.id = g.fornecedor_id order by g.lancado_em, g.id');
async function abrirConta(page, nome = 'João') {
  await page.goto(`${servidor.url}${VER[1]}?id=${await idDe(nome)}`);
  await estaNaTela(page, 'admin', VER);
  await expect(page.getByLabel('Mês')).toBeVisible();
}
async function abrirPagar(page, nome = 'João') {
  await page.goto(`${servidor.url}${PAGAR[1]}?fornecedor=${await idDe(nome)}`);
  await estaNaTela(page, 'admin', PAGAR);
  await expect(valor(page)).toBeVisible();
}
const valor = (page) => page.getByLabel('Valor pago, em R$');
const forma = (page, nome) => page.locator('label', { has: page.getByRole('radio', { name: nome, exact: true }) });
const lancar = (page) => page.getByRole('button', { name: 'Lançar pagamento', exact: true });
const pergunta = (page) => page.getByRole('dialog');
const confirmar = (page) => pergunta(page).getByRole('button', { name: 'Lançar', exact: true });
const dinheiro = (texto) => new RegExp(texto.replace(/[.()?$]/g, '\\$&').replace(/ /g, '\\s'));
// Espera as letras e as faixas assentarem. Depois, onde está cada coisa que se toca: o preso conta pela janela; o resto, pela página.
async function lugares(page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    const preso = document.querySelector('nav').parentElement;
    return Object.fromEntries(
      [...document.querySelectorAll('main :is(input, select, button, a), nav a')].concat([...preso.querySelectorAll(':scope a, :scope button')])
        .filter((el) => el.checkVisibility() && !el.closest('dialog') && el.innerText !== 'Tentar de novo')
        .map((el) => [`${el.getAttribute('aria-label') ?? (el.type === 'radio' ? el.closest('label').innerText : el.innerText?.slice(0, 30)) ?? ''} ${el.name ?? ''} ${el.value ?? ''}`.replace(/(valor|mes) .*/, '$1'), el.getBoundingClientRect().top + (preso.contains(el) ? 0 : scrollY)])
    );
  });
}
// O que saiu, entrou ou andou. Menos de 1 px é a fração do que fica preso com a página rolada, como em lib/toque.ts.
const andaram = (antes, agora) => [...new Set([...Object.keys(antes), ...Object.keys(agora)])].filter((nome) => !(Math.abs(antes[nome] - agora[nome]) < 1));

test('o caminho completo: da lista à conta, pagar, passar do que falta e estornar', async ({ browser }) => {
  test.setTimeout(90_000);
  await comprar({ quantidade: 30 }, 40);
  await pago(800);
  await gravar(rui, { quantidade: 2, fornecedor: 'Maria' });
  const { page } = await celular(browser, contas.admin);
  await page.goto(servidor.url + LISTA[1]);
  await estaNaTela(page, 'admin', LISTA);
  const cartao = (nome) => principal(page).getByRole('link').filter({ hasText: nome });
  await expect(cartao('João')).toHaveText(/^João/);
  await expect(cartao('João')).toContainText(dinheiro('Falta pagar R$ 400,00'));
  await expect(cartao('Maria')).toContainText('Nada a pagar, até agora');
  await expect(cartao('Maria')).toContainText('1 lançamento sem preço');
  await conferir(page, 'Fornecedores');
  await cartao('João').tap();
  await estaNaTela(page, 'admin', VER);
  await expect(principal(page)).toContainText(dinheiro('30 Caixa (20 kg) de Tomate italiano'));
  await conferir(page, 'Fornecedor');
  await page.screenshot({ path: test.info().outputPath('fornecedor.png'), fullPage: true });
  await page.getByRole('link', { name: 'Lançar pagamento', exact: true }).tap();
  await estaNaTela(page, 'admin', PAGAR);
  await valor(page).fill('450');
  await expect(principal(page)).toContainText(dinheiro('Vai ficar adiantado R$ 50,00.'));
  await lancar(page).tap();
  await expect(page.getByText('Escolha Pix, dinheiro, cartão ou cheque.')).toBeVisible();
  await conferir(page, 'Lançar pagamento');
  await forma(page, 'Cheque').tap();
  await page.screenshot({ path: test.info().outputPath('pagar.png'), fullPage: true });
  await lancar(page).tap();
  await expect(pergunta(page)).toContainText(dinheiro('Lançar R$ 450,00 em cheque para João?'));
  await expect(pergunta(page)).toContainText(dinheiro('Já há um pagamento de R$ 800,00 neste dia.'));
  await conferirPergunta(page, 'Lançar');
  // Toque duplo: um envio só.
  servidor.pedidos.length = 0;
  await confirmar(page).evaluate((b) => { b.click(); b.click(); });
  await estaNaTela(page, 'admin', VER);
  await expect(page.getByText(dinheiro('Pagamento lançado: R$ 450,00.'))).toBeVisible();
  await expect(titulo(page)).toBeFocused();
  expect(servidor.pedidos.filter(({ metodo }) => metodo === 'POST')).toHaveLength(1);
  await expect(principal(page)).toContainText(/Adiantado\s*R\$\s50,00/);

  await page.waitForTimeout(600);
  await page.getByRole('link', { name: dinheiro('^Estornar R$ 450,00, Cheque') }).tap();
  await estaNaTela(page, 'admin', ESTORNAR);
  await page.getByRole('radio', { name: 'Valor errado' }).check();
  await conferir(page, 'Estornar');
  await page.getByRole('button', { name: 'Estornar pagamento' }).tap();
  await estaNaTela(page, 'admin', VER);
  await expect(page.getByText('Pagamento estornado.')).toBeVisible();
  await expect(principal(page)).toContainText(/Falta pagar\s*R\$\s400,00/);
  await expect(principal(page)).toContainText(/Estornado em \d\d\/\d\d, \d\d:\d\d, por .+: Valor errado/);
  await conferir(page, 'com estornado');
  expect(await pagamentos()).toMatchObject([{ valor: '800.00', motivo: null }, { valor: '450.00', metodo: 'cheque', motivo: 'Valor errado' }]);
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'admin', LISTA);
  await expect(cartao('João')).toContainText(dinheiro('Falta pagar R$ 400,00'));
});

test('15: a resposta se perde, o valor muda e a pessoa tenta de novo: um pagamento só, o primeiro, com o aviso', async ({ browser }) => {
  await comprar({ quantidade: 10 }, 40);
  const { page } = await celular(browser, contas.admin);
  await abrirPagar(page);
  await page.getByRole('button', { name: dinheiro('Usar R$ 400,00') }).tap();
  await forma(page, 'Pix').tap();
  // Grava, e a resposta não chega; depois, uma página no lugar dela.
  for (const [quebrar, digitado] of [[(res) => (res.end = () => res.destroy()), '400,00'], [(res) => { res.end = () => { res.end = Object.getPrototypeOf(res).end; res.statusCode = 504; for (const nome of res.getHeaderNames()) res.removeHeader(nome); res.end('<html>'); }; }, '390,00']]) {
    servidor.antes = (req, res) => {
      if (req.method === 'POST' && req.url.endsWith('/pagamentos')) quebrar(res);
      return false;
    };
    await valor(page).fill(digitado);
    await lancar(page).tap();
    await confirmar(page).tap();
    await expect(pergunta(page).getByRole('alert')).toContainText('Tente de novo: não vai lançar duas vezes.');
    await pergunta(page).getByRole('button', { name: 'Voltar' }).tap();
  }
  servidor.antes = null;
  await valor(page).fill('380');
  await lancar(page).tap();
  await confirmar(page).tap();
  await estaNaTela(page, 'admin', VER);
  await expect(page.getByText(/O primeiro envio já tinha chegado.*Ficou: R\$\s400,00 em Pix/)).toBeVisible();
  await expect(page.getByText(/Pagamento lançado/)).toHaveCount(0);
  await expect(principal(page)).toContainText('Nada a pagar');
  expect(await pagamentos()).toEqual([{ de: 'João', valor: '400.00', metodo: 'pix', motivo: null }]);
});

test('16 e 17: desativado, com nome comprido e R$ 999.999,99: aparece, cabe na tela e aceita pagamento', async ({ browser }) => {
  test.setTimeout(90_000);
  await comprar({ quantidade: 99.999, fornecedor: COMPRIDO }, 10000);
  await gravar(rui, { quantidade: 1, fornecedor: COMPRIDO });
  await sql('update fornecedores set ativo = false where nome = $1', [COMPRIDO]);
  const { page } = await celular(browser, contas.admin);
  await page.goto(servidor.url + LISTA[1]);
  await expect(principal(page)).toContainText(dinheiro('Falta pagar, até agora, R$ 999.990,00'));
  await conferir(page, 'lista com nome comprido');
  await abrirConta(page, COMPRIDO);
  await conferir(page, 'conta com nome comprido');
  await abrirPagar(page, COMPRIDO);
  await valor(page).fill('999999,99');
  await forma(page, 'Dinheiro').tap();
  await conferir(page, 'pagar com nome comprido');
  await lancar(page).tap();
  await conferirPergunta(page, 'pergunta com nome comprido');
  await confirmar(page).tap();
  await estaNaTela(page, 'admin', VER);
  await expect(principal(page)).toContainText(/Adiantado, até agora\s*R\$\s9,99/);
  await conferir(page, 'conta paga com nome comprido');
  await page.waitForTimeout(600);
  await page.getByRole('link', { name: /^Estornar/ }).tap();
  await estaNaTela(page, 'admin', ESTORNAR);
  await conferir(page, 'estornar com nome comprido');
  await page.goto(`${servidor.url}${VER[1]}?id=${await idDe(COMPRIDO)}`);
  await page.getByRole('link', { name: 'Pôr preços' }).tap();
  await estaNaTela(page, 'admin', PRECOS);
});

for (const tamanho of ['', '200%']) {
  const comLetra = `letra ${tamanho || 'normal'}`;
  test(`14: Lançar pagamento, ${comLetra}: digitar, sair do campo, atualizar e perder o sinal não movem nada`, async ({ browser }) => {
    await comprar({ quantidade: 10 }, 40);
    const { page, context } = await celular(browser, contas.admin);
    await abrirPagar(page);
    await letra(page, tamanho);
    await page.waitForLoadState('networkidle');
    const antes = await lugares(page);
    expect(Object.keys(antes).length).toBeGreaterThan(10);
    for (const texto of ['4', '400', '999999,99', '999999999', '4x', '0', '']) {
      await valor(page).fill(texto);
      expect([texto, andaram(antes, await lugares(page))]).toEqual([texto, []]);
      await page.getByLabel('Quando pagou').focus();
      expect([`saiu com ${texto}`, andaram(antes, await lugares(page))]).toEqual([`saiu com ${texto}`, []]);
    }
    await pago(5);
    await voltarParaFrente(page);
    await page.waitForLoadState('networkidle');
    expect(andaram(antes, await lugares(page))).toEqual([]);
    await expect(principal(page)).toContainText(dinheiro('Falta pagar R$ 400,00'));
    await context.setOffline(true);
    await voltarParaFrente(page);
    await page.waitForTimeout(500);
    expect(andaram(antes, await lugares(page))).toEqual([]);
  });

  test(`14: Fornecedor, ${comLetra}: trocar o mês, atualizar e perder o sinal não movem o campo nem os botões`, async ({ browser }) => {
    await comprar({ quantidade: 10 }, 40);
    for (let i = 1; i < 6; i += 1) await pago(i);
    await pago(70, { dias: -45 });
    const { page, context } = await celular(browser, contas.admin);
    await abrirConta(page);
    await letra(page, tamanho);
    await page.waitForLoadState('networkidle');
    const mes = page.getByLabel('Mês');
    const fixos = async () => Object.fromEntries(Object.entries(await lugares(page)).filter(([nome]) => !nome.startsWith('Estornar')));
    const antes = await fixos();
    expect(Object.keys(antes)).toEqual(expect.arrayContaining([expect.stringMatching(/^Editar dados/), expect.stringMatching(/mes$/), expect.stringMatching(/^Lançar pagamento/)]));
    // Com a página rolada: a lista que some não pode puxar o campo.
    await mes.evaluate((el) => scrollTo(0, scrollY + el.getBoundingClientRect().top - 20));
    const naJanela = () => mes.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    const topo = await naJanela();
    const presas = [];
    servidor.antes = (req, res) => req.url.includes('/conta?mes=') && presas.push([req, res]) > 0;
    const opcoes = await mes.locator('option').evaluateAll((els) => els.map((el) => el.value));
    expect(opcoes).toHaveLength(2);
    await mes.selectOption(opcoes[1]);
    await expect(page.getByText('Carregando...')).toBeVisible();
    expect([andaram(antes, await fixos()), await naJanela()]).toEqual([[], topo]);
    await expect.poll(() => presas.length).toBe(1);
    servidor.antes = null;
    servidor.responder(...presas[0]);
    await expect(principal(page)).toContainText('Nenhuma coleta neste mês.');
    expect([andaram(antes, await fixos()), await naJanela()]).toEqual([[], topo]);
    await mes.selectOption(opcoes[0]);
    await expect(page.getByRole('link', { name: /^Estornar/ })).toHaveCount(5);
    expect([andaram(antes, await fixos()), await naJanela()]).toEqual([[], topo]);

    await pago(7);
    await voltarParaFrente(page);
    await expect(page.getByRole('link', { name: /^Estornar/ })).toHaveCount(6);
    expect([andaram(antes, await fixos()), await naJanela()]).toEqual([[], topo]);
    await context.setOffline(true);
    await voltarParaFrente(page);
    await expect(page.getByText('Não foi possível atualizar.')).toBeAttached();
    expect([andaram(antes, await fixos()), await naJanela()]).toEqual([[], topo]);
  });
}

test('14: outro pagamento chega na hora do toque: não abre o estorno do pagamento errado', async ({ browser }) => {
  for (const quanto of [10, 20, 30]) await pago(quanto);
  await sql("update pagamentos_fornecedor set lancado_em = now() - interval '10 minutes' - valor * interval '1 second'");
  const { page } = await celular(browser, contas.admin);
  await abrirConta(page);
  await page.waitForLoadState('networkidle');
  const alvo = page.getByRole('link', { name: dinheiro('^Estornar R$ 20,00') });
  await alvo.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const { x, y, width, height } = await alvo.boundingBox();
  await pago(99);
  await voltarParaFrente(page);
  await page.waitForFunction(() => [...document.querySelectorAll('main a')].some((a) => /^Estornar R\$\s99,00/.test(a.getAttribute('aria-label') ?? '')), null, { polling: 'raf' });
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await page.waitForTimeout(700);
  await estaNaTela(page, 'admin', VER);
  await alvo.tap();
  await estaNaTela(page, 'admin', ESTORNAR);
  await expect(principal(page)).toContainText(dinheiro('R$ 20,00, Pix'));
});

test('depois de gravar, a busca seguinte falha: a conta não mostra números velhos como se fossem de agora', async ({ browser }) => {
  await comprar({ quantidade: 10 }, 40);
  const { page } = await celular(browser, contas.admin);
  await abrirConta(page);
  await expect(principal(page)).toContainText(/Falta pagar\s*R\$\s400,00/);
  await page.getByRole('link', { name: 'Lançar pagamento', exact: true }).tap();
  await page.getByRole('button', { name: /^Usar/ }).tap();
  await forma(page, 'Pix').tap();
  await lancar(page).tap();
  servidor.antes = (req, res) => {
    if (req.method !== 'GET' || !req.url.includes('/conta')) return false;
    res.writeHead(503).end();
    return true;
  };
  await confirmar(page).tap();
  await estaNaTela(page, 'admin', VER);
  await expect(principal(page).getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  await expect(principal(page)).not.toContainText(/Falta pagar|Nenhum pagamento/);
  servidor.antes = null;
  await principal(page).getByRole('button', { name: 'Tentar de novo' }).tap();
  await expect(principal(page)).toContainText('Nada a pagar');
});

test('sem internet: avisa, e nada é lançado nem guardado no aparelho', async ({ browser }) => {
  await comprar({ quantidade: 10 }, 37.77);
  const { page, context } = await celular(browser, contas.admin);
  await abrirPagar(page);
  await valor(page).fill('377,70');
  await forma(page, 'Pix').tap();
  await context.setOffline(true);
  await lancar(page).tap();
  await confirmar(page).tap();
  await expect(pergunta(page).getByRole('alert')).toContainText('Sem resposta.');
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toMatch(/377|37770|faltaPagar/);
  expect(await pagamentos()).toEqual([]);
  await context.setOffline(false);
  await confirmar(page).tap();
  await estaNaTela(page, 'admin', VER);
  expect(await pagamentos()).toHaveLength(1);
});

test('11: o funcionário, pelo endereço, vai para a inicial dele, sem chamar a API nem ver nada', async ({ browser }) => {
  const id = await pago(377);
  const { page, context } = await celular(browser, rui);
  const vistos = await anotarQuadros(context);
  const joao = await idDe('João');
  for (const caminho of [`${VER[1]}?id=${joao}`, `${PAGAR[1]}?fornecedor=${joao}`, `${ESTORNAR[1]}?fornecedor=${joao}&pagamento=${id}`]) {
    await page.goto(servidor.url + caminho);
    await estaNaTela(page, 'funcionario', inicioDe('funcionario'));
  }
  expect(servidor.pedidos.filter(({ url }) => url.startsWith('/api/fornecedores'))).toEqual([]);
  expect(vistos.join('\n')).not.toMatch(/Falta pagar|Adiantado|Estornar|Valor pago|377/);
});
