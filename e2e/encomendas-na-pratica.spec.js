// 1.10d, além de `encomendas.spec.js`: o dedo que cai na hora em que a lista muda, dois admins com a mesma encomenda aberta, sem internet, só com o teclado,
// e a conta trocada no meio de anular, pela tela e pela fila do aparelho. Em 360 px, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, esperarApp, faixa, quemEntrou } = require('./helpers');
const { voltarParaFrente } = require('./contas');
const { LONGO, principal, campo, conferir } = require('./loja');
const { estaNaTela, titulo } = require('./telas');
const { COLETA, ENVIOS, ANULAR, CAIXA, abrirColetas, irLancar, lancar, escolherProduto, escolherFornecedor, naFila, esperarFila } = require('./coletas');

const RAIZ = '/equipe/pedidos/encomendas/';
const SOMA = ['Somar por produto', '/equipe/pedidos/por-produto/'];
const ENCOMENDAS = ['Encomendas', RAIZ];
const NOVA = ['Nova encomenda', `${RAIZ}nova/`];
const ENCOMENDA = ['Encomenda', `${RAIZ}ver/`];

let tudo;
let contas, servidor, sql, vinculo, criarProduto, novaPessoa, rui, ana, socia, celular, gravar, gravadas;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, vinculo, criarProduto, novaPessoa, rui, celular, gravar, gravadas } = tudo);
  for (let i = 10; i < 22; i += 1) await criarProduto(`Verdura ${i}`, 'Kg', null);
  ana = await contas.convidar('Ana', 'funcionario');
  socia = await contas.convidar('Sócia', 'admin');
  for (const pessoa of [ana, socia]) await contas.criarPelaApi(servidor.url, pessoa);
});
test.beforeEach(() => tudo.preparar());
test.afterEach(async () => {
  await tudo.limpar();
  await sql("update pedidos set status = 'cancelado'");
});
test.afterAll(() => tudo?.fechar());

const link = (page, name) => page.getByRole('link', { name, exact: true });
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const letra = (page, tamanho) => page.evaluate((t) => (document.documentElement.style.fontSize = t), tamanho);
async function encomendar({ quantidade = 10.5, fornecedor = 'João', produto = 'Tomate italiano', unidade = 'Caixa', minutos = 5, preco } = {}) {
  const id = randomUUID();
  await sql(
    `insert into encomendas (id, fornecedor_id, produto_unidade_id, nome, unidade, conteudo, quantidade, encomendado_por, encomendado_em)
     select $1, f.id, v.id, $3, $8, v.conteudo, $5, p.id, now() - $6 * interval '1 minute' from fornecedores f, produto_unidades v, perfis p where f.nome = $4 and v.id = $2 and p.telefone = $7`,
    [id, await vinculo(produto, unidade), produto, fornecedor, quantidade, minutos, contas.admin.telefone, unidade]
  );
  if (preco) await sql('insert into encomenda_precos (encomenda_id, preco_unitario, definido_por) select id, $2, encomendado_por from encomendas where id = $1', [id, preco]);
  return id;
}
// Chegou uma parte, gravada direto no banco.
async function chegar(encomendaId, quantidade) {
  const coleta = await gravar(rui, { produto: 'Tomate italiano', quantidade });
  await sql('insert into encomenda_coletas (encomenda_id, coleta_id, quantidade) values ($1, $2, $3)', [encomendaId, coleta, quantidade]);
}

