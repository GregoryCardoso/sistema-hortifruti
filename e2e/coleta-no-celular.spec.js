// 1.8, além de `coleta.spec.js`: o que dá errado ao marcar, a data trocada depressa, a lista guardada no aparelho e uma lista grande, em 360 px, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { esperarApp } = require('./helpers');
const { voltarParaFrente, entrar, sair } = require('./contas');
const { LONGO, principal, conferir, abrirLoja } = require('./loja');
const { estaNaTela, item } = require('./telas');

const COLETA = ['Coleta', '/equipe/coleta/'];
const HOJE = ['Hoje', '/equipe/hoje/'];
const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];

let loja;
let contas, servidor, sql, criarProduto, vinculo, novaPessoa;
let rui, adminId;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, criarProduto, vinculo, novaPessoa } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  adminId = (await sql("select id from perfis where papel = 'admin'"))[0].id;
  rui = await contas.convidar('Rui', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
});
// Um teste não pode começar em um dia e acabar no outro. A coleta soma o dia todo: cada teste começa sem notas.
test.beforeEach(async () => {
  await sql('truncate notas, coletas cascade');
  servidor.pedidos.length = 0;
  const [{ falta }] = await sql("select extract(epoch from date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day' - (now() at time zone 'America/Sao_Paulo'))::float as falta");
  if (falta > 180) return;
  test.setTimeout(test.info().timeout + 190_000);
  await new Promise((resolve) => setTimeout(resolve, (falta + 1) * 1000));
});
const outros = [];
test.afterEach(async () => {
  servidor.antes = null;
  await Promise.all(outros.splice(0).map((c) => c.close()));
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
const pronta = (page, nome) => expect(caixa(page, nome)).not.toHaveAttribute('aria-busy');
const linhas = (page) => page.getByRole('checkbox').evaluateAll((els) => els.map((el) => `${el.checked ? 'x' : '_'} ${el.closest('label').textContent.replace(/\s+/g, ' ').trim()}`));
const campoData = (page) => page.getByLabel('Data da entrega');
const tituloDo = (page, dia) => page.getByRole('heading', { name: new RegExp(`^Coleta de .+, ${diaEMes(dia)}$`) });
const guardada = (page) => page.evaluate(() => localStorage.getItem('coleta'));
const marcacoes = () => sql('select data_entrega::text as dia, qtd_coletada::float as qtd from coletas order by data_entrega');
const enviadas = () => servidor.pedidos.filter((p) => p.metodo === 'PUT' && p.url.startsWith('/api/coleta/')).length;
// Direto no banco: aqui importa a lista, e não como o pedido foi feito. `itens` são [vínculo ou nome escrito, quantidade, situação].
async function pedido(pessoa, itens, dia = 0) {
  const doDia = [pessoa.clienteId, await diaDaqui(dia)];
  await sql('insert into notas (cliente_id, endereco_id, data_entrega) select $1, id, $2 from enderecos where cliente_id = $1 on conflict do nothing', doDia);
  const [{ id: nota }] = await sql('select id from notas where cliente_id = $1 and data_entrega = $2', doDia);
  const [{ id }] = await sql('insert into pedidos (id, nota_id, criado_por) values ($1, $2, $3) returning id', [randomUUID(), nota, adminId]);
  for (const [qual, quantidade, situacao = 'ok'] of itens) {
    const doCatalogo = /^[0-9a-f-]{36}$/.test(qual);
    await sql(
      `insert into pedido_itens (pedido_id, produto_unidade_id, nome_digitado, unidade_digitada_id, nome, unidade, situacao, qtd_pedida, qtd_entregue)
       values ($1, $2, $3, (select id from unidades where nome = 'Caixa' and $3::text is not null), coalesce($3, 'x'), 'Caixa', $4, $5, $5)`,
      [id, doCatalogo ? qual : null, doCatalogo ? null : qual, situacao, quantidade]
    );
  }
  return id;
}
async function abrir(page, papel = 'funcionario') {
  await page.goto(servidor.url + COLETA[1]);
  await estaNaTela(page, papel, COLETA);
  await expect(page.getByRole('heading', { name: /^Coleta de / })).toBeVisible();
}
// Segura as requisições que `serve` escolher. `soltar` atende as presas, na ordem.
function segurar(serve) {
  const presas = [];
  servidor.antes = (req, res) => serve(req) && presas.push(() => servidor.responder(req, res)) > 0;
  return {
    quantas: () => presas.length,
    soltar() {
      servidor.antes = null;
      presas.splice(0).forEach((atender) => atender());
    },
  };
}

test('resposta perdida ao marcar e ao desmarcar, com toque duplo: um envio, a lista mostra o que foi gravado, e o toque seguinte vale', async ({ browser }) => {
  await pedido(await novaPessoa('Ana'), [[await vinculo('Tomate italiano', 'Caixa'), 10]]);
  const { page } = await celular(browser, rui);
  // Contados no app: com a resposta perdida, o próprio navegador pode mandar o mesmo envio de novo ao servidor, e tem de dar no mesmo.
  let envios = 0;
  page.on('request', (req) => (envios += req.method() === 'PUT'));
  await abrir(page);
  for (const [i, [verbo, marcada, qtd]] of [['marcado', true, 10], ['desmarcado', false, 0]].entries()) {
    servidor.antes = (req, res) => {
      if (req.method === 'PUT') res.end = () => res.destroy();
      return false;
    };
    await caixa(page, /^Tomate/).evaluate((el) => [el.click(), el.click()]);
    await expect(principal(page).getByRole('alert')).toHaveText(`Sem resposta do sistema. Este item pode ter sido ${verbo}.`);
    await expect(caixa(page, /^Tomate/)).toBeChecked({ checked: marcada });
    expect(await marcacoes()).toEqual([{ dia: await diaDaqui(0), qtd }]);
    expect(envios).toBe(i + 1);
    servidor.antes = null;
  }
  await caixa(page, /^Tomate/).tap();
  await pronta(page, /^Tomate/);
  await expect(principal(page).getByRole('alert')).toHaveCount(0);
  expect((await marcacoes())[0].qtd).toBe(10);
});

test('sessão encerrada com a lista aberta: o toque leva para Entrar, nada é gravado, e a lista guardada não fica para outra pessoa', async ({ browser }) => {
  await pedido(await novaPessoa('Bia'), [[await vinculo('Tomate italiano', 'Caixa'), 10]]);
  const { page, context } = await celular(browser, rui);
  await abrir(page);
  await expect(caixa(page, /^Tomate/)).toBeVisible();
  await sql('delete from sessoes where perfil_id = (select id from perfis where telefone = $1)', [rui.telefone]);
  await caixa(page, /^Tomate/).tap();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  expect(await marcacoes()).toEqual([]);
  // Outra pessoa da equipe entra no mesmo aparelho: sem internet, ela não vê a lista de quem saiu.
  await entrar(page, contas.admin.telefone);
  await expect(item(page, 'Mais')).toBeVisible();
  expect(await guardada(page)).toBeNull();
  await esperarApp(page);
  await context.setOffline(true);
  await page.goto(servidor.url + COLETA[1]);
  await expect(principal(page)).toContainText('Sem conexão com o sistema.');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
});

test('trocar de data depressa, com respostas fora de ordem: fica a última, e o que foi tocado em um dia não aparece no outro', async ({ browser }) => {
  const caio = await novaPessoa('Caio');
  const [tomate, rucula] = [await vinculo('Tomate italiano', 'Caixa'), await vinculo('Rúcula', 'Molho')];
  await pedido(caio, [[tomate, 10], [rucula, 1]]);
  await pedido(caio, [[tomate, 7]], 1);
  const [hoje, amanha, depois] = [await diaDaqui(0), await diaDaqui(1), await diaDaqui(2)];
  const { page } = await celular(browser, rui);
  await abrir(page);
  await expect.poll(() => linhas(page)).toEqual(['_ Rúcula 1 Molho', '_ Tomate italiano 10 Caixa (20 kg)']);

  // A de amanhã demora, e a pessoa volta para hoje.
  const deAmanha = segurar((req) => req.url === `/api/coleta?data=${amanha}`);
  await campoData(page).selectOption(amanha);
  await expect.poll(deAmanha.quantas).toBe(1);
  // Enquanto não chega, nenhuma caixa de hoje pode ser tocada como se fosse de amanhã.
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await campoData(page).selectOption({ index: 0 });
  await expect(tituloDo(page, hoje)).toBeVisible();
  deAmanha.soltar();
  await expect.poll(() => linhas(page)).toEqual(['_ Rúcula 1 Molho', '_ Tomate italiano 10 Caixa (20 kg)']);
  await expect(tituloDo(page, hoje)).toBeVisible();

  // Marca hoje, e troca para amanhã antes da resposta: o mesmo produto de amanhã continua sem marca.
  const marcando = segurar((req) => req.method === 'PUT');
  await caixa(page, /^Tomate/).tap();
  await expect.poll(marcando.quantas).toBe(1);
  await campoData(page).selectOption(amanha);
  await expect.poll(() => linhas(page)).toEqual(['_ Tomate italiano 7 Caixa (20 kg)']);
  await pronta(page, /^Tomate/);
  marcando.soltar();
  await expect.poll(marcacoes).toEqual([{ dia: hoje, qtd: 10 }]);
  await caixa(page, /^Tomate/).tap();
  await pronta(page, /^Tomate/);
  expect(await marcacoes()).toEqual([{ dia: hoje, qtd: 10 }, { dia: amanha, qtd: 7 }]);
  await campoData(page).selectOption({ index: 0 });
  await expect.poll(() => linhas(page)).toEqual(['_ Rúcula 1 Molho', 'x Tomate italiano 10 Caixa (20 kg) Coletado']);

  // O admin passa por vários dias seguidos. A data continua ao ir a outra tela e voltar, e o campo apagado é hoje.
  const { page: admin } = await celular(browser, contas.admin);
  await abrir(admin, 'admin');
  for (const dia of [amanha, depois, amanha, hoje, amanha]) await campoData(admin).fill(dia);
  await expect(tituloDo(admin, amanha)).toBeVisible();
  await expect.poll(() => linhas(admin)).toEqual(['x Tomate italiano 7 Caixa (20 kg) Coletado']);
  await item(admin, 'Pedidos').tap();
  await estaNaTela(admin, 'admin', PEDIDOS);
  await item(admin, 'Coleta').tap();
  await expect(tituloDo(admin, amanha)).toBeVisible();
  await campoData(admin).fill('');
  await expect(tituloDo(admin, hoje)).toBeVisible();
});

test('dois celulares ao mesmo tempo: marcam juntos sem erro; um marca e o outro desmarca, e os dois acabam vendo o mesmo; lista pedida antes do toque não desfaz a marca', async ({ browser }) => {
  await pedido(await novaPessoa('Lia'), [[await vinculo('Tomate italiano', 'Caixa'), 10], ['gilo', 2]]);
  const [{ page: a }, { page: b }] = [await celular(browser, rui), await celular(browser, contas.admin)];
  await abrir(a);
  await abrir(b, 'admin');
  for (const nome of [/^Tomate/, /^gilo/]) {
    await Promise.all([a, b].map((page) => expect(caixa(page, nome)).toBeVisible()));
    await Promise.all([a, b].map((page) => caixa(page, nome).tap()));
    for (const page of [a, b]) {
      await pronta(page, nome);
      await expect(caixa(page, nome)).toBeChecked();
      await expect(principal(page).getByRole('alert')).toHaveCount(0);
    }
  }
  expect((await marcacoes()).map((k) => k.qtd).sort((x, y) => x - y)).toEqual([2, 10]);

  // Chega mais um pedido, e só um dos dois vê: ele marca 12 enquanto o outro, com a tela de antes, desmarca.
  await pedido(await novaPessoa('Mel'), [[await vinculo('Tomate italiano', 'Caixa'), 2]]);
  await voltarParaFrente(a);
  await expect(principal(a)).toContainText('Já coletado: 10. Falta: 2.');
  await Promise.all([a, b].map((page) => caixa(page, /^Tomate/).tap()));
  for (const page of [a, b]) await pronta(page, /^Tomate/);
  const qtd = Math.max(...(await sql('select qtd_coletada::float as qtd from coletas where pedido_item_id is null')).map((k) => k.qtd));
  expect([0, 12]).toContain(qtd);
  expect((await principal(a).getByRole('alert').count()) + (await principal(b).getByRole('alert').count())).toBe(1);
  for (const page of [a, b]) await voltarParaFrente(page);
  for (const page of [a, b]) await expect.poll(async () => (await linhas(page))[1]).toBe(qtd ? 'x Tomate italiano 12 Caixa (20 kg) Coletado' : '_ Tomate italiano 12 Caixa (20 kg)');

  // A lista pedida antes do toque chega depois dele.
  const antiga = segurar((req) => req.method === 'GET' && req.url.startsWith('/api/coleta') && antiga.quantas() === 0);
  await voltarParaFrente(a);
  await expect.poll(antiga.quantas).toBe(1);
  await caixa(a, /^gilo/).tap();
  await expect.poll(async () => (await marcacoes()).map((k) => k.qtd)).not.toContain(2);
  antiga.soltar();
  await pronta(a, /^gilo/);
  await expect(caixa(a, /^gilo/)).not.toBeChecked();
  await a.waitForLoadState('networkidle');
  await expect(caixa(a, /^gilo/)).not.toBeChecked();
});

test('sair da tela antes da resposta: se falhou, o aviso diz qual produto; se deu certo, não há aviso', async ({ browser }) => {
  await pedido(await novaPessoa('Duda'), [[await vinculo('Tomate italiano', 'Caixa'), 10]]);
  const { page } = await celular(browser, rui);
  const aviso = page.getByRole('alert').filter({ hasText: 'Tomate' });
  await abrir(page);
  const certa = segurar((req) => req.method === 'PUT');
  await caixa(page, /^Tomate/).tap();
  await expect.poll(certa.quantas).toBe(1);
  await item(page, 'Hoje').tap();
  await estaNaTela(page, 'funcionario', HOJE);
  certa.soltar();
  await expect.poll(async () => (await marcacoes())[0]?.qtd).toBe(10);
  await item(page, 'Coleta').tap();
  await expect(caixa(page, /^Tomate/)).toBeChecked();
  await expect(aviso).toHaveCount(0);

  // Outra pessoa muda antes de o toque chegar.
  const errada = segurar((req) => req.method === 'PUT');
  await caixa(page, /^Tomate/).tap();
  await expect.poll(errada.quantas).toBe(1);
  await item(page, 'Hoje').tap();
  await estaNaTela(page, 'funcionario', HOJE);
  await sql('update coletas set qtd_coletada = 6');
  errada.soltar();
  await expect(aviso).toContainText('Tomate italiano, Caixa: Outra pessoa mudou este item. Veja como ficou.');
  expect((await marcacoes())[0].qtd).toBe(6);
  // Cabe na tela, também a 200%, e "Entendi" pode ser tocado.
  for (const letra of ['', '200%']) {
    await page.evaluate((t) => (document.documentElement.style.fontSize = t), letra);
    const medidas = await aviso.evaluate((el) => ({ sobra: el.scrollWidth - el.clientWidth, pagina: document.documentElement.scrollWidth, topo: el.getBoundingClientRect().top }));
    expect([letra, medidas]).toEqual([letra, { sobra: 0, pagina: 360, topo: expect.any(Number) }]);
    expect(medidas.topo).toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`aviso${letra.replace('%', '')}.png`) });
  }
  await aviso.getByRole('button', { name: 'Entendi' }).tap();
  await expect(aviso).toHaveCount(0);
});

