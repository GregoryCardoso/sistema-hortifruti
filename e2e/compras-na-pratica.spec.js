// 1.11a, além de `compras.spec.js`: aparelho cheio com resposta perdida, a admin que virou funcionária com preço na fila,
// outra pessoa no mesmo aparelho e 201 lançamentos sem preço. Em 360 px, com banco de verdade.
const { test, expect } = require('@playwright/test');
const { esperarApp, semIds } = require('./helpers');
const { voltarParaFrente, sair, entrar } = require('./contas');
const { principal, campo, conferir } = require('./loja');
const { anotarQuadros, estaNaTela, temMenu, titulo, DA_COMPRA: [PRECOS] } = require('./telas');
const { COLETA, LANCAR, ENVIOS, CAIXA, abrirColetas, lancar, lancarTudo, escolherProduto, escolherFornecedor, naFila, esperarFila, semEspaco } = require('./coletas');

let tudo;
let contas, servidor, sql, vinculo, rui, tia, celular, gravar, gravadas, abrir;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, vinculo, rui, celular, gravar, gravadas, abrir } = tudo);
  tia = await contas.convidar('Tia Cida', 'admin');
  await contas.criarPelaApi(servidor.url, tia);
});
test.beforeEach(() => tudo.preparar());
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const PRECO = 'Preço de 1 Caixa, em R$ (opcional)';
const ehLancar = (req) => req.method === 'POST' && req.url === '/api/coleta/lancamentos';
const preco = (page, nome = 'Tomate') => page.getByLabel(new RegExp(`^Preço em R\\$ de ${nome}`));
const botaoSalvar = (page) => page.getByRole('button', { name: 'Salvar preços', exact: true });
const confirmar = (page) => page.getByRole('dialog').getByRole('button', { name: 'Salvar', exact: true });
const valendo = async () => (await sql('select preco_unitario::text as p from coleta_precos where trocado_em is null order by definido_em')).map(({ p }) => p);
async function abrirPrecos(page) {
  await page.goto(servidor.url + PRECOS[1]);
  await estaNaTela(page, 'admin', PRECOS);
  await expect(principal(page)).not.toContainText('Carregando');
}
// Tudo o que ficou no aparelho fora da fila: o que se lê, os dois guardados e as páginas do service worker.
const noAparelho = (page) =>
  page.evaluate(async () => {
    const partes = [document.body.innerText, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })];
    for (const nome of await caches.keys()) for (const { url } of await (await caches.open(nome)).keys()) if (url.includes('/api/')) partes.push(`cache: ${url}`);
    return partes.join('\n');
  });
const semValor = async (page, onde) => expect([onde, /37[.,]?77|precoCentavos|cache: /.exec(semIds(await noAparelho(page)))?.[0]]).toEqual([onde, undefined]);