// A tela muda, e o dedo cai na beira de cima do alvo, onde o de cima chegaria se crescesse. Abre o alvo ou nada, e nunca outro.
async function comODedo(page, onde, alvo, mudar) {
  // Com a página no começo, como ao abrir. Se o alvo não cabe, rolada, e sem a correção de rolagem do Chrome, que o iPhone não tem.
  await page.evaluate(() => scrollTo(0, 0));
  const naTela = await alvo.evaluate((el) => el.getBoundingClientRect().top + 60 < document.querySelector('nav').parentElement.getBoundingClientRect().top);
  if (!naTela) {
    await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
    await alvo.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  }
  await page.waitForTimeout(700);
  const { x, y, width } = await alvo.boundingBox();
  const antes = page.url();
  await mudar();
  const agora = await alvo.boundingBox();
  // Quem está debaixo do dedo agora.
  await page.touchscreen.tap(x + width / 2, y + 4);
  await page.waitForTimeout(900);
  const [abriu, moveu] = [page.url() !== antes, Math.round((agora?.y ?? NaN) - y)];
  console.log(`[toque] ${onde}${naTela ? '' : ' (rolada)'}: o alvo andou ${moveu} px, ${abriu ? 'abriu' : 'não abriu'}`);
  return { abriu, moveu };
}

for (const tamanho of ['', '200%']) {
  test(`Encomendas, letra ${tamanho || 'normal'}: chegada, preço, encomenda que entra e que sai: o toque abre a mirada ou nada`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { page } = await celular(browser, contas.admin);
    const passos = {
      'chega uma parte da de cima': async ([primeira]) => {
        await chegar(primeira, 2.5);
        return /Chegou 2,5 de 10,5/;
      },
      'a de cima ganha preço': async ([primeira]) => {
        await sql("insert into encomenda_precos (encomenda_id, preco_unitario, definido_por) select id, 38.5, encomendado_por from encomendas where id = $1", [primeira]);
        return /38,50/;
      },
      'entra uma mais antiga em cima': async () => {
        await encomendar({ produto: 'Verdura 20', unidade: 'Kg', minutos: 60 * 24 * 40 });
        return /Verdura 20/;
      },
      'o preço da de cima fica maior': async ([primeira]) => {
        await sql('update encomenda_precos set preco_unitario = 99999.99 where encomenda_id = $1', [primeira]);
        return /99\.?999,99/;
      },
    };
    const erradas = [];
    for (const [onde, mudar] of Object.entries(passos)) {
      await sql('truncate coletas, encomendas cascade');
      const ids = [await encomendar({ minutos: 60 * 24 * 12, preco: onde.startsWith('o preço') ? '4.00' : undefined }), await encomendar({ produto: 'Verdura 10', unidade: 'Kg', minutos: 60 * 24 * 11, preco: '4.00' })];
      for (let i = 11; i < 16; i += 1) await encomendar({ produto: `Verdura ${i}`, unidade: 'Kg', minutos: 60 * 24 * 10 - i });
      await page.goto(servidor.url + RAIZ);
      const alvo = page.getByRole('link', { name: /^Verdura 10, Kg/ });
      await expect(alvo).toBeVisible();
      await page.waitForLoadState('networkidle');
      await letra(page, tamanho);
      const { abriu } = await comODedo(page, `Encomendas ${tamanho}, ${onde}`, alvo, async () => {
        const texto = await mudar(ids);
        await voltarParaFrente(page);
        await expect(principal(page)).toContainText(texto, { timeout: 5000 });
      });
      if (!abriu) continue;
      await expect(titulo(page)).toHaveText('Encomenda');
      const aberta = await principal(page).getByRole('heading', { level: 2 }).first().innerText();
      if (aberta !== 'Verdura 10, Kg') erradas.push(`${onde}: mirou Verdura 10 e abriu ${aberta}`);
    }
    expect(erradas).toEqual([]);
  });

  test(`Somar por produto, letra ${tamanho || 'normal'}: "A chegar" que entra e sai e pedido novo: "Encomendar" abre o produto mirado ou nada`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { page, context } = await celular(browser, contas.admin);
    const { clienteId } = await novaPessoa(`Bia ${tamanho || 'normal'}`);
    const [{ id: enderecoId }] = await sql('select id from enderecos where cliente_id = $1', [clienteId]);
    const pedir = async (produtos, quantidade = 5) => {
      const itens = [];
      for (const p of produtos) itens.push({ produtoUnidadeId: await vinculo(p, 'Kg'), quantidade });
      const res = await context.request.post(`${servidor.url}/api/pedir-para/${clienteId}/pedidos`, { headers: { Origin: servidor.url }, data: { id: randomUUID(), dataEntrega: await tudo.diaDaqui(1), enderecoId, itens } });
      expect(res.status()).toBe(201);
    };
    await pedir(Array.from({ length: 8 }, (_, i) => `Verdura ${11 + i}`));
    const passos = {
      '"A chegar" entra em cima': async () => {
        await encomendar({ produto: 'Verdura 11', unidade: 'Kg' });
        return /A chegar: 10,5/;
      },
      '"A chegar" cresce': async () => {
        await encomendar({ produto: 'Verdura 11', unidade: 'Kg', quantidade: 99989.499 });
        return /A chegar: 99\.?999,999/;
      },
      '"A chegar" sai': async () => {
        await sql("update encomendas set cancelado_em = now(), cancelado_por = encomendado_por, motivo_cancelamento = 'x'");
        return null;
      },
      'um produto novo entra em cima': async () => {
        await pedir(['Verdura 10']);
        return /Verdura 10/;
      },
      'a soma de cima cresce': async () => {
        await pedir(['Verdura 11'], 99000.125);
        return /99\.?005,125/;
      },
    };
    const erradas = [];
    for (const [onde, mudar] of Object.entries(passos)) {
      await page.goto(servidor.url + SOMA[1]);
      const alvo = link(page, 'Encomendar Verdura 12, Kg');
      await expect(alvo).toBeVisible();
      await page.waitForLoadState('networkidle');
      await letra(page, tamanho);
      const { abriu } = await comODedo(page, `Somar ${tamanho}, ${onde}`, alvo, async () => {
        const texto = await mudar();
        await voltarParaFrente(page);
        if (texto) await expect(principal(page)).toContainText(texto);
        else await expect(principal(page).getByRole('listitem').first()).not.toContainText('A chegar');
      });
      if (!abriu) continue;
      await estaNaTela(page, 'admin', NOVA);
      const aberta = await principal(page).getByRole('heading', { level: 2 }).first().innerText();
      if (aberta !== 'Verdura 12, Kg') erradas.push(`${onde}: mirou Verdura 12 e abriu ${aberta}`);
    }
    expect(erradas).toEqual([]);
  });
}

