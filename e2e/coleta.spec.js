// Fatia 1.8: a lista de coleta no celular, com banco de verdade. Fecha o "Pronto quando" da Etapa 1.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, esperarApp, faixa } = require('./helpers');
const { voltarParaFrente, entrar, sair } = require('./contas');
const { CATALOGO, REVISAR, PEDIDO, LONGO, principal, campo, irRevisar, enviar, conferir, abrirLoja } = require('./loja');
const { estaNaTela, item, titulo } = require('./telas');

const COLETA = ['Coleta', '/equipe/coleta/'];
const HOJE = ['Hoje', '/equipe/hoje/'];
const CAIXA = 'Tomate italiano, Caixa';

let loja;
let contas, servidor, sql, criarProduto, vinculo, novaPessoa;
let rui, adminId;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, criarProduto, vinculo, novaPessoa } = loja);
  await sql("update configuracoes set limite_dias_antes = 0, limite_hora = '23:59'");
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  adminId = (await sql("select id from perfis where papel = 'admin'"))[0].id;
  rui = await contas.convidar('Rui', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
});
// Um teste não pode começar em um dia e acabar no outro. A coleta soma o dia todo: cada teste começa sem notas.
test.beforeEach(async () => {
  await sql('truncate notas, coletas cascade');
  const [{ falta }] = await sql("select extract(epoch from date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day' - (now() at time zone 'America/Sao_Paulo'))::float as falta");
  if (falta > 180) return;
  test.setTimeout(test.info().timeout + 190_000);
  await new Promise((resolve) => setTimeout(resolve, (falta + 1) * 1000));
});
const outros = [];
test.afterEach(async ({ context }) => {
  await Promise.all([context, ...outros.splice(0)].map((c) => c.close()));
  servidor.antes = null;
});
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
const diaDaqui = async (dias) => (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + $1::int)::text as dia", [dias]))[0].dia;
const diaEMes = (dia) => `${dia.slice(8)}/${dia.slice(5, 7)}`;
const caixa = (page, nome) => page.getByRole('checkbox', { name: nome });
const linhas = (page) => page.getByRole('checkbox').evaluateAll((els) => els.map((el) => `${el.checked ? 'x' : '_'} ${el.closest('label').textContent.replace(/\s+/g, ' ').trim()}`));
const pronta = (page, nome) => expect(caixa(page, nome)).not.toHaveAttribute('aria-busy');
const gravadas = async () => (await sql('select qtd_coletada::float as qtd from coletas order by pedido_item_id nulls first, qtd_coletada')).map((k) => k.qtd);
// Direto no banco: aqui importa a lista, e não como o pedido foi feito.
async function pedido(pessoa, itens, dia = 0) {
  const doDia = [pessoa.clienteId, await diaDaqui(dia)];
  await sql('insert into notas (cliente_id, endereco_id, data_entrega) select $1, id, $2 from enderecos where cliente_id = $1 on conflict do nothing', doDia);
  const [{ id: nota }] = await sql('select id from notas where cliente_id = $1 and data_entrega = $2', doDia);
  const [{ id }] = await sql('insert into pedidos (id, nota_id, criado_por) values ($1, $2, $3) returning id', [randomUUID(), nota, adminId]);
  for (const { produto, unidade = 'Caixa', quantidade, situacao = 'ok', observacao = null } of itens) {
    const avulso = !['Tomate italiano', 'Rúcula'].includes(produto);
    await sql(
      `insert into pedido_itens (pedido_id, produto_unidade_id, nome_digitado, unidade_digitada_id, nome, unidade, situacao, qtd_pedida, qtd_entregue, observacao)
       values ($1, $2, $3, (select id from unidades where nome = $4 and $3::text is not null), $5, $4, $6, $7, $7, $8)`,
      [id, avulso ? null : await vinculo(produto, unidade), avulso ? produto : null, unidade, produto, situacao, quantidade, observacao]
    );
  }
  return id;
}
async function abrir(page, papel, nome = /^Tomate italiano/) {
  await page.goto(servidor.url + COLETA[1]);
  await estaNaTela(page, papel, COLETA);
  await expect(caixa(page, nome).first()).toBeVisible();
}

