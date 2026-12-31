// Etapa 1.10d: a encomenda ao fornecedor, de Pedidos até o que quem coleta vê. Em 360 px, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, faixa, semIds } = require('./helpers');
const { sair, voltarParaFrente } = require('./contas');
const { principal, campo, conferir } = require('./loja');
const { estaNaTela } = require('./telas');
const { COLETA, LANCAR, CAIXA, abrirColetas, lancarTudo, escolherProduto, escreverProduto, escolherFornecedor } = require('./coletas');

const RAIZ = '/equipe/pedidos/encomendas/';
const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const SOMA = ['Somar por produto', '/equipe/pedidos/por-produto/'];
const ENCOMENDAS = ['Encomendas', RAIZ];
const NOVA = ['Nova encomenda', `${RAIZ}nova/`];
const ENCOMENDA = ['Encomenda', `${RAIZ}ver/`];
const PRECO = ['Preço da encomenda', `${RAIZ}preco/`];
const CANCELAR = ['Cancelar encomenda', `${RAIZ}cancelar/`];

let tudo;
let contas, servidor, sql, vinculo, criarProduto, novaPessoa, rui, celular, gravar;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, vinculo, criarProduto, novaPessoa, rui, celular, gravar } = tudo);
  for (let i = 10; i < 30; i += 1) await criarProduto(`Verdura ${i}`, 'Caixa', null);
});
test.beforeEach(async () => {
  await tudo.preparar();
  await sql("delete from fornecedores where nome like 'Lavoura%'");
});
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const botao = (page, name) => page.getByRole('button', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const textoDe = async (alvo) => (await alvo.innerText()).replace(/\s+/g, ' ').trim();
const foto = (page, nome, fullPage = true) => page.screenshot({ path: test.info().outputPath(`${nome}.png`), fullPage });
const letra = (page, tamanho) => page.evaluate((t) => (document.documentElement.style.fontSize = t), tamanho);
const abertas = () =>
  sql(`select e.nome, f.nome as de, e.quantidade::float as qtd, (select p.preco_unitario::float from encomenda_precos p where p.encomenda_id = e.id and p.trocado_em is null) as preco
    from encomendas e join fornecedores f on f.id = e.fornecedor_id where e.cancelado_em is null order by e.encomendado_em`);
// Direto no banco, feita há `minutos`.
async function encomendar({ quantidade = 10, fornecedor = 'João', produto = 'Tomate italiano', minutos = 5, preco } = {}) {
  const id = randomUUID();
  await sql(
    `insert into encomendas (id, fornecedor_id, produto_unidade_id, nome, unidade, conteudo, quantidade, encomendado_por, encomendado_em)
     select $1, f.id, v.id, $3, 'Caixa', v.conteudo, $5, p.id, now() - $6 * interval '1 minute' from fornecedores f, produto_unidades v, perfis p where f.nome = $4 and v.id = $2 and p.telefone = $7`,
    [id, await vinculo(produto, 'Caixa'), produto, fornecedor, quantidade, minutos, contas.admin.telefone]
  );
  if (preco) await sql('insert into encomenda_precos (encomenda_id, preco_unitario, definido_por) select id, $2, encomendado_por from encomendas where id = $1', [id, preco]);
  return id;
}
// Onde está o que se toca: no conteúdo, no cabeçalho, na ação e no menu. O que está nos avisos não conta.
const lugares = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('main :is(a, button, input, select, label), header a, nav a, nav')]
      .filter((el) => !el.closest('[role=status], [role=alert]') && el.innerText !== 'Tentar de novo' && el.checkVisibility())
      .map((el) => `${(el.getAttribute('aria-label') ?? el.innerText ?? '').slice(0, 40)} ${Math.round(el.getBoundingClientRect().top)}`)
  );
// Espera a tela assentar: duas medidas iguais seguidas.
async function assentada(page) {
  let antes = await lugares(page);
  await expect(async () => {
    const agora = await lugares(page);
    const iguais = JSON.stringify(agora) === JSON.stringify(antes);
    antes = agora;
    expect(iguais).toBe(true);
  }).toPass({ intervals: [150], timeout: 5000 });
  return antes;
}