test('nomes compridos cabem em 360 px, com letra normal e a 200%: Encomendas, Encomenda, Preço, Cancelar, Nova e A buscar', async ({ browser }) => {
  test.setTimeout(120_000);
  const fornecedor = `Sítio ${LONGO} dos Irmãos Oliveira`;
  const produto = `Abóbora ${LONGO}`;
  await sql('insert into fornecedores (nome) values ($1) on conflict do nothing', [fornecedor]);
  if ((await sql('select 1 from produtos where nome = $1', [produto])).length === 0) await criarProduto(produto, 'Caixa', null, 'com 12 bandejas de 500 g');
  const id = await encomendar({ produto, fornecedor, quantidade: 99999.999, preco: '99999.99', minutos: 60 * 24 * 100 });
  const { page } = await celular(browser, contas.admin);
  for (const [onde, caminho, pronto] of [
    ['Encomendas', RAIZ, principal(page).getByRole('listitem').first()],
    ['Encomenda', `${RAIZ}ver/?id=${id}`, link(page, 'Mudar preço')],
    ['Preço', `${RAIZ}preco/?encomenda=${id}`, page.getByLabel('Preço de 1 Caixa, em R$')],
    ['Cancelar', `${RAIZ}cancelar/?encomenda=${id}`, page.getByRole('group', { name: 'Motivo' })],
    ['Nova', `${RAIZ}nova/?produto=${await vinculo(produto, 'Caixa')}`, page.getByRole('group', { name: 'De quem' })],
  ]) {
    await page.goto(servidor.url + caminho);
    await expect(pronto).toBeVisible();
    await conferir(page, `${onde}, comprido`);
  }
  const { page: doRui } = await celular(browser, rui);
  await doRui.goto(servidor.url + COLETA[1]);
  await expect(doRui.getByRole('region', { name: 'A buscar' })).toContainText('99999,999');
  await conferir(doRui, 'A buscar, comprido');
  await doRui.screenshot({ path: test.info().outputPath('a-buscar-comprido.png'), fullPage: true });
  await sql('truncate encomendas cascade');
  await sql('delete from fornecedores where nome = $1', [fornecedor]);
});