test('pronto quando da Etapa 1: quatro pedidos do cliente e um da equipe, pelas telas, viram uma nota, e a coleta mostra a soma', async ({ browser }) => {
  test.setTimeout(90_000);
  const ana = await novaPessoa('Ana');
  const amanha = await diaDaqui(1);
  const { page: dela } = await celular(browser, ana);
  for (const itens of [[[CAIXA, '4'], ['Tomate italiano, Kg', '0,1']], [[CAIXA, '3']], [['Tomate italiano, Kg', '0,2'], ['Rúcula, Molho', '5']], [[CAIXA, '1']]]) {
    await dela.goto(servidor.url + CATALOGO[1]);
    for (const [nome, quantidade] of itens) await campo(dela, nome).fill(quantidade);
    await irRevisar(dela).tap();
    await estaNaTela(dela, 'cliente', REVISAR);
    await dela.getByLabel('Data da entrega').selectOption(amanha);
    await enviar(dela).tap();
    await estaNaTela(dela, 'cliente', PEDIDO);
  }
  const { page } = await celular(browser, rui);
  await page.goto(`${servidor.url}/equipe/hoje/pedir/catalogo/?id=${ana.clienteId}`);
  await campo(page, CAIXA).fill('2');
  await campo(page, 'Rúcula, Molho').fill('7');
  await irRevisar(page).tap();
  await expect(enviar(page)).toBeVisible();
  await page.getByLabel('Data da entrega').selectOption(amanha);
  await enviar(page).tap();
  await estaNaTela(page, 'funcionario', HOJE);
  expect(await sql('select (select count(*)::int from notas) as notas, (select count(*)::int from pedidos) as pedidos')).toEqual([{ notas: 1, pedidos: 5 }]);

  await item(page, 'Coleta').tap();
  await expect(principal(page)).toContainText('Nada para coletar neste dia.');
  await page.getByLabel('Data da entrega').selectOption(amanha);
  await expect(page.getByRole('heading', { name: new RegExp(`^Coleta de .+, ${diaEMes(amanha)}$`) })).toBeVisible();
  const SOMA = ['_ Rúcula 12 Molho', '_ Tomate italiano 10 Caixa (20 kg)', '_ Tomate italiano 0,3 Kg'];
  await expect.poll(() => linhas(page)).toEqual(SOMA);
  await expect(principal(page)).toContainText('Coletados: 0 de 3');
  await conferir(page, 'coleta da Etapa 1');
  const { page: doAdmin } = await celular(browser, contas.admin);
  await doAdmin.goto(servidor.url + COLETA[1]);
  await doAdmin.getByLabel('Data da entrega').fill(amanha);
  await expect.poll(() => linhas(doAdmin)).toEqual(SOMA);
});