test('sem internet: abre a última lista vista, também a de amanhã; nada é enviado; outra data não aparece; resposta atrasada depois de sair não fica no aparelho', async ({ browser }) => {
  const eva = await novaPessoa('Eva');
  await pedido(eva, [[await vinculo('Tomate italiano', 'Caixa'), 10]]);
  await pedido(eva, [[await vinculo('Rúcula', 'Molho'), 4], ['pitaya', 3, 'aguardando']], 1);
  const [hoje, amanha] = [await diaDaqui(0), await diaDaqui(1)];
  const { page, context } = await celular(browser, contas.admin);
  await abrir(page, 'admin');
  await campoData(page).fill(amanha);
  await expect(caixa(page, /^Rúcula/)).toBeVisible();
  await expect.poll(() => guardada(page)).toContain('Rúcula');
  await esperarApp(page);
  await context.setOffline(true);
  await page.goto(servidor.url + COLETA[1]);
  await expect(tituloDo(page, amanha)).toBeVisible();
  await expect(principal(page)).toContainText(/Sem internet\. Lista vista em \d\d\/\d\d, \d\d:\d\d\. Pode ter mudado\./);
  await expect(page.getByRole('region', { name: 'Itens aguardando (1)' })).toContainText('pitaya');
  await caixa(page, /^Rúcula/).evaluate((el) => el.click());
  await page.locator('label', { has: caixa(page, /^Rúcula/) }).tap({ force: true });
  await caixa(page, /^Rúcula/).focus();
  await page.keyboard.press('Space');
  await expect(caixa(page, /^Rúcula/)).not.toBeChecked();
  await conferir(page, 'guardada de amanhã');
  await campoData(page).fill(hoje);
  await expect(principal(page)).toContainText('Sem conexão com o sistema.');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  expect(enviadas()).toBe(0);
  expect(await marcacoes()).toEqual([]);
  await context.setOffline(false);
  await expect(caixa(page, /^Tomate/)).toBeVisible();
  await expect(caixa(page, /^Tomate/)).not.toHaveAttribute('aria-disabled');

  // A lista demora, a pessoa sai, e a resposta chega depois.
  const lista = segurar((req) => req.method === 'GET' && req.url.startsWith('/api/coleta'));
  await voltarParaFrente(page);
  await expect.poll(lista.quantas).toBeGreaterThan(0);
  await sair(page, contas.admin);
  expect(await guardada(page)).toBeNull();
  lista.soltar();
  await page.waitForLoadState('networkidle');
  expect(await guardada(page)).toBeNull();
});