test('do pedido à chegada: encomendar com preço, o funcionário busca e lança, a encomenda abate, muda o preço e cancela o resto', async ({ browser }) => {
  test.setTimeout(120_000);
  const [{ page: dono }, { page: campoDoRui }] = [await celular(browser, contas.admin), await celular(browser, rui)];
  await dono.goto(servidor.url + PEDIDOS[1]);
  await link(dono, 'Encomendas').tap();
  await estaNaTela(dono, 'admin', ENCOMENDAS);
  await expect(principal(dono)).toContainText('Nada a chegar.');
  await conferir(dono, 'Encomendas vazia');
  await link(dono, 'Nova encomenda').tap();
  await estaNaTela(dono, 'admin', NOVA);
  await expect(dono.getByLabel('Buscar produto')).toBeVisible();
  await conferir(dono, 'Nova, na busca');
  await escolherProduto(dono, CAIXA);
  await expect(campo(dono, CAIXA)).toHaveValue('');
  await campo(dono, CAIXA).fill('10');
  await dono.getByLabel('Preço de 1 Caixa, em R$ (opcional)').fill('38,5');
  await escolherFornecedor(dono, 'João');
  await conferir(dono, 'Nova encomenda');
  await foto(dono, 'nova');
  await botao(dono, 'Encomendar').tap();
  await estaNaTela(dono, 'admin', ENCOMENDAS);
  await expect(dono.getByText('Encomenda lançada: 10 Caixa de Tomate italiano, de João.')).toBeVisible();
  expect(await abertas()).toEqual([{ nome: 'Tomate italiano', de: 'João', qtd: 10, preco: 38.5 }]);

  // Quem coleta vê o que buscar, e nenhum preço chega ao aparelho dele.
  const respostas = [];
  campoDoRui.on('response', async (res) => res.url().includes('/api/coleta') && respostas.push(semIds(await res.text().catch(() => ''))));
  await campoDoRui.goto(servidor.url + COLETA[1]);
  const aBuscar = campoDoRui.getByRole('region', { name: 'A buscar' });
  await expect(aBuscar).toBeVisible();
  expect(await textoDe(aBuscar)).toBe('A buscar João 10 Caixa de Tomate italiano');
  await conferir(campoDoRui, 'Coleta com A buscar');
  await campoDoRui.goto(servidor.url + LANCAR[1]);
  await escolherProduto(campoDoRui, CAIXA);
  await lancarTudo(campoDoRui, 'funcionario', { nome: CAIXA, quantidade: '6', fornecedor: 'João' });
  await expect(aBuscar).toContainText('4 Caixa de Tomate italiano');
  await foto(campoDoRui, 'coleta');
  await expect.poll(() => respostas.length).toBeGreaterThan(2);
  expect(respostas.join()).not.toMatch(/preco|encomenda|centavos|38[.,]5|3850/i);
  expect(semIds(await campoDoRui.evaluate(() => JSON.stringify(localStorage)))).not.toMatch(/preco|centavos|3850/i);

  await voltarParaFrente(dono);
  const cartao = principal(dono).getByRole('listitem');
  await expect.poll(() => textoDe(cartao)).toBe(`${CAIXA} Falta chegar 4 Chegou 6 de 10. Hoje R$ 38,50 por Caixa`);
  await conferir(dono, 'Encomendas');
  await foto(dono, 'encomendas');
  await cartao.getByRole('link').tap();
  await estaNaTela(dono, 'admin', ENCOMENDA);
  await expect(principal(dono)).toContainText('Pedido 10. Chegou 6. Falta 4');
  await expect(principal(dono).getByRole('listitem')).toHaveText(/^6, \d\d\/\d\d, \d\d:\d\d, Rui$/);
  await conferir(dono, 'Encomenda');
  await foto(dono, 'encomenda');

  // Conferir e fotografar mexem na tela, e o toque logo depois é ignorado: ver lib/toque.ts.
  await dono.waitForTimeout(600);
  await link(dono, 'Mudar preço').tap();
  await estaNaTela(dono, 'admin', PRECO);
  await dono.getByLabel('Preço de 1 Caixa, em R$').fill('40');
  await conferir(dono, 'Preço da encomenda');
  await botao(dono, 'Salvar').tap();
  await estaNaTela(dono, 'admin', ENCOMENDA);
  await expect(principal(dono)).toContainText('R$ 40,00 por Caixa');
  await link(dono, 'Mudar preço').tap();
  await expect(principal(dono)).toContainText(/Antes: R\$\s38,50, até \d\d\/\d\d/);
  await link(dono, 'Voltar').tap();
  await estaNaTela(dono, 'admin', ENCOMENDA);

  await link(dono, 'Cancelar o que falta').tap();
  await estaNaTela(dono, 'admin', CANCELAR);
  await expect(principal(dono)).toContainText('Faltam 4 Caixa de Tomate italiano, de João.');
  await conferir(dono, 'Cancelar encomenda');
  await foto(dono, 'cancelar');
  await dono.locator('label', { hasText: 'Não vai chegar' }).tap();
  await botao(dono, 'Cancelar o que falta').tap();
  await estaNaTela(dono, 'admin', ENCOMENDA);
  await expect(principal(dono)).toContainText(/Cancelada em \d\d\/\d\d, por .+: Não vai chegar\./);
  await expect(principal(dono).getByRole('link')).toHaveCount(0);
  await link(dono, 'Voltar').tap();
  await dono.getByLabel('Mostrar').selectOption('Encerradas');
  await expect(principal(dono).getByRole('listitem')).toContainText('Cancelada. Chegou 6 de 10');
  await voltarParaFrente(campoDoRui);
  await expect(aBuscar).toHaveCount(0);
});

