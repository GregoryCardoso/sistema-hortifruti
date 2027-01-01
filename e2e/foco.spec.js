// Teclado em 360 px, com letra normal e a 200%: em nenhuma tela com campos o que recebe o foco fica atrás do que é preso em cima ou embaixo (lib/margemDoFoco.ts).
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { CATALOGO, principal, mais, campo, irRevisar, enviar, abrirLoja } = require('./loja');
const { estaNaTela, item } = require('./telas');
const { COLETA, LANCAR, ENVIOS, lancar, escolherProduto, escolherFornecedor } = require('./coletas');

let loja;
let contas, servidor, sql, criarProduto, vinculo, novaPessoa;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, criarProduto, vinculo, novaPessoa } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  for (let i = 10; i < 22; i += 1) await criarProduto(`Verdura ${i}`, 'Caixa', null);
});
const outros = [];
test.afterEach(async () => {
  await Promise.all(outros.splice(0).map((c) => c.close()));
});
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
async function pedir(context, { semPreco = true } = {}) {
  const { data: { datas, enderecos } } = await (await context.request.get(`${servidor.url}/api/opcoes-de-entrega`)).json();
  const itens = [{ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade: 4, precoCentavos: 7500 }];
  for (let i = 10; semPreco && i < 16; i += 1) itens.push({ produtoUnidadeId: await vinculo(`Verdura ${i}`, 'Caixa'), quantidade: 2 });
  const res = await context.request.post(`${servidor.url}/api/pedidos`, { headers: { Origin: servidor.url }, data: { id: randomUUID(), dataEntrega: datas[3].data, enderecoId: enderecos[0].id, itens } });
  expect(res.status()).toBe(201);
  const { id } = (await res.json()).data.pedido;
  const [{ nota, item: umItem }] = await sql('select p.nota_id as nota, i.id as item from pedidos p join pedido_itens i on i.pedido_id = p.id where p.id = $1 limit 1', [id]);
  return { id, nota, item: umItem };
}