test('marcar, falta, sobra, avulso, aguardando e o que ninguém pede mais, com os dois perfis', async ({ browser }) => {
  const bia = await novaPessoa('Bia');
  await sql('update clientes set nome = $2 where id = $1', [bia.clienteId, `Mercado ${LONGO}`]);
  const primeiro = await pedido(bia, [
    { produto: 'Tomate italiano', quantidade: 10 }, { produto: 'Rúcula', unidade: 'Molho', quantidade: 5 }, { produto: `jiló ${LONGO}`, quantidade: 2, observacao: `Bem verde ${LONGO}` },
    { produto: 'maxixe', unidade: 'Kg', quantidade: 1.5, situacao: 'aguardando', observacao: 'Se tiver' },
  ]);
  await sql(`insert into notas (cliente_id, endereco_id, data_entrega, status) select $1, id, $2, 'confirmada' from enderecos where cliente_id = $1`, [bia.clienteId, await diaDaqui(-1)]);
  const [{ page }, { page: doAdmin }] = [await celular(browser, rui), await celular(browser, contas.admin)];
  await abrir(page, 'funcionario');
  await abrir(doAdmin, 'admin');
  for (const [quem, onde] of [[page, 'Hoje'], [doAdmin, 'Notas']]) {
    await expect(principal(quem)).toContainText('1 item aguardando ficou fora da soma. Veja no fim da lista.');
    await expect(principal(quem)).toContainText(`1 nota atrasada ainda não saiu e não entra nesta soma. Veja em ${onde}.`);
  }
  await expect(page.getByRole('region', { name: 'Itens aguardando (1)' })).toHaveText(`Itens aguardando (1)maxixe, 1,5 KgMercado ${LONGO}Observação: Se tiver`);
  await expect(principal(doAdmin)).toContainText('Resolva em Pedidos.');

  // Toque em qualquer ponto do cartão, também duas vezes: o que vem abaixo não sai do lugar.
  const tomate = caixa(page, /^Tomate italiano/);
  const cartao = page.locator('label', { has: tomate });
  const abaixo = () => page.getByRole('heading', { name: /^Itens aguardando/ }).evaluate((h) => h.getBoundingClientRect().top + scrollY);
  const antes = await abaixo();
  await cartao.evaluate((l) => [l.click(), l.click()]);
  await expect(tomate).toBeChecked();
  await pronta(page, /^Tomate italiano/);
  expect(await gravadas()).toEqual([10]);
  expect(await abaixo()).toBe(antes);
  await caixa(page, /^jiló/).tap();
  await pronta(page, /^jiló/);
  await expect(principal(page)).toContainText('Coletados: 2 de 3');
  await page.screenshot({ path: test.info().outputPath('coleta-marcada.png'), fullPage: true });

  // Chega mais um pedido.
  await pedido(bia, [{ produto: 'Tomate italiano', quantidade: 2 }]);
  await voltarParaFrente(page);
  await expect(cartao).toContainText('Já coletado: 10. Falta: 2.');
  await expect(tomate).not.toBeChecked();
  await conferir(page, 'coleta com falta');
  // O admin ainda vê a lista de antes.
  await expect(caixa(doAdmin, /^Tomate italiano/)).not.toBeChecked();
  await caixa(doAdmin, /^Tomate italiano/).evaluate((el) => el.click());
  await expect.poll(async () => (await linhas(doAdmin)).find((l) => l.includes('Tomate'))).toBe('_ Tomate italiano 12 Caixa (20 kg) Já coletado: 10. Falta: 2.');
  // Pelo teclado.
  await tomate.focus();
  await page.keyboard.press('Space');
  await expect(tomate).toBeChecked();
  await pronta(page, /^Tomate italiano/);
  await expect(tomate).toBeFocused();
  expect((await gravadas())[0]).toBe(12);

  // Outra pessoa desmarca, e a tela antiga é recusada.
  await sql('update coletas set qtd_coletada = 0 where pedido_item_id is null');
  await tomate.tap();
  // O valor pedido já é o do banco: aceita.
  await expect(tomate).not.toBeChecked();
  await pronta(page, /^Tomate italiano/);
  await sql('update coletas set qtd_coletada = 7 where pedido_item_id is null');
  await tomate.tap();
  await expect(principal(page).getByRole('alert')).toHaveText('Outra pessoa mudou este item. Veja como ficou.');
  await expect(cartao).toContainText('Já coletado: 7. Falta: 5.');
  await conferir(page, 'coleta que mudou');
  await tomate.tap();
  await pronta(page, /^Tomate italiano/);
  await expect(principal(page).getByRole('alert')).toHaveCount(0);

  await sql("update pedido_itens set qtd_entregue = 6 where nome = 'Tomate italiano' and qtd_pedida = 10");
  await voltarParaFrente(page);
  await expect(cartao).toContainText('Coletado: 12. Sobra: 4.');
  await sql("update pedidos set status = 'cancelado' where id = $1", [primeiro]);
  await voltarParaFrente(page);
  const sobras = page.getByRole('region', { name: 'Não precisa mais (1)' });
  await expect(sobras).toContainText('Coletado: 2. Nenhum pedido precisa mais.');
  await conferir(page, 'coleta com sobra');
  await page.screenshot({ path: test.info().outputPath('coleta-sobra.png'), fullPage: true });
  await caixa(page, /^jiló/).focus();
  await page.keyboard.press('Space');
  await expect(sobras).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^Coleta de / })).toBeFocused();
  // Nada é apagado.
  expect((await gravadas()).sort()).toEqual([0, 12]);
  await voltarParaFrente(doAdmin);
  await expect.poll(() => linhas(doAdmin)).toEqual(['x Tomate italiano 2 Caixa (20 kg) Coletado: 12. Sobra: 10.']);
  await doAdmin.screenshot({ path: test.info().outputPath('coleta-admin.png'), fullPage: true });
});