test('dois donos com a mesma encomenda aberta: o preço do segundo é recusado com o digitado na tela, e cancelar o que acabou de chegar leva a ver', async ({ browser }) => {
  test.setTimeout(90_000);
  const id = await encomendar({ quantidade: 10, preco: '38.00' });
  const [{ page: tio }, { page: tia }] = [await celular(browser, contas.admin), await celular(browser, socia)];
  for (const page of [tio, tia]) {
    await page.goto(`${servidor.url}${RAIZ}preco/?encomenda=${id}`);
    await expect(principal(page)).toContainText(/Agora: R\$\s38,00/);
  }
  await tio.getByLabel('Preço de 1 Caixa, em R$').fill('40');
  await tia.getByLabel('Preço de 1 Caixa, em R$').fill('41');
  await botao(tio, 'Salvar').tap();
  await estaNaTela(tio, 'admin', ENCOMENDA);
  await botao(tia, 'Salvar').tap();
  await expect(principal(tia)).toContainText('Outra pessoa mudou o preço. Confira e salve de novo.');
  await expect(principal(tia)).toContainText(/Agora: R\$\s40,00/);
  await expect(tia.getByLabel('Preço de 1 Caixa, em R$')).toHaveValue('41,00');
  await conferir(tia, 'preço recusado');
  await botao(tia, 'Salvar').tap();
  await estaNaTela(tia, 'admin', ENCOMENDA);
  await expect(principal(tia)).toContainText(/R\$\s41,00 por Caixa/);

  for (const page of [tio, tia]) {
    await page.goto(`${servidor.url}${RAIZ}cancelar/?encomenda=${id}`);
    await page.locator('label', { hasText: 'Lancei errado' }).tap();
  }
  await botao(tio, 'Cancelar o que falta').tap();
  await estaNaTela(tio, 'admin', ENCOMENDA);
  await botao(tia, 'Cancelar o que falta').tap();
  await estaNaTela(tia, 'admin', ENCOMENDA);
  await expect(principal(tia)).toContainText(/Cancelada em .+, por Tio do Teste: Lancei errado\./);
  expect(await sql('select preco_unitario::float as p, trocado_em is null as vale from encomenda_precos order by definido_em')).toEqual([{ p: 38, vale: false }, { p: 40, vale: false }, { p: 41, vale: true }]);

  const outra = await encomendar({ quantidade: 4 });
  await tia.goto(`${servidor.url}${RAIZ}cancelar/?encomenda=${outra}`);
  await tia.locator('label', { hasText: 'Não vai chegar' }).tap();
  await chegar(outra, 4);
  await botao(tia, 'Cancelar o que falta').tap();
  await expect(principal(tia)).toContainText('Já chegou tudo desta encomenda.');
  await conferir(tia, 'cancelar a completa');
  await link(tia, 'Ver encomenda').tap();
  await expect(principal(tia)).toContainText('Chegou tudo.');
  expect(await sql('select cancelado_em from encomendas where id = $1', [outra])).toEqual([{ cancelado_em: null }]);
});