// Vai até o fim com Tab e volta com Shift+Tab. Devolve quem ficou escondido e quantos receberam o foco no conteúdo.
async function percorrer(page) {
  const escondidos = [];
  let quantos = 0;
  for (const tecla of ['Tab', 'Shift+Tab']) {
    await page.evaluate((ida) => {
      document.activeElement.blur();
      if (ida) scrollTo(0, 0);
      const alvo = ida ? document.querySelector('h1') : document.querySelector('nav a');
      alvo.focus();
    }, tecla === 'Tab');
    for (let i = 0; i < 120; i += 1) {
      await page.keyboard.press(tecla);
      const foco = await page.evaluate(() => {
        const el = document.activeElement;
        const base = document.querySelector('nav').parentElement;
        if (!el.closest('main')) return { fim: el.closest('header') !== null || el === document.body || base.contains(el), topo: el.closest('header') !== null };
        const alvo = ['checkbox', 'radio'].includes(el.type) ? el.closest('label') : el;
        const { top, bottom } = alvo.getBoundingClientRect();
        const presoEmCima = [...document.querySelectorAll('main p')].find((p) => p.innerText.startsWith('Pedido para '));
        const de = Math.max(0, presoEmCima ? presoEmCima.getBoundingClientRect().bottom : 0);
        const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(el);
        // O botão do calendário fica dentro do campo de data, e o navegador desenha o contorno nele, e não no campo.
        const noCalendario = el.type === 'date' && !el.matches(':focus-visible');
        return {
          nome: el.getAttribute('aria-label') ?? el.getAttribute('name') ?? el.innerText.slice(0, 40),
          visivel: Math.round(Math.min(bottom, base.getBoundingClientRect().top) - Math.max(top, de)), altura: Math.round(bottom - top),
          marcado: noCalendario || (outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2) || boxShadow !== 'none',
        };
      });
      // Na ida, o cabeçalho ainda vem antes do conteúdo.
      if (foco.fim) {
        if (tecla === 'Tab' && foco.topo) continue;
        if (tecla === 'Shift+Tab' && !foco.topo) continue;
        break;
      }
      quantos += 1;
      if (foco.visivel < Math.min(24, foco.altura) || !foco.marcado) escondidos.push({ tecla, ...foco });
    }
  }
  return { escondidos, quantos };
}
async function conferirFoco(page, onde, minimo) {
  for (const letra of ['', '200%']) {
    await page.evaluate((t) => (document.documentElement.style.fontSize = t), letra);
    const { escondidos, quantos } = await percorrer(page);
    expect([onde, letra, escondidos]).toEqual([onde, letra, []]);
    expect([onde, quantos >= minimo * 2, quantos]).toEqual([onde, true, quantos]);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
}

test('cliente: Catálogo com o botão de revisar, Revisar, Não encontrei, Pedido e Alterar', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await celular(browser, await novaPessoa('Ana'));
  const { id } = await pedir(context);
  await page.goto(servidor.url + CATALOGO[1]);
  for (const nome of ['Tomate italiano, Caixa', 'Rúcula, Molho', 'Verdura 10, Caixa', 'Verdura 11, Caixa']) await mais(page, nome).tap();
  await expect(irRevisar(page)).toBeVisible();
  await conferirFoco(page, 'Catálogo', 15);
  await irRevisar(page).tap();
  await expect(enviar(page)).toBeVisible();
  await conferirFoco(page, 'Revisar', 8);
  for (const [onde, caminho, pronto, minimo] of [
    ['Não encontrei', '/cliente/catalogo/escrever/', page.getByLabel('Nome do produto'), 4],
    ['Pedido', `/cliente/pedidos/ver/?id=${id}`, page.getByRole('link', { name: 'Alterar pedido' }), 2],
    ['Alterar', `/cliente/pedidos/alterar/?pedido=${id}`, campo(page, 'Verdura 15, Caixa'), 14],
    ['Notas', '/cliente/notas/', page.getByLabel('Mostrar'), 1],
  ]) {
    await page.goto(servidor.url + caminho);
    await expect(pronto).toBeVisible();
    await conferirFoco(page, onde, minimo);
  }
});

test('admin: Pedidos, Itens aguardando, Somar por produto, Notas, Nota, Editar item, Mudar pedido, Preços do dia, Produtos e cadastros', async ({ browser }) => {
  test.setTimeout(120_000);
  const bia = await novaPessoa('Bia');
  const { id, nota, item: umItem } = await pedir((await celular(browser, bia)).context);
  const { nota: semFalta } = await pedir((await celular(browser, await novaPessoa('Davi'))).context, { semPreco: false });
  const { page } = await celular(browser, contas.admin);
  for (const [onde, caminho, pronto, minimo] of [
    ['Pedidos', '/equipe/pedidos/', page.getByRole('link', { name: /^Ver nota/ }), 5],
    ['Somar por produto', '/equipe/pedidos/por-produto/', principal(page).getByRole('listitem'), 1],
    ['Emitir nota', `/equipe/pedidos/emitir/?id=${semFalta}`, page.getByLabel('Data da entrega'), 2],
    ['Notas', '/equipe/notas/', page.getByLabel('Situação'), 4],
    ['Nota', `/equipe/notas/ver/?id=${nota}`, page.getByRole('link', { name: /^Editar item/ }).first(), 8],
    ['Editar item', `/equipe/notas/item/?nota=${nota}&id=${umItem}`, page.getByLabel('Motivo'), 4],
    ['Mudar pedido', `/equipe/notas/pedido/?nota=${nota}&id=${id}`, page.getByLabel('Motivo'), 3],
    ['Preços do dia', '/equipe/mais/precos/', page.getByLabel('Preço em R$ de Verdura 21, Caixa', { exact: true }), 14],
    ['Produtos', '/equipe/mais/produtos/', page.getByRole('link', { name: /Verdura 21/ }), 14],
    ['Novo produto', '/equipe/mais/produtos/novo/', page.getByLabel('Nome'), 5],
    ['Novo cliente', '/equipe/mais/clientes/novo/', page.getByLabel('Nome'), 3],
    ['Novo fornecedor', '/equipe/mais/fornecedores/novo/', page.getByLabel('Nome'), 3],
    ['Lançar perda', '/equipe/mais/perdas/lancar/', page.getByLabel('Buscar produto'), 5],
    ['Contar produto', '/equipe/mais/estoque/contar/', page.getByLabel('Buscar produto'), 5],
    ['Cliente', `/equipe/mais/clientes/ver/?id=${bia.clienteId}`, principal(page).getByRole('link').first(), 3],
  ]) {
    await page.goto(servidor.url + caminho);
    await expect(pronto.first()).toBeVisible();
    await conferirFoco(page, onde, minimo);
  }
});