test('sem internet: a última lista abre, só para ver; com a rede de volta, destrava; sair e trocar de pessoa a apagam', async ({ browser }) => {
  const caio = await novaPessoa('Caio');
  await pedido(caio, [{ produto: 'Tomate italiano', quantidade: 10 }, { produto: 'Rúcula', unidade: 'Molho', quantidade: 5 }]);
  const { page, context } = await celular(browser, rui);
  await abrir(page, 'funcionario');
  await caixa(page, /^Rúcula/).tap();
  await pronta(page, /^Rúcula/);
  await esperarApp(page);
  const guardada = () => page.evaluate(() => localStorage.getItem('coleta'));
  await expect.poll(guardada).toContain('"coletado":5');

  // A rede cai no toque.
  await context.setOffline(true);
  await caixa(page, /^Tomate italiano/).tap();
  await expect(principal(page)).toContainText('Sem resposta do sistema. Este item pode ter sido marcado.');
  await expect(caixa(page, /^Tomate italiano/)).not.toBeChecked();
  await expect(principal(page)).toContainText('Para marcar, é preciso internet.');
  expect(await gravadas()).toEqual([5]);

  await page.goto(servidor.url + COLETA[1]);
  await estaNaTela(page, 'funcionario', COLETA);
  await expect(principal(page)).toContainText(/Sem internet\. Lista vista em \d\d\/\d\d, \d\d:\d\d\. Pode ter mudado\./);
  await expect.poll(() => linhas(page)).toEqual(['x Rúcula 5 Molho Coletado', '_ Tomate italiano 10 Caixa (20 kg)']);
  await expect(faixa(page)).toContainText(TEXTOS.semInternet);
  await caixa(page, /^Tomate italiano/).evaluate((el) => el.click());
  await expect(caixa(page, /^Tomate italiano/)).not.toBeChecked();
  await conferir(page, 'coleta sem internet');
  await page.screenshot({ path: test.info().outputPath('coleta-sem-internet.png'), fullPage: true });

  // A de ontem não aparece.
  const boa = await guardada();
  await page.evaluate(([texto, ontem]) => localStorage.setItem('coleta', JSON.stringify({ ...JSON.parse(texto), valor: { ...JSON.parse(texto).valor, data: ontem } })), [boa, await diaDaqui(-1)]);
  await page.goto(servidor.url + COLETA[1]);
  await expect(principal(page)).toContainText('Sem conexão com o sistema.');
  await expect(page.getByRole('checkbox')).toHaveCount(0);

  await context.setOffline(false);
  await expect(caixa(page, /^Tomate italiano/)).toBeVisible();
  await expect(caixa(page, /^Tomate italiano/)).not.toHaveAttribute('aria-disabled');
  await expect(principal(page)).not.toContainText(/Sem internet|é preciso internet/);
  await caixa(page, /^Tomate italiano/).tap();
  await pronta(page, /^Tomate italiano/);
  expect(await gravadas()).toEqual([5, 10]);

  await sair(page, rui);
  expect(await guardada()).toBeNull();
  // A sessão acaba sozinha, e outra pessoa entra no mesmo aparelho.
  await entrar(page, rui.telefone);
  await estaNaTela(page, 'funcionario', HOJE);
  await abrir(page, 'funcionario');
  await expect.poll(guardada).toContain('Tomate');
  await context.clearCookies();
  await voltarParaFrente(page);
  await expect(titulo(page)).toHaveText('Entrar');
  await entrar(page, caio.telefone);
  await estaNaTela(page, 'cliente', ['Início', '/cliente/inicio/']);
  expect(await guardada()).toBeNull();
});

test('lista comprida: pelo teclado, nenhuma linha fica atrás do menu, também com letra a 200%', async ({ browser }) => {
  const dora = await novaPessoa('Dora');
  for (let i = 10; i < 25; i += 1) await criarProduto(`Verdura ${i}`, 'Caixa', null);
  await pedido(dora, [{ produto: 'Tomate italiano', quantidade: 1 }]);
  await sql(
    `insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue)
     select (select id from pedidos), v.id, p.nome, 'Caixa', 3, 3 from produto_unidades v join produtos p on p.id = v.produto_id where p.nome like 'Verdura %'`
  );
  const { page } = await celular(browser, rui);
  await abrir(page, 'funcionario');
  await expect(page.getByRole('checkbox')).toHaveCount(16);
  for (const letra of ['', '200%']) {
    await page.evaluate((t) => (document.documentElement.style.fontSize = t), letra);
    for (const tecla of ['Tab', 'Shift+Tab']) {
      await page.getByRole('checkbox')[tecla === 'Tab' ? 'first' : 'last']().focus();
      const escondidos = [];
      for (let i = 0; i < 16; i += 1) {
        const foco = await page.evaluate(() => {
          const { top, bottom } = document.activeElement.getBoundingClientRect();
          const base = document.querySelector('nav').parentElement.getBoundingClientRect().top;
          return { tipo: document.activeElement.type, visivel: Math.min(bottom, base) - Math.max(top, 0) };
        });
        if (foco.tipo !== 'checkbox' || foco.visivel < 24) escondidos.push([i, foco]);
        await page.keyboard.press(tecla);
      }
      expect([letra, tecla, escondidos]).toEqual([letra, tecla, []]);
    }
  }
});