test('sem internet: Encomendas mostra a lista vista e avisa; aberta do zero, diz que não há conexão e volta com a rede; preço e cancelar não perdem o digitado', async ({ browser }) => {
  test.setTimeout(90_000);
  const id = await encomendar({ quantidade: 10, preco: '38.00' });
  const { page, context } = await celular(browser, contas.admin);
  await page.goto(servidor.url + RAIZ);
  await expect(principal(page)).toContainText('Falta chegar 10');
  await esperarApp(page);
  await context.setOffline(true);
  await voltarParaFrente(page);
  await expect(faixa(page)).toContainText(TEXTOS.semInternet);
  await expect(principal(page)).toContainText('Falta chegar 10');
  await conferir(page, 'Encomendas sem internet');
  for (const caminho of [RAIZ, NOVA[1], `${RAIZ}ver/?id=${id}`]) {
    await page.goto(servidor.url + caminho);
    await expect(principal(page)).toContainText(/Sem conexão/);
  }
  await context.setOffline(false);
  await expect(link(page, 'Mudar preço')).toBeVisible({ timeout: 15_000 });

  await link(page, 'Mudar preço').tap();
  await page.getByLabel('Preço de 1 Caixa, em R$').fill('40');
  await context.setOffline(true);
  await botao(page, 'Salvar').tap();
  await expect(principal(page).getByRole('alert')).toContainText(/Sem conexão/);
  await expect(page.getByLabel('Preço de 1 Caixa, em R$')).toHaveValue('40,00');
  await context.setOffline(false);
  // O servidor grava, e a resposta se perde: salvar de novo não é recusado.
  servidor.antes = (req, res) => {
    if (req.method === 'POST') res.end = () => res.destroy();
    return false;
  };
  await botao(page, 'Salvar').tap();
  await expect.poll(async () => (await sql('select 1 from encomenda_precos')).length).toBe(2);
  await expect(principal(page).getByRole('alert')).toBeVisible();
  servidor.antes = null;
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'admin', ENCOMENDA);
  await expect(principal(page)).toContainText(/R\$\s40,00 por Caixa/);
  expect(await sql('select 1 from encomenda_precos')).toHaveLength(2);
});

test('só com o teclado: busca o produto, diz quanto e o preço, escolhe de quem e encomenda; o erro leva ao campo', async ({ browser }) => {
  const { page } = await celular(browser, contas.admin);
  await page.goto(servidor.url + NOVA[1]);
  await page.getByLabel('Buscar produto').focus();
  await page.keyboard.type('tomate italiano caixa');
  const ate = async (alvo) => {
    for (let i = 0; i < 25; i += 1) {
      if (await alvo.evaluate((el) => el === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    await expect(alvo).toBeFocused();
  };
  await ate(botao(page, CAIXA));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 2, name: CAIXA })).toBeFocused();
  await ate(campo(page, CAIXA));
  await page.keyboard.type('7');
  await ate(page.getByLabel('Preço de 1 Caixa, em R$ (opcional)'));
  await page.keyboard.type('38,5');
  await page.keyboard.press('Enter');
  // Falta de quem: nada foi enviado, e o foco vai para lá.
  await expect(page.getByRole('group', { name: 'De quem' })).toBeFocused();
  await expect(principal(page)).toContainText('Escolha o fornecedor.');
  expect(await sql('select 1 from encomendas')).toEqual([]);
  await ate(botao(page, 'Maria'));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('radio', { name: 'Maria' })).toBeChecked();
  await ate(botao(page, 'Encomendar'));
  await page.keyboard.press('Enter');
  await estaNaTela(page, 'admin', ENCOMENDAS);
  expect(await sql('select quantidade::float as q, preco_unitario::float as p from encomendas e join encomenda_precos on encomenda_id = e.id')).toEqual([{ q: 7, p: 38.5 }]);
});