test('dia sem produto, só com aguardando e nota atrasada: avisa os dois, diz que não há o que coletar, e nada pode ser marcado', async ({ browser }) => {
  const gil = await novaPessoa('Gil');
  await pedido(gil, [['pitaya', 3, 'aguardando'], [`caqui ${LONGO} ${LONGO}`, 1, 'aguardando']]);
  // Em rota já saiu, e aberta o funcionário não vê.
  for (const [dias, status] of [[-1, 'confirmada'], [-2, 'aberta'], [-3, 'em_rota'], [-4, 'confirmada']]) {
    await sql('insert into notas (cliente_id, endereco_id, data_entrega, status) select $1, id, $2, $3 from enderecos where cliente_id = $1', [gil.clienteId, await diaDaqui(dias), status]);
  }
  for (const [pessoa, papel, quantas, onde] of [[rui, 'funcionario', 2, 'Hoje'], [contas.admin, 'admin', 3, 'Notas']]) {
    const { page } = await celular(browser, pessoa);
    await abrir(page, papel);
    await expect(principal(page)).toContainText('2 itens aguardando ficaram fora da soma. Veja no fim da lista.');
    await expect(principal(page)).toContainText(`${quantas} notas atrasadas ainda não saíram e não entram nesta soma. Veja em ${onde}.`);
    await expect(principal(page)).toContainText('Nada para coletar neste dia.');
    await expect(principal(page)).not.toContainText('Coletados');
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await conferir(page, `só aguardando, ${papel}`);
    // Em outro dia, as atrasadas não aparecem.
    if (papel === 'admin') await campoData(page).fill(await diaDaqui(1));
    else await campoData(page).selectOption(await diaDaqui(1));
    await expect(tituloDo(page, await diaDaqui(1))).toBeVisible();
    await expect(principal(page)).not.toContainText(/atrasada|aguardando/);
    if (papel === 'funcionario') await page.screenshot({ path: test.info().outputPath('vazia.png'), fullPage: true });
  }
});