test('admin: Encomendas, Nova encomenda, Encomenda, Preço e Cancelar', async ({ browser }) => {
  test.setTimeout(90_000);
  await sql("insert into fornecedores (nome) select 'Horta ' || g from generate_series(10, 15) g");
  for (let i = 10; i < 20; i += 1) {
    await sql(
      `insert into encomendas (id, fornecedor_id, produto_unidade_id, nome, unidade, quantidade, encomendado_por)
       select $1, f.id, $2, $3, 'Caixa', 5, p.id from fornecedores f, perfis p where f.nome = 'Horta 10' and p.telefone = $4`,
      [randomUUID(), await vinculo(`Verdura ${i}`, 'Caixa'), `Verdura ${i}`, contas.admin.telefone]
    );
  }
  const [{ id }] = await sql("select id from encomendas where nome = 'Verdura 10'");
  const { page } = await celular(browser, contas.admin);
  for (const [onde, caminho, pronto, minimo] of [
    ['Encomendas', '/equipe/pedidos/encomendas/', page.getByRole('link', { name: /^Verdura 19/ }), 11],
    ['Nova encomenda, com os produtos', '/equipe/pedidos/encomendas/nova/', page.getByRole('button', { name: 'Verdura 21, Caixa' }), 14],
    ['Nova encomenda', `/equipe/pedidos/encomendas/nova/?produto=${await vinculo('Verdura 10', 'Caixa')}`, page.getByRole('button', { name: 'Horta 15' }), 12],
    ['Encomenda', `/equipe/pedidos/encomendas/ver/?id=${id}`, page.getByRole('link', { name: 'Pôr preço' }), 2],
    ['Preço da encomenda', `/equipe/pedidos/encomendas/preco/?encomenda=${id}`, page.getByLabel('Preço de 1 Caixa, em R$'), 2],
    ['Cancelar encomenda', `/equipe/pedidos/encomendas/cancelar/?encomenda=${id}`, page.getByRole('group', { name: 'Motivo' }), 2],
  ]) {
    await page.goto(servidor.url + caminho);
    await expect(pronto).toBeVisible();
    await conferirFoco(page, onde, minimo);
  }
});