test.describe('aparelho cheio, e o envio direto grava sem a resposta chegar', () => {
  async function preencher(browser, valor) {
    const { page } = await celular(browser, contas.admin);
    await semEspaco(page);
    await page.goto(servidor.url + LANCAR[1]);
    await escolherProduto(page, CAIXA);
    await campo(page, CAIXA).fill('10');
    await page.getByLabel(PRECO).fill(valor);
    await escolherFornecedor(page, 'João');
    return page;
  }
  const CONFIRA = 'O lançamento já tinha chegado: 10 Caixa de Tomate italiano, de João. Confira o preço em Preços da compra.';
  // Grava, e a resposta cai no caminho.
  const cair = (req, res) => {
    if (ehLancar(req)) res.end = () => res.destroy();
    return false;
  };
  // Grava, mas quem responde é o servidor do meio, que desistiu de esperar.
  const doMeio = (req, res) => {
    if (!ehLancar(req)) return false;
    const escrever = res.end.bind(res);
    res.end = () => {
      res.removeHeader('Content-Length');
      res.removeHeader('ETag');
      res.statusCode = 504;
      res.setHeader('Content-Type', 'text/html');
      return escrever('<html>Gateway Timeout</html>');
    };
    return false;
  };

  for (const [como, antes] of [['a conexão cai', cair], ['o servidor do meio responde 504', doMeio]]) {
    for (const [mudou, segundo] of [['troca o preço', '45'], ['tira o preço', '']]) {
      test(`${como} e a pessoa ${mudou}: vale o primeiro, e o aviso manda conferir`, async ({ browser }) => {
        const page = await preencher(browser, '40');
        servidor.antes = antes;
        await lancar(page).tap();
        await expect(principal(page).getByRole('alert')).toBeVisible();
        await expect.poll(async () => (await gravadas()).length).toBe(1);
        servidor.antes = null;
        await page.getByLabel(PRECO).fill(segundo);
        await lancar(page).tap();
        await estaNaTela(page, 'admin', COLETA);
        expect(await valendo()).toEqual(['40.00']);
        await expect(page.getByText(CONFIRA)).toBeVisible();
        await conferir(page, 'Confira o preço');
      });
    }
  }

  test('reenviar com o mesmo preço não pede para conferir nada', async ({ browser }) => {
    const page = await preencher(browser, '40');
    servidor.antes = cair;
    await lancar(page).tap();
    await expect(principal(page).getByRole('alert')).toBeVisible();
    servidor.antes = null;
    await lancar(page).tap();
    await estaNaTela(page, 'admin', COLETA);
    await expect(page.getByText('Lançado: 10 Caixa de Tomate italiano, de João.')).toBeVisible();
    await expect(page.getByText(/Confira o preço/)).toHaveCount(0);
    expect([await valendo(), (await gravadas()).length]).toEqual([['40.00'], 1]);
  });
});

test('13: a admin vira funcionária com dois lançamentos na fila: o que tem preço não é aceito, o outro vai, e o preço não aparece', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await celular(browser, tia);
  await abrir(page, 'admin');
  await page.waitForLoadState('networkidle');
  await esperarApp(page);
  await context.setOffline(true);
  for (const [quantidade, valor] of [['6', '37,77'], ['2', '']]) {
    await page.goto(servidor.url + LANCAR[1]);
    await escolherProduto(page, CAIXA);
    await campo(page, CAIXA).fill(quantidade);
    await page.getByLabel(PRECO).fill(valor);
    await escolherFornecedor(page, 'João');
    await lancar(page).tap();
    await estaNaTela(page, 'admin', COLETA);
  }
  expect((await naFila(page)).map(({ corpo }) => corpo.precoCentavos)).toEqual([3777, undefined]);
  try {
    // O outro admin muda o papel pela API, como em Pessoas.
    const outro = await celular(browser, contas.admin);
    const [{ id }] = await sql('select id from perfis where telefone = $1', [tia.telefone]);
    const url = `${servidor.url}/api/perfis/${id}`;
    const { data: { pessoa } } = await (await outro.context.request.get(url)).json();
    const mudou = await outro.context.request.put(url, { headers: { Origin: servidor.url }, data: { nome: pessoa.nome, telefone: pessoa.telefone, versao: pessoa.versao, papel: 'funcionario' } });
    expect(mudou.status()).toBe(200);

    // Com a internet de volta, o app descobre sozinho que a sessão acabou.
    await context.setOffline(false);
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(await gravadas()).toEqual([]);
    await entrar(page, tia.telefone);
    // Entra em Hoje ou volta para Coleta, onde estava: aqui importa o menu.
    await temMenu(page, 'funcionario');
    await expect.poll(async () => (await gravadas()).map(({ qtd, por }) => [qtd, por])).toEqual([[2, tia.nome]]);
    await page.goto(servidor.url + ENVIOS[1]);
    await expect(principal(page)).toContainText('Só o dono põe o preço. Lance de novo sem ele.');
    await expect(principal(page)).toContainText('Não foram aceitos (1)');
    await conferir(page, 'Envios com preço recusado');
    await semValor(page, 'Envios da funcionária');
    await page.goto(servidor.url + COLETA[1]);
    await expect(principal(page)).toContainText('2, de João');
    await semValor(page, 'Coleta da funcionária');
    expect(await valendo()).toEqual([]);
  } finally {
    await sql("update perfis set papel = 'admin' where telefone = $1", [tia.telefone]);
  }
});