test('lista de 120 linhas, com nomes longos: vêm todas, cabe em 360 px e a 200%, e marcar a última não tira a página do lugar', async ({ browser }) => {
  test.setTimeout(60_000);
  const hugo = await novaPessoa('Hugo');
  await sql('update clientes set nome = $2 where id = $1', [hugo.clienteId, `Supermercado ${LONGO} e Distribuidora Irmãos Oliveira`]);
  const ids = [];
  for (let i = 0; i < 100; i += 1) ids.push(await criarProduto(`Legume ${String(i).padStart(3, '0')} ${i % 5 ? '' : `${LONGO} da serra`}`.trim(), 'Caixa', null, i % 3 ? null : 'com 12 bandejas de 500 g'));
  await pedido(hugo, ids.map((id) => [id, 99999]));
  await pedido(hugo, Array.from({ length: 20 }, (_, i) => [`verdura avulsa ${i} ${LONGO}`, 1]));
  const { page } = await celular(browser, rui);
  const antes = Date.now();
  await abrir(page);
  await expect(page.getByRole('checkbox')).toHaveCount(120);
  expect(Date.now() - antes).toBeLessThan(8000);
  await expect(principal(page)).toContainText('Coletados: 0 de 120');
  await conferir(page, '120 linhas');

  const ultima = page.getByRole('checkbox').last();
  await ultima.scrollIntoViewIfNeeded();
  const onde = () => ultima.evaluate((el) => [Math.round(scrollY), Math.round(el.getBoundingClientRect().top)]);
  const inicio = await onde();
  await ultima.tap();
  await expect(ultima).toBeChecked();
  await expect(ultima).not.toHaveAttribute('aria-busy');
  expect(await onde()).toEqual(inicio);
  // Várias seguidas, sem esperar cada uma.
  for (const i of [60, 61, 62, 63, 64]) await page.getByRole('checkbox').nth(i).tap();
  await expect(principal(page)).toContainText('Coletados: 6 de 120');
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  expect(await marcacoes()).toHaveLength(6);
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await page.screenshot({ path: test.info().outputPath('longa-200.png') });
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath('longa.png') });
});

test('cliente não abre a Coleta, e nada dela é consultado; sem login, vai para Entrar', async ({ browser }) => {
  const { page, context } = await celular(browser, await novaPessoa('Iara'));
  await page.goto(servidor.url + COLETA[1]);
  await estaNaTela(page, 'cliente', ['Início', '/cliente/inicio/']);
  expect(servidor.pedidos.filter((p) => p.url.startsWith('/api/coleta'))).toEqual([]);
  expect(await guardada(page)).toBeNull();
  await context.clearCookies();
  await page.goto(servidor.url + COLETA[1]);
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
});