for (const [quem, papel] of [['outra funcionária', 'funcionario'], ['o dono', 'admin']]) {
  test(`a conta passa a ser de ${quem} entre lançar e anular o desfeito da fila: não é anulado no nome de outra pessoa, espera, e vai quando Rui volta`, async ({ browser }) => {
    test.setTimeout(90_000);
    const outra = papel === 'admin' ? contas.admin : ana;
    const id = await encomendar({ quantidade: 10 });
    const { page, context } = await celular(browser, rui);
    await page.goto(servidor.url + COLETA[1]);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('opcoes-da-coleta'))).not.toBeNull();
    await esperarApp(page);
    await context.setOffline(true);
    await irLancar(page).tap();
    await expect(principal(page)).toContainText('Sem internet. Pode lançar');
    await expect(faixa(page)).toBeVisible();
    await escolherProduto(page, CAIXA);
    await campo(page, CAIXA).fill('6');
    await escolherFornecedor(page, 'João');
    await lancar(page).tap();
    await estaNaTela(page, 'funcionario', COLETA);
    await page.goto(servidor.url + ENVIOS[1]);
    await page.getByRole('button', { name: /^Desfazer: / }).tap();
    await page.getByRole('dialog').getByRole('button', { name: 'Desfazer' }).tap();
    await expect(principal(page)).toContainText('Desfeito. Vai entrar como anulado.');
    // O lançamento já saiu com a sessão de Rui. Antes de a resposta voltar, o cookie do aparelho vira o da outra pessoa.
    const anulacoes = [];
    servidor.antes = (req, res) => {
      if (req.url.endsWith('/anular')) res.on('finish', () => anulacoes.push(res.statusCode));
      if (req.method !== 'POST' || req.url !== '/api/coleta/lancamentos' || anulacoes.length > 0) return false;
      void contas.entrarPelaApi(context, servidor.url, outra).then(() => servidor.responder(req, res));
      return true;
    };
    await context.setOffline(false);
    await expect.poll(() => anulacoes[0], { timeout: 15_000 }).toBe(409);
    await page.waitForTimeout(1500);
    expect((await gravadas()).map(({ qtd, por, motivo }) => [qtd, por, motivo])).toEqual([[6, 'Rui', null]]);
    expect((await naFila(page)).map(({ situacao, desfeito }) => [situacao, desfeito])).toEqual([['aguardando', true]]);

    servidor.antes = null;
    await contas.entrarPelaApi(context, servidor.url, rui);
    await page.goto(servidor.url + COLETA[1]);
    await esperarFila(page, 0, 15_000);
    expect(await sql('select p.nome as por, motivo_anulacao as motivo from coletas k join perfis p on p.id = k.anulado_por')).toEqual([{ por: 'Rui', motivo: 'Desfeito antes de ser enviado.' }]);
    expect(await sql('select sum(x.quantidade)::float as n from encomenda_coletas x join coletas k on k.id = x.coleta_id where k.anulado_em is null and x.encomenda_id = $1', [id])).toEqual([{ n: null }]);
  });

  test(`a tela Anular aberta por Rui, e a conta passa a ser de ${quem}: nada é anulado, e a tela diz`, async ({ browser }) => {
    const lancado = await gravar(rui, { quantidade: 6 });
    const { page, context } = await celular(browser, rui);
    await page.goto(`${servidor.url}${ANULAR[1]}?lancamento=${lancado}`);
    await page.getByRole('radio', { name: 'Quantidade errada' }).check();
    await contas.entrarPelaApi(context, servidor.url, papel === 'admin' ? contas.admin : ana);
    const recusado = page.waitForResponse((res) => res.url().endsWith('/anular'));
    await botao(page, 'Anular lançamento').tap();
    expect((await recusado).status()).toBe(409);
    await page.waitForTimeout(1000);
    expect((await gravadas()).map(({ motivo }) => motivo)).toEqual([null]);
    // A tela passa a ser a de quem está dentro agora, e não a de Rui.
    expect((await quemEntrou(page)).usuario.papel).toBe(papel);
  });
}