test('14: o preço digitado e não salvo não passa para quem entra depois na mesma aba, nem funcionário nem outro admin', async ({ browser }) => {
  test.setTimeout(90_000);
  await gravar(rui, { quantidade: 10 });
  const { page, context } = await celular(browser, contas.admin);
  await abrirPrecos(page);
  await preco(page).fill('37,77');
  await titulo(page).tap();
  await sair(page, contas.admin);
  const quadros = await anotarQuadros(context);
  await entrar(page, rui.telefone);
  await estaNaTela(page, 'funcionario', ['Hoje', '/equipe/hoje/']);
  await semValor(page, 'Rui, na mesma aba');
  await page.goto(servidor.url + PRECOS[1]);
  await expect(principal(page)).not.toContainText('Carregando');
  await expect(botaoSalvar(page)).toHaveCount(0);
  await semValor(page, 'Rui abriu o endereço');
  expect(quadros.join('\n')).not.toMatch(/37,77|Salvar preços/);
  await page.goto(servidor.url + COLETA[1]);
  await sair(page, rui);
  await entrar(page, tia.telefone);
  await estaNaTela(page, 'admin', ['Pedidos', '/equipe/pedidos/']);
  await abrirPrecos(page);
  await expect(preco(page)).toHaveValue('');
  expect(await valendo()).toEqual([]);
});

test('a admin sai e outra entra na mesma aba, sem recarregar: os campos vêm vazios', async ({ browser }) => {
  await gravar(rui, { quantidade: 10 });
  const { page } = await celular(browser, contas.admin);
  await abrirPrecos(page);
  await preco(page).fill('37,77');
  await titulo(page).tap();
  await sair(page, contas.admin);
  await entrar(page, tia.telefone);
  await estaNaTela(page, 'admin', ['Pedidos', '/equipe/pedidos/']);
  // Só por toques, com a memória da página ainda viva.
  await page.getByRole('link', { name: 'Coleta', exact: true }).tap();
  await page.getByRole('link', { name: 'Preços da compra', exact: true }).tap();
  await estaNaTela(page, 'admin', PRECOS);
  await expect(preco(page)).toHaveValue('');
});

test('201 sem preço: mostra 200 e diz; salvar todos, com o sinal caindo em seguida, não pode dizer que acabou', async ({ browser }) => {
  test.setTimeout(180_000);
  await sql(
    `insert into coletas (id, produto_unidade_id, nome, unidade, conteudo, fornecedor_id, quantidade, lancado_por, lancado_em)
     select gen_random_uuid(), $1, 'Tomate italiano', 'Caixa', '20 kg', f.id, 1, p.id, now() - g * interval '1 second' from generate_series(1, 201) g, fornecedores f, perfis p where f.nome = 'João' and p.telefone = $2`,
    [await vinculo('Tomate italiano', 'Caixa'), rui.telefone]
  );
  const { page } = await celular(browser, contas.admin);
  await abrirPrecos(page);
  await expect(principal(page)).toContainText('201 lançamentos sem preço');
  await expect(principal(page)).toContainText('Mostrando os 200 mais novos.');
  await expect(preco(page)).toHaveCount(200);
  await conferir(page, '200 lançamentos');
  for (const el of await preco(page).all()) await el.fill('1');
  await expect(principal(page)).toContainText(/Total com preço: R\$\s200,00/);
  await botaoSalvar(page).tap();
  let salvou = false;
  servidor.antes = (req, res) => {
    if (req.method === 'POST' && req.url === '/api/compras/precos') salvou = true;
    if (!salvou || req.method !== 'GET' || !req.url.startsWith('/api/compras')) return false;
    res.destroy();
    return true;
  };
  await confirmar(page).tap();
  await expect(page.getByText('200 preços salvos.')).toBeVisible();
  expect(await valendo()).toHaveLength(200);
  await expect(preco(page)).toHaveCount(0);
  const semSinal = await principal(page).innerText();
  servidor.antes = null;
  await voltarParaFrente(page);
  await expect(preco(page)).toHaveCount(1);
  await expect(principal(page)).toContainText('1 lançamento sem preço');
  await expect(principal(page)).not.toContainText('200 mais novos');
  // Falta um, e a tela sem sinal não sabe qual é: não pode dizer que todos têm.
  expect(semSinal).not.toContain('Todos os lançamentos têm preço.');
});