test('funcionário: Coleta, Lançar, Anular, Corrigir e Envios', async ({ browser }) => {
  test.setTimeout(90_000);
  const rui = await contas.convidar('Rui', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
  for (let i = 10; i < 18; i += 1) await sql('insert into fornecedores (nome) values ($1)', [`Lavoura ${i}`]);
  for (let i = 10; i < 22; i += 1) {
    await sql(
      `insert into coletas (produto_unidade_id, nome, unidade, fornecedor_id, quantidade, lancado_por, lancado_em)
       select $1, $2, 'Caixa', (select id from fornecedores where nome = 'Lavoura 10'), 3, id, now() from perfis where telefone = $3`,
      [await vinculo(`Verdura ${i}`, 'Caixa'), `Verdura ${i}`, rui.telefone]
    );
  }
  const [{ id }] = await sql("select id from coletas where nome = 'Verdura 10'");
  const { page } = await celular(browser, rui);
  for (const [onde, caminho, pronto, minimo] of [
    ['Coleta', '/equipe/coleta/', page.getByRole('link', { name: /^Verdura 21/ }), 13],
    ['Lançar, com os produtos', '/equipe/coleta/lancar/', page.getByRole('button', { name: 'Verdura 21, Caixa' }), 14],
    ['Lançar', `/equipe/coleta/lancar/?id=${id}`, page.getByRole('button', { name: 'Lavoura 17' }), 13],
    ['Anular', `/equipe/coleta/anular/?lancamento=${id}`, page.getByRole('group', { name: 'Motivo' }), 2],
    ['Corrigir', `/equipe/coleta/corrigir/?lancamento=${id}`, page.getByRole('radio', { name: 'Lavoura 10' }), 6],
  ]) {
    await page.goto(servidor.url + caminho);
    await expect(pronto).toBeVisible();
    await conferirFoco(page, onde, minimo);
  }
  // Com itens esperando: o servidor não responde.
  servidor.antes = (req, res) => {
    if (req.method !== 'POST') return false;
    res.writeHead(503).end();
    return true;
  };
  try {
    for (const [produto, fornecedor] of [['Verdura 10', 'Lavoura 11'], ['Verdura 11', 'Lavoura 12']]) {
      await page.goto(servidor.url + LANCAR[1]);
      await escolherProduto(page, `${produto}, Caixa`);
      await campo(page, `${produto}, Caixa`).fill('5');
      await escolherFornecedor(page, fornecedor);
      await lancar(page).tap();
      await estaNaTela(page, 'funcionario', COLETA);
    }
    await page.goto(servidor.url + ENVIOS[1]);
    await expect(page.getByRole('button', { name: /^Desfazer/ })).toHaveCount(2);
    await conferirFoco(page, 'Envios', 2);
  } finally {
    servidor.antes = null;
  }
});

test('a folga de cima vale só enquanto "Pedido para" está na tela, e a de baixo acompanha a ação e o menu', async ({ browser }) => {
  const caio = await novaPessoa('Caio');
  const { page } = await celular(browser, contas.admin);
  const folgas = () => page.evaluate(() => {
    const { scrollPaddingTop: cima, scrollPaddingBottom: baixo } = getComputedStyle(document.documentElement);
    return { cima: parseFloat(cima), baixo: Math.round(parseFloat(baixo) - document.querySelector('nav').parentElement.offsetHeight) };
  });
  await page.goto(`${servidor.url}/equipe/hoje/pedir/catalogo/?id=${caio.clienteId}`);
  await expect(mais(page, 'Tomate italiano, Caixa')).toBeVisible();
  const faixa = await page.getByText(`Pedido para Loja de Caio`, { exact: true }).evaluate((el) => el.offsetHeight);
  await expect.poll(folgas).toEqual({ cima: faixa + 24, baixo: 24 });
  // A ação aparece, e a folga cresce junto.
  await mais(page, 'Tomate italiano, Caixa').tap();
  await expect(irRevisar(page)).toBeVisible();
  await expect.poll(folgas).toEqual({ cima: faixa + 24, baixo: 24 });
  await conferirFoco(page, 'Catálogo da equipe', 15);
  await item(page, 'Coleta').tap();
  await estaNaTela(page, 'admin', ['Coleta', '/equipe/coleta/']);
  await expect.poll(folgas).toEqual({ cima: 24, baixo: 24 });
});

test('admin: Lançar coleta com preço, Preços da compra, Fornecedor, Lançar pagamento e Estornar', async ({ browser }) => {
  test.setTimeout(90_000);
  await sql("insert into fornecedores (nome) values ('Horta das compras')");
  for (let i = 10; i < 16; i += 1) {
    await sql(
      `insert into coletas (produto_unidade_id, nome, unidade, quantidade, fornecedor_id, lancado_por)
       select $1, $2, 'Caixa', 5, f.id, p.id from fornecedores f, perfis p where f.nome = 'Horta das compras' and p.telefone = $3`,
      [await vinculo(`Verdura ${i}`, 'Caixa'), `Verdura ${i}`, contas.admin.telefone]
    );
  }
  const { page } = await celular(browser, contas.admin);
  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, 'Verdura 10, Caixa');
  await expect(page.getByLabel(/^Preço de 1 Caixa/)).toBeVisible();
  await conferirFoco(page, 'Lançar coleta, admin', 7);
  await page.goto(`${servidor.url}/equipe/coleta/precos/`);
  await expect(page.getByLabel(/^Preço em R\$ de/).nth(5)).toBeVisible();
  await conferirFoco(page, 'Preços da compra', 7);

  const [{ id: fornecedor }] = await sql("select id from fornecedores where nome = 'Horta das compras'");
  await sql(
    `insert into pagamentos_fornecedor (id, fornecedor_id, valor, metodo, pago_em, lancado_por)
     select gen_random_uuid(), $1, 10 * g, 'cheque', (now() at time zone 'America/Sao_Paulo')::date, p.id from generate_series(1, 8) g, perfis p where p.telefone = $2`,
    [fornecedor, contas.admin.telefone]
  );
  const [{ id: pagamento }] = await sql('select id from pagamentos_fornecedor where fornecedor_id = $1 limit 1', [fornecedor]);
  const DELE = `${servidor.url}/equipe/mais/fornecedores`;
  await page.goto(`${DELE}/ver/?id=${fornecedor}`);
  await expect(page.getByRole('link', { name: /^Estornar/ })).toHaveCount(8);
  await conferirFoco(page, 'Fornecedor', 11);
  await page.goto(`${DELE}/pagar/?fornecedor=${fornecedor}`);
  await expect(page.getByLabel('Valor pago, em R$')).toBeVisible();
  await conferirFoco(page, 'Lançar pagamento', 3);
  await page.goto(`${DELE}/estornar/?fornecedor=${fornecedor}&pagamento=${pagamento}`);
  await expect(page.getByRole('radio').first()).toBeVisible();
  await conferirFoco(page, 'Estornar pagamento', 2);
});