test('20: Somar por produto mostra o que está a chegar e abre Nova encomenda com o produto, do catálogo e escrito à mão', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await celular(browser, contas.admin);
  const { clienteId } = await novaPessoa('Bia');
  const [{ id: enderecoId }] = await sql('select id from enderecos where cliente_id = $1', [clienteId]);
  const [{ id: unidadeId }] = await sql("select id from unidades where nome = 'Kg'");
  const res = await context.request.post(`${servidor.url}/api/pedir-para/${clienteId}/pedidos`, {
    headers: { Origin: servidor.url },
    data: { id: randomUUID(), dataEntrega: await tudo.diaDaqui(1), enderecoId, itens: [{ produtoUnidadeId: await vinculo('Verdura 10', 'Caixa'), quantidade: 20 }], itensDigitados: [{ nome: 'jiló', unidadeId, quantidade: 3 }] },
  });
  expect(res.status()).toBe(201);
  // Sai do aguardando, "só desta vez".
  await sql("update pedido_itens set situacao = 'ok' where nome_digitado = 'jiló'");
  await encomendar({ produto: 'Verdura 10', quantidade: 6 });
  await encomendar({ produto: 'Verdura 10', quantidade: 4, fornecedor: 'Maria' });
  await page.goto(servidor.url + SOMA[1]);
  const verdura = principal(page).getByRole('listitem').filter({ hasText: 'Verdura 10' });
  await expect(verdura).toContainText('A chegar: 10');
  await expect(principal(page).getByRole('listitem').filter({ hasText: 'jiló' })).not.toContainText('A chegar');
  await conferir(page, 'Somar por produto');
  await foto(page, 'somar');
  await verdura.getByRole('link', { name: 'Encomendar Verdura 10, Caixa' }).tap();
  await estaNaTela(page, 'admin', NOVA);
  await expect(page.getByRole('heading', { level: 2, name: 'Verdura 10, Caixa' })).toBeVisible();
  await expect(campo(page, 'Verdura 10, Caixa')).toHaveValue('');
  await page.goto(servidor.url + SOMA[1]);
  await link(page, 'Encomendar jiló, Kg').tap();
  await expect(page.getByRole('heading', { level: 2, name: 'jiló, Kg' })).toBeVisible();
  await campo(page, 'jiló, Kg').fill('2,5');
  await escolherFornecedor(page, 'Maria');
  await botao(page, 'Encomendar').tap();
  await estaNaTela(page, 'admin', ENCOMENDAS);
  expect((await abertas()).at(-1)).toEqual({ nome: 'jiló', de: 'Maria', qtd: 2.5, preco: null });
  await sql("update pedidos set status = 'cancelado'");
});

