// 1.10b: `Formulario` ganhou o botão preso, e o "Voltar" da moldura, a data. Os outros formulários continuam como eram, e só Lançar muda. E lançar só com o teclado.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { campo, conferir } = require('./loja');
const { estaNaTela, titulo } = require('./telas');
const { COLETA, LANCAR, CAIXA, abrirColetas, esperarFila } = require('./coletas');

let tudo;
let contas, servidor, sql, rui, celular, vinculo, novaPessoa, gravadas;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, rui, celular, vinculo, novaPessoa, gravadas } = tudo);
});
test.beforeEach(() => tudo.preparar());
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

// Onde está o botão que envia, a que formulário ele pertence e se algum `id` se repete na página.
const botaoDeEnviar = (page) =>
  page.evaluate(() => {
    const base = document.querySelector('nav').parentElement;
    const botoes = [...document.querySelectorAll('button[type="submit"]')];
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    return {
      quantos: botoes.length, formularios: document.forms.length, noFormulario: botoes.every((b) => b.closest('form') === b.form), presoAoMenu: botoes.some((b) => base.contains(b)),
      ligado: botoes.every((b) => b.form === document.forms[0]), idsRepetidos: ids.length - new Set(ids).size,
    };
  });
const COMUM = { quantos: 1, formularios: 1, noFormulario: true, presoAoMenu: false, ligado: true, idsRepetidos: 0 };

test('admin: nos outros formulários o botão continua no fim do formulário, e "Voltar" leva só o id', async ({ browser }) => {
  test.setTimeout(120_000);
  const bia = await novaPessoa('Bia');
  const { context: dela } = await celular(browser, bia);
  const { data: { datas, enderecos } } = await (await dela.request.get(`${servidor.url}/api/opcoes-de-entrega`)).json();
  const res = await dela.request.post(`${servidor.url}/api/pedidos`, {
    headers: { Origin: servidor.url },
    data: { id: randomUUID(), dataEntrega: datas[3].data, enderecoId: enderecos[0].id, itens: [{ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade: 4, precoCentavos: 7500 }] },
  });
  expect(res.status()).toBe(201);
  const [{ nota, item, endereco }] = await sql(
    'select n.id as nota, i.id as item, n.endereco_id as endereco from notas n join pedidos p on p.nota_id = n.id join pedido_itens i on i.pedido_id = p.id where n.cliente_id = $1', [bia.clienteId]
  );
  const [[{ id: pessoa }], [{ id: fornecedor }], [{ id: unidade }], [{ id: produto }]] = await Promise.all([
    sql('select id from perfis where telefone = $1', [bia.telefone]), sql("select id from fornecedores where nome = 'João'"), sql("select id from unidades where nome = 'Caixa'"), sql("select id from produtos where nome = 'Rúcula'"),
  ]);
  const pagamento = randomUUID();
  await sql(
    `insert into pagamentos_fornecedor (id, fornecedor_id, valor, metodo, pago_em, lancado_por)
     select $1, $2, 10, 'pix', (now() at time zone 'America/Sao_Paulo')::date, id from perfis where telefone = $3`,
    [pagamento, fornecedor, contas.admin.telefone]
  );
  const { page } = await celular(browser, contas.admin);
  const MAIS = '/equipe/mais';
  for (const [caminho, volta] of [
    [`${MAIS}/fornecedores/novo/`, `${MAIS}/fornecedores/`],
    [`${MAIS}/fornecedores/editar/?fornecedor=${fornecedor}`, `${MAIS}/fornecedores/ver/?id=${fornecedor}`],
    // Link guardado, de antes da tela Fornecedor.
    [`${MAIS}/fornecedores/editar/?id=${fornecedor}`, `${MAIS}/fornecedores/ver/?id=${fornecedor}`],
    [`${MAIS}/fornecedores/estornar/?fornecedor=${fornecedor}&pagamento=${pagamento}`, `${MAIS}/fornecedores/ver/?id=${fornecedor}`],
    [`${MAIS}/clientes/novo/`, `${MAIS}/clientes/`],
    [`${MAIS}/clientes/editar/?cliente=${bia.clienteId}`, `${MAIS}/clientes/ver/?id=${bia.clienteId}`],
    [`${MAIS}/clientes/endereco-novo/?cliente=${bia.clienteId}`, `${MAIS}/clientes/ver/?id=${bia.clienteId}`],
    [`${MAIS}/clientes/endereco/?cliente=${bia.clienteId}&id=${endereco}`, `${MAIS}/clientes/ver/?id=${bia.clienteId}`],
    [`${MAIS}/clientes/pessoa/?cliente=${bia.clienteId}&id=${pessoa}`, `${MAIS}/clientes/ver/?id=${bia.clienteId}`],
    [`${MAIS}/equipe/nova/`, `${MAIS}/equipe/`],
    [`${MAIS}/unidades/nova/`, `${MAIS}/unidades/`],
    [`${MAIS}/unidades/editar/?id=${unidade}`, `${MAIS}/unidades/`],
    [`${MAIS}/produtos/novo/`, `${MAIS}/produtos/`],
    [`${MAIS}/produtos/editar/?id=${produto}`, `${MAIS}/produtos/`],
    [`/equipe/notas/item/?nota=${nota}&id=${item}`, `/equipe/notas/ver/?id=${nota}`],
    [`/equipe/notas/cancelar/?nota=${nota}`, `/equipe/notas/ver/?id=${nota}`],
  ]) {
    await page.goto(servidor.url + caminho);
    await expect(page.locator('button[type="submit"]').first(), caminho).toBeVisible();
    expect([caminho, await botaoDeEnviar(page)]).toEqual([caminho, COMUM]);
    await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
    await expect(page, caminho).toHaveURL(servidor.url + volta);
  }
});