test('admin: Lançamentos, Lançar, Lançamento e Anular, do financeiro', async ({ browser }) => {
  test.setTimeout(90_000);
  await sql(
    `insert into lancamentos (id, tipo, categoria_id, valor, data, criado_por)
     select gen_random_uuid(), 'despesa', c.id, 10 * g, (now() at time zone 'America/Sao_Paulo')::date, p.id
     from generate_series(1, 8) g, perfis p, categorias_financeiras c where p.telefone = $1 and c.nome = 'Combustível'`,
    [contas.admin.telefone]
  );
  const [{ id }] = await sql('select id from lancamentos limit 1');
  const { page } = await celular(browser, contas.admin);
  const DELE = `${servidor.url}/equipe/mais/financeiro`;
  await page.goto(`${DELE}/lancamentos/`);
  await expect(principal(page).getByRole('link')).toHaveCount(8);
  await conferirFoco(page, 'Lançamentos', 9);
  await page.goto(`${DELE}/lancar/`);
  await page.locator('label', { hasText: 'Despesa' }).tap();
  await page.locator('label', { hasText: 'Sim' }).tap();
  await expect(page.getByLabel('Quando pagou')).toBeVisible();
  await conferirFoco(page, 'Lançar', 8);
  await page.goto(`${DELE}/lancamento/?id=${id}`);
  await expect(page.getByLabel('Quando pagou')).toBeVisible();
  await conferirFoco(page, 'Lançamento', 4);
  await page.goto(`${DELE}/anular/?lancamento=${id}`);
  await expect(page.getByRole('radio').first()).toBeVisible();
  await conferirFoco(page, 'Anular lançamento financeiro', 1);
  await page.goto(`${DELE}/recebido/?periodo=semana`);
  await page.getByLabel('Período').selectOption('datas');
  await expect(page.getByRole('button', { name: 'Ver', exact: true })).toBeVisible();
  await conferirFoco(page, 'Recebido por pessoa', 4);
  await page.goto(`${DELE}/mais-vendidos/`);
  await expect(page.getByRole('radio', { name: 'Pedra' })).toBeVisible();
  await conferirFoco(page, 'Mais vendidos', 4);
  await page.goto(`${DELE}/exportar/`);
  await expect(page.getByRole('button', { name: 'Baixar Lançamentos' })).toBeVisible();
  await conferirFoco(page, 'Exportar mês', 6);
});