test('trocar o produto ou a unidade limpa o preço: o do anterior não vai para o banco, e o digitado depois vai', async ({ browser }) => {
  const { page } = await celular(browser, contas.admin);
  const preco = page.getByLabel(/^Preço de 1 /);
  const lancar = async () => {
    await escolherFornecedor(page, 'João');
    await botao(page, 'Encomendar').tap();
    await estaNaTela(page, 'admin', ENCOMENDAS);
  };
  // Com preço no Tomate, troca para a Verdura e lança sem digitar outro.
  await page.goto(servidor.url + NOVA[1]);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('10');
  await preco.fill('40');
  await botao(page, 'Trocar produto').tap();
  await escolherProduto(page, 'Verdura 10, Caixa');
  await expect(preco).toHaveValue('');
  await campo(page, 'Verdura 10, Caixa').fill('5');
  await lancar();
  expect(await abertas()).toEqual([{ nome: 'Verdura 10', de: 'João', qtd: 5, preco: null }]);

  // Escrito à mão: muda a unidade, e vale o preço digitado depois.
  await page.goto(servidor.url + NOVA[1]);
  await escreverProduto(page, 'jiló', 'Caixa');
  await campo(page, 'jiló, Caixa').fill('3');
  await preco.fill('40');
  await page.getByLabel('Unidade', { exact: true }).selectOption('Kg');
  await expect(preco).toHaveValue('');
  await preco.fill('2,5');
  await lancar();
  expect((await abertas()).at(-1)).toEqual({ nome: 'jiló', de: 'João', qtd: 3, preco: 2.5 });
});

test('sem conexão: Nova encomenda avisa, guarda o digitado e grava uma só quando a rede volta', async ({ browser }) => {
  const { page, context } = await celular(browser, contas.admin);
  await page.goto(servidor.url + NOVA[1]);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('7');
  await escolherFornecedor(page, 'Maria');
  await context.setOffline(true);
  await botao(page, 'Encomendar').tap();
  await expect(principal(page).getByRole('alert')).toContainText(/Sem conexão/);
  await expect(campo(page, CAIXA)).toHaveValue('7');
  expect(await abertas()).toEqual([]);
  await context.setOffline(false);
  // O servidor grava, e a resposta se perde.
  servidor.antes = (req, res) => {
    if (req.method === 'POST') res.end = () => res.destroy();
    return false;
  };
  await botao(page, 'Encomendar').tap();
  await expect.poll(async () => (await abertas()).length).toBe(1);
  await expect(principal(page).getByRole('alert')).toBeVisible();
  servidor.antes = null;
  await botao(page, 'Encomendar').tap();
  await estaNaTela(page, 'admin', ENCOMENDAS);
  expect(await abertas()).toEqual([{ nome: 'Tomate italiano', de: 'Maria', qtd: 7, preco: null }]);
});