test('Entrar, Convite e "Não encontrei o produto" também; em Lançar, o botão fica junto do menu e envia o formulário', async ({ browser }) => {
  const { page } = await celular(browser, await novaPessoa('Iara'));
  await page.goto(`${servidor.url}/cliente/catalogo/escrever/`);
  await expect(page.locator('button[type="submit"]')).toBeVisible();
  expect(await botaoDeEnviar(page)).toEqual(COMUM);

  const fora = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const semLogin = await fora.newPage();
  const convite = await contas.convidar('Téo', 'funcionario');
  for (const caminho of ['/entrar/', convite.caminho]) {
    await semLogin.goto(servidor.url + caminho);
    await expect(semLogin.locator('button[type="submit"]')).toBeVisible();
    expect(await semLogin.evaluate(() => [document.forms.length, document.querySelector('button[type="submit"]').closest('form') === document.forms[0]])).toEqual([1, true]);
  }
  await fora.close();

  const { page: doRui } = await celular(browser, rui);
  await doRui.goto(servidor.url + LANCAR[1]);
  await doRui.getByRole('button', { name: CAIXA, exact: true }).tap();
  await expect(doRui.getByRole('button', { name: 'Lançar', exact: true })).toBeVisible();
  expect(await botaoDeEnviar(doRui)).toEqual({ ...COMUM, noFormulario: false, presoAoMenu: true });
});

test('cadastrar fornecedor: Enter mostra o erro no campo, e corrigido grava uma vez', async ({ browser }) => {
  const { page } = await celular(browser, contas.admin);
  await page.goto(`${servidor.url}/equipe/mais/fornecedores/novo/`);
  const nome = page.getByLabel('Nome do fornecedor');
  await nome.focus();
  await page.keyboard.press('Enter');
  await expect(nome).toBeFocused();
  await expect(nome).toHaveAttribute('aria-invalid', 'true');
  await nome.fill('Sítio Novo');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(titulo(page)).toHaveText('Fornecedores');
  expect(await sql("select nome from fornecedores where nome = 'Sítio Novo'")).toHaveLength(1);
  await sql("delete from fornecedores where nome = 'Sítio Novo'");
});

test('só com o teclado: escolher o produto, dizer quanto, escolher de quem e lançar com Enter', async ({ browser }) => {
  const { page } = await celular(browser, rui);
  await page.goto(servidor.url + LANCAR[1]);
  const irAte = async (alvo) => {
    for (let i = 0; i < 40; i += 1) {
      if (await alvo.evaluate((el) => el === document.activeElement).catch(() => false)) return;
      await page.keyboard.press('Tab');
    }
    throw new Error('O Tab não chegou.');
  };
  await expect(page.getByLabel('Buscar produto')).toBeVisible();
  await irAte(page.getByLabel('Buscar produto'));
  await page.keyboard.type('tomate');
  await irAte(page.getByRole('button', { name: CAIXA, exact: true }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 2, name: CAIXA })).toBeFocused();
  await irAte(campo(page, CAIXA));
  await page.keyboard.type('6');
  await irAte(page.getByLabel('Buscar fornecedor'));
  await page.keyboard.type('jo');
  // Enter na busca procura, e não lança.
  await page.keyboard.press('Enter');
  expect(await gravadas()).toEqual([]);
  await irAte(page.getByRole('button', { name: 'João', exact: true }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('radio', { name: 'João' })).toBeFocused();
  await expect(page.getByRole('radio', { name: 'João' })).toBeChecked();
  await conferir(page, 'lançar pelo teclado');
  await irAte(page.getByRole('button', { name: 'Lançar', exact: true }));
  await page.keyboard.press('Enter');
  await estaNaTela(page, 'funcionario', COLETA);
  await esperarFila(page);
  expect((await gravadas()).map(({ de, qtd }) => [de, qtd])).toEqual([['João', 6]]);
});