test('admin: Corrigir venda, o produto da correção e Corrigir perda', async ({ browser }) => {
  test.setTimeout(90_000);
  const [{ id: dono }] = await sql('select id from perfis where telefone = $1', [contas.admin.telefone]);
  const [venda, perda] = [randomUUID(), randomUUID()];
  await sql("insert into vendas_pedra (id, data, valor_pix, vendido_por) values ($1, (now() at time zone 'America/Sao_Paulo')::date, 50, $2)", [venda, dono]);
  for (let i = 10; i < 15; i += 1) {
    await sql("insert into venda_pedra_itens (venda_id, produto_unidade_id, nome, unidade, quantidade, preco_unitario) values ($1, $2, $3, 'Caixa', 2, 5)", [venda, await vinculo(`Verdura ${i}`, 'Caixa'), `Verdura ${i}`]);
  }
  await sql("insert into perdas (id, produto_unidade_id, nome, unidade, quantidade, motivo, lancado_por) values ($1, $2, 'Verdura 10', 'Caixa', 2, 'Estragou', $3)", [perda, await vinculo('Verdura 10', 'Caixa'), dono]);
  const { page } = await celular(browser, contas.admin);
  await page.goto(`${servidor.url}/equipe/pedra/corrigir/?venda=${venda}`);
  await expect(page.getByRole('button', { name: /^Tirar / })).toHaveCount(5);
  // Cinco "Tirar", o modo, adicionar, as três formas com o botão de cada uma, e salvar.
  await conferirFoco(page, 'Corrigir venda', 13);
  await page.getByRole('link', { name: 'Adicionar produto' }).tap();
  await expect(page.getByRole('button', { name: 'Verdura 21, Caixa' })).toBeVisible();
  await conferirFoco(page, 'Produto da correção, a lista', 14);
  await escolherProduto(page, 'Verdura 21, Caixa');
  await conferirFoco(page, 'Produto da correção', 4);
  await page.goto(`${servidor.url}/equipe/mais/perdas/corrigir/?id=${perda}`);
  await expect(page.getByRole('radio', { name: 'Estragou' })).toBeChecked();
  await conferirFoco(page, 'Corrigir perda', 5);
});

test('admin: Financeiro, A receber e A pagar', async ({ browser }) => {
  await sql(
    `insert into lancamentos (id, tipo, categoria_id, valor, data, criado_por)
     select gen_random_uuid(), 'despesa', c.id, 10 * g, (now() at time zone 'America/Sao_Paulo')::date, p.id
     from generate_series(1, 8) g, perfis p, categorias_financeiras c where p.telefone = $1 and c.nome = 'Combustível'`,
    [contas.admin.telefone]
  );
  const { page } = await celular(browser, contas.admin);
  const DELE = `${servidor.url}/equipe/mais/financeiro`;
  await page.goto(`${DELE}/`);
  await expect(page.getByRole('heading', { name: 'Resultado' })).toBeVisible();
  await page.getByLabel('Período').selectOption('datas');
  await expect(page.getByRole('button', { name: 'Ver', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Resultado' })).toBeVisible();
  await conferirFoco(page, 'Financeiro', 8);
  await page.goto(`${DELE}/a-receber/`);
  await expect(principal(page)).toContainText('Total a receber');
  await conferirFoco(page, 'A receber', 0);
  await page.goto(`${DELE}/a-pagar/`);
  await expect(page.getByRole('link', { name: /^Marcar como paga/ }).first()).toBeVisible();
  await conferirFoco(page, 'A pagar', 8);
});