test('15: Lançar com letra a 200%: preço antes da quantidade, e a lista que chega, não movem o que vem abaixo', async ({ browser }) => {
  await gravar(rui, { quantidade: 3 });
  const { page } = await celular(browser, contas.admin);
  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, CAIXA);
  await escolherFornecedor(page, 'João');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await page.waitForLoadState('networkidle');
  const medir = () =>
    page.evaluate(async () => {
      await document.fonts.ready;
      for (let i = 0; i < 5; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
      const campos = [...document.querySelectorAll('main :is(input, legend), button')].filter((el) => el.checkVisibility() && !el.closest('[aria-labelledby$="lancados"]'));
      return campos.map((el) => [el.name || el.innerText, Math.round(el.getBoundingClientRect().top + (el.innerText === 'Lançar' ? 0 : scrollY))]);
    });
  const antes = await medir();
  expect(antes.map(([nome]) => nome)).toEqual(expect.arrayContaining(['preco', 'De quem', 'Lançar']));
  for (const [valor, quantidade] of [['99999,99', ''], ['99999,99', '99999'], ['99999,99', '0'], ['', '5'], ['1x', '']]) {
    await page.getByLabel(PRECO).fill(valor);
    await campo(page, CAIXA).fill(quantidade);
    expect([valor, quantidade, await medir()]).toEqual([valor, quantidade, antes]);
  }
  await campo(page, CAIXA).fill('5');
  await page.getByLabel(PRECO).fill('40');
  const pronto = await medir();
  await gravar(rui, { quantidade: 8 });
  const chegou = page.waitForResponse((res) => res.url().endsWith('/api/coleta'));
  await voltarParaFrente(page);
  await chegou;
  await expect(principal(page)).toContainText('Hoje já tem 3 e 8 de João');
  expect(await medir()).toEqual(pronto);
});

test('o funcionário lança e o admin já vê, com o preço da encomenda, sem o funcionário saber', async ({ browser }) => {
  await sql(
    `with e as (insert into encomendas (id, fornecedor_id, produto_unidade_id, nome, unidade, conteudo, quantidade, encomendado_por, encomendado_em)
       select gen_random_uuid(), f.id, $1, 'Tomate italiano', 'Caixa', '20 kg', 10, p.id, now() - interval '5 minutes' from fornecedores f, perfis p where f.nome = 'João' and p.telefone = $2 returning id, encomendado_por)
     insert into encomenda_precos (encomenda_id, preco_unitario, definido_por) select id, 37.77, encomendado_por from e`,
    [await vinculo('Tomate italiano', 'Caixa'), contas.admin.telefone]
  );
  const [doDono, doRui] = [await celular(browser, contas.admin), await celular(browser, rui)];
  await doRui.page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(doRui.page, CAIXA);
  await lancarTudo(doRui.page, 'funcionario', { nome: CAIXA, quantidade: '15', fornecedor: 'João' });
  await semValor(doRui.page, 'Rui');
  await abrirPrecos(doDono.page);
  await expect(principal(doDono.page)).toContainText('Todos os lançamentos têm preço.');
  await doDono.page.getByLabel('Mostrar').selectOption('Hoje');
  await expect(preco(doDono.page)).toHaveValue('37,77');
  await expect(principal(doDono.page)).toContainText(/Total com preço: R\$\s566,55/);
  await expect(principal(doDono.page)).toContainText('Preço da encomenda');
  await esperarFila(doRui.page);
});