for (const tamanho of ['', '200%']) {
  for (const onde of ['no começo', 'no fim']) {
    test(`19: Coleta, ${onde}, letra ${tamanho || 'normal'}: encomenda que chega ou sai e a perda de sinal não movem as linhas`, async ({ browser }) => {
      test.setTimeout(60_000);
      for (let i = 10; i < 24; i += 1) await gravar(rui, { produto: `Verdura ${i}`, quantidade: 3 });
      const { page } = await celular(browser, rui);
      await page.goto(servidor.url + COLETA[1]);
      await expect(page.getByRole('link', { name: /^Verdura 23/ })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await letra(page, tamanho);
      const rolar = () => onde === 'no fim' && page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await rolar();
      let antes = await assentada(page);
      const aBuscar = page.getByRole('region', { name: 'A buscar' });

      await encomendar();
      await encomendar({ fornecedor: 'Maria', quantidade: 3 });
      await voltarParaFrente(page);
      await expect(aBuscar).toContainText('Maria');
      expect(await assentada(page)).toEqual(antes);

      // Rolada até o fim já com as encomendas, elas saem.
      await rolar();
      antes = await assentada(page);
      await sql("update encomendas set cancelado_em = now(), cancelado_por = encomendado_por, motivo_cancelamento = 'x'");
      await voltarParaFrente(page);
      await expect(aBuscar).toHaveCount(0);
      expect(await assentada(page)).toEqual(antes);

      servidor.antes = (req, res) => req.url.startsWith('/api/') && (res.destroy(), true);
      await voltarParaFrente(page);
      await expect(faixa(page)).toContainText(TEXTOS.semInternet);
      expect(await assentada(page)).toEqual(antes);
    });
  }

  test(`19: Nova encomenda, letra ${tamanho || 'normal'}: o aviso de já coletado, uma lista nova e a perda de sinal não movem nada`, async ({ browser }) => {
    test.setTimeout(60_000);
    await gravar(rui, { quantidade: 10 });
    const { page } = await celular(browser, contas.admin);
    // A lista da coleta demora.
    const seguradas = [];
    servidor.antes = (req, res) => req.url === '/api/coleta' && (seguradas.push([req, res]), true);
    await page.goto(`${servidor.url}${NOVA[1]}?produto=${await vinculo('Tomate italiano', 'Caixa')}`);
    await escolherFornecedor(page, 'João');
    await letra(page, tamanho);
    await expect.poll(() => seguradas.length).toBeGreaterThan(0);
    const rolar = () => page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await rolar();
    let antes = await assentada(page);
    servidor.antes = null;
    for (const [req, res] of seguradas) servidor.responder(req, res);
    const aviso = page.getByText('Já foram coletadas 10 deste fornecedor hoje. Elas não entram nesta encomenda.');
    await expect(aviso).toBeVisible();
    expect(await assentada(page)).toEqual(antes);
    await rolar();
    antes = await assentada(page);
    // Só a parte à vista: a foto da página inteira muda o tamanho da tela por um instante, e o lugar guardado do aviso crescia com ela.
    if (!tamanho) await foto(page, 'aviso', false);

    // O lançamento foi anulado e um fornecedor novo entrou.
    await sql("update coletas set anulado_em = now(), anulado_por = lancado_por, motivo_anulacao = 'x'");
    await sql("insert into fornecedores (nome) values ('Lavoura nova')");
    await voltarParaFrente(page);
    await expect(aviso).toHaveCount(0);
    expect(await assentada(page)).toEqual(antes);

    servidor.antes = (req, res) => req.url.startsWith('/api/') && (res.destroy(), true);
    await voltarParaFrente(page);
    await expect(faixa(page)).toContainText(TEXTOS.semInternet);
    expect(await assentada(page)).toEqual(antes);
  });
}

test('14: a cópia do que há a buscar some ao sair, e não aparece para outra pessoa', async ({ browser }) => {
  await encomendar({ preco: '38.50' });
  const { page } = await celular(browser, rui);
  await page.goto(servidor.url + COLETA[1]);
  await expect(page.getByRole('region', { name: 'A buscar' })).toBeVisible();
  const guardada = () => page.evaluate(() => localStorage.getItem('coleta'));
  await expect.poll(guardada).toContain('aBuscar');
  await sair(page, rui);
  expect(await guardada()).toBeNull();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/aBuscar|falta/);
  // O funcionário não abre as telas da encomenda.
  await contas.entrarPelaApi(page.context(), servidor.url, rui);
  for (const caminho of [RAIZ, NOVA[1]]) {
    await page.goto(servidor.url + caminho);
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(/ncomenda/);
  }
});
