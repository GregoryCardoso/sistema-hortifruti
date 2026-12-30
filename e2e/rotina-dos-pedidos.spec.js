// Etapa 1.9a, além de `pedidos-pendentes.spec.js`: a rotina entre vários clientes e a equipe, os avisos contra as telas que abrem, a navegação de cada papel e o que muda com a tela aberta. Em 360 px, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, esperarApp } = require('./helpers');
const { SENHA, abrirConta, botaoSair, entrar, estaFora, voltarParaFrente } = require('./contas');
const { LONGO, principal, mais, campo, irRevisar, enviar, revisar, conferir, abrirLoja } = require('./loja');
const { estaNaTela, item, titulo, anotarQuadros, PEDIR_PARA } = require('./telas');

const HOJE = ['Hoje', '/equipe/hoje/'];
const INICIO = ['Início', '/cliente/inicio/'];
const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const AGUARDANDO = ['Itens aguardando', '/equipe/pedidos/aguardando/'];
const RESOLVER = ['Resolver item', '/equipe/hoje/item/'];
const NOTAS = ['Notas', '/equipe/notas/'];
const NOTA = ['Nota', '/equipe/notas/ver/'];
const PRECOS = ['Preços do dia', '/equipe/mais/precos/'];
const PEDIDO = ['Pedido', '/cliente/pedidos/ver/'];
const [CRIAR, CATALOGO, , REVISAR] = PEDIR_PARA;
const CAIXA = 'Tomate italiano, Caixa';

let loja;
let contas, servidor, sql, vinculo, novaPessoa, abrir;
let unidadeId, segundoAdmin, rui;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, vinculo, novaPessoa, abrir } = loja);
  // O cliente pede para hoje até as 23:59. O relógio é o de verdade.
  await sql("update configuracoes set limite_dias_antes = 0, limite_hora = '23:59'");
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  segundoAdmin = await contas.convidar('Segundo admin', 'admin');
  rui = await contas.convidar('Rui', 'funcionario');
  for (const pessoa of [segundoAdmin, rui]) await contas.criarPelaApi(servidor.url, pessoa);
  unidadeId = (await sql("select id from unidades where nome = 'Caixa'"))[0].id;
});
// Um teste não pode começar em um dia e acabar no outro, nem depois do horário limite.
test.beforeEach(async () => {
  const [{ falta }] = await sql("select extract(epoch from date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day' - (now() at time zone 'America/Sao_Paulo'))::float as falta");
  if (falta > 180) return;
  test.setTimeout(test.info().timeout + 190_000);
  await new Promise((resolve) => setTimeout(resolve, (falta + 1) * 1000));
});
const outros = [];
test.afterEach(async ({ context }) => {
  await Promise.all([context, ...outros.splice(0)].map((c) => c.close()));
  servidor.antes = null;
  // Nada fica pendente para o próximo teste.
  await sql("update pedidos set status = 'cancelado'");
});
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  if (pessoa) await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
const mandar = (context, metodo, caminho, data) => context.request[metodo](`${servidor.url}/api${caminho}`, { headers: { Origin: servidor.url }, data });
const ler = async (context, caminho) => (await (await context.request.get(`${servidor.url}/api${caminho}`)).json()).data;
const diaDaqui = async (dias) => (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + $1::int)::text as dia", [dias]))[0].dia;
const diaEMes = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const escrito = (nome) => ({ nome, unidadeId, quantidade: 2 });
const tomate = async (quantidade = 4) => ({ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade, precoCentavos: 7500 });
const rucula = async (quantidade = 5) => ({ produtoUnidadeId: await vinculo('Rúcula', 'Molho'), quantidade });
// Pela equipe. Dia passado não pode ser pedido: a nota é levada para lá.
async function pedir(context, { clienteId }, dia, dados) {
  const [{ id: enderecoId }] = await sql('select id from enderecos where cliente_id = $1 and ativo limit 1', [clienteId]);
  const id = randomUUID();
  const res = await mandar(context, 'post', `/pedir-para/${clienteId}/pedidos`, { id, dataEntrega: await diaDaqui(Math.max(dia, 0)), enderecoId, itens: [], ...dados });
  expect([res.status(), (await res.json()).error]).toEqual([201, undefined]);
  const [{ nota_id: notaId }] = await sql('select nota_id from pedidos where id = $1', [id]);
  if (dia < 0) await sql('update notas set data_entrega = $1 where id = $2', [await diaDaqui(dia), notaId]);
  return { id, notaId };
}
async function confirmarPelaApi(context, notaId) {
  const { marca } = (await ler(context, `/notas/${notaId}`)).nota;
  expect((await mandar(context, 'post', `/notas/${notaId}/confirmar`, { marca })).status()).toBe(200);
}
const link = (page, name) => page.getByRole('link', { name, exact: true });
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const cartaoDe = (page, texto) => principal(page).getByRole('link').filter({ hasText: texto });
const de = (page, pessoa) => page.getByRole('region', { name: `Loja de ${pessoa.nome}`, exact: true });
const busca = (page) => page.getByLabel('Buscar cliente');
const campoData = (page) => page.getByLabel('Data da entrega');
const clientesNaTela = (page) => principal(page).getByRole('heading', { level: 2 });
async function abrirPedidos(page) {
  await page.goto(servidor.url + PEDIDOS[1]);
  await estaNaTela(page, 'admin', PEDIDOS);
}
const foto = (page, nome, fullPage = true) => page.screenshot({ path: test.info().outputPath(`${nome}.png`), fullPage });

test('a rotina: três clientes para dias diferentes, um sem o app; o admin confere, resolve, põe preço, abre a nota e confirma; ela sai de Pedidos, fica em Notas, e reaberta volta', async ({ page, context, browser }) => {
  test.setTimeout(120_000);
  // Ana usa o app: pede para depois de amanhã, com um item escrito à mão.
  const ana = await novaPessoa('Ana');
  await abrir(page, context, ana);
  await campo(page, CAIXA).fill('4');
  await mais(page, 'Rúcula, Molho').tap();
  await link(page, 'Não encontrei o produto').tap();
  await page.getByLabel('Nome do produto').fill('gilo');
  await page.getByLabel('Unidade').selectOption('Caixa');
  await campo(page, 'gilo').fill('2');
  await botao(page, 'Colocar no pedido').tap();
  await revisar(page);
  await campoData(page).selectOption(await diaDaqui(2));
  await page.getByLabel('Observação (opcional)').fill('Entregar nos fundos');
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  // Beto também.
  const beto = await novaPessoa('Beto');
  const doBeto = await celular(browser, beto);
  const { enderecos } = await ler(doBeto.context, '/opcoes-de-entrega');
  expect((await mandar(doBeto.context, 'post', '/pedidos', { id: randomUUID(), dataEntrega: await diaDaqui(5), enderecoId: enderecos[0].id, itens: [await tomate(7)] })).status()).toBe(201);
  // Dona Célia liga: não tem acesso ao app. O funcionário anota.
  const [{ id: clienteId }] = await sql("insert into clientes (nome, telefone) values ('Loja de Dona Célia', '10955500001') returning id");
  await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Travessa da Feira, 3')", [clienteId]);
  const celia = { nome: 'Dona Célia', clienteId };
  const { page: dele } = await celular(browser, rui);
  await dele.goto(servidor.url);
  await estaNaTela(dele, 'funcionario', HOJE);
  await link(dele, 'Criar pedido para o cliente').tap();
  await estaNaTela(dele, 'funcionario', CRIAR);
  await expect(item(dele, 'Hoje')).toHaveAttribute('aria-current', 'true');
  await link(dele, 'Voltar').tap();
  await estaNaTela(dele, 'funcionario', HOJE);
  await link(dele, 'Criar pedido para o cliente').tap();
  await cartaoDe(dele, 'Loja de Dona Célia').tap();
  await estaNaTela(dele, 'funcionario', CATALOGO);
  await campo(dele, CAIXA).fill('3');
  await irRevisar(dele).tap();
  await estaNaTela(dele, 'funcionario', REVISAR);
  await campoData(dele).selectOption(await diaDaqui(1));
  await enviar(dele).tap();
  await estaNaTela(dele, 'funcionario', HOJE);
  await expect(dele.getByText(/^Pedido criado na nota \d+\./)).toBeVisible();
  await foto(dele, 'r0-hoje-do-funcionario');

  const { page: admin } = await celular(browser, contas.admin);
  await admin.goto(servidor.url);
  await estaNaTela(admin, 'admin', PEDIDOS);
  await expect(clientesNaTela(admin)).toHaveText(['Loja de Ana', 'Loja de Beto', 'Loja de Dona Célia']);
  await expect(de(admin, ana)).toContainText(diaEMes(await diaDaqui(2)));
  await expect(de(admin, ana)).toContainText('Obs.: Entregar nos fundos');
  await expect(de(admin, ana)).not.toContainText('feito pela equipe');
  await expect(de(admin, ana).getByRole('listitem').filter({ has: admin.getByRole('heading', { level: 3 }) }).getByRole('listitem')).toHaveText([/^2 Caixa gilo\s*AguardandoResolver$/, /^1 Molho Rúcula$/, /^4 Caixa \(20 kg\) Tomate italiano$/]);
  await expect(de(admin, beto)).toContainText('7 Caixa (20 kg) Tomate italiano');
  await expect(de(admin, celia)).toContainText('feito pela equipe');
  await expect(de(admin, celia)).toContainText('Travessa da Feira, 3');
  await expect(de(admin, celia).getByRole('heading', { level: 3 })).toHaveText(/^Amanhã, /);
  await expect(principal(admin)).not.toContainText('R$');
  await foto(admin, 'r1-pedidos');
  await foto(admin, 'r1-primeira-tela', false);

  await link(admin, 'Resolver item: gilo, Caixa').tap();
  await estaNaTela(admin, 'admin', RESOLVER);
  await admin.getByRole('radio', { name: 'Aceitar só desta vez' }).check();
  await botao(admin, 'Salvar').tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  await link(admin, 'Voltar').tap();
  await estaNaTela(admin, 'admin', PEDIDOS);
  await expect(admin.getByRole('link', { name: /aguardando$/ })).toHaveCount(0);
  await link(admin, '2 itens sem preço').tap();
  await estaNaTela(admin, 'admin', PRECOS);
  await admin.getByLabel('Preço em R$ de Rúcula, Molho', { exact: true }).fill('3');
  await botao(admin, 'Salvar preços').tap();
  await admin.getByRole('dialog').getByRole('button', { name: 'Salvar', exact: true }).tap();
  await expect(admin.getByText('1 preço salvo. 1 item recebeu preço.')).toBeVisible();
  await cartaoDe(admin, 'gilo').tap();
  await admin.getByLabel(/^Preço de 1 /).fill('10');
  await botao(admin, 'Salvar').tap();
  await estaNaTela(admin, 'admin', PRECOS);
  await item(admin, 'Pedidos').tap();
  await expect(de(admin, ana)).toBeVisible();
  await expect(admin.getByRole('link', { name: /sem preço$/ })).toHaveCount(0);

  await de(admin, ana).getByRole('link', { name: /^Ver nota/ }).tap();
  await estaNaTela(admin, 'admin', NOTA);
  await expect(principal(admin)).toContainText(/Total R\$\s323,00/);
  await botao(admin, 'Confirmar nota').tap();
  await botao(admin, 'Sim, confirmar').tap();
  await estaNaTela(admin, 'admin', NOTAS);
  await expect(cartaoDe(admin, 'Loja de Ana')).toHaveText(/Total R\$\s323,00Confirmada$/);
  await expect(cartaoDe(admin, 'Loja de Beto')).toHaveText(/Aberta$/);
  await foto(admin, 'r2-notas');
  await item(admin, 'Pedidos').tap();
  await expect(clientesNaTela(admin)).toHaveText(['Loja de Beto', 'Loja de Dona Célia']);
  await item(admin, 'Notas').tap();
  await cartaoDe(admin, 'Loja de Ana').tap();
  await botao(admin, 'Reabrir nota').tap();
  await botao(admin, 'Sim, reabrir').tap();
  await expect(admin.getByText('Nota reaberta.')).toBeVisible();
  await item(admin, 'Pedidos').tap();
  await expect(clientesNaTela(admin)).toHaveText(['Loja de Ana', 'Loja de Beto', 'Loja de Dona Célia']);
  await expect(de(admin, ana)).toContainText('Só desta vez');
});

test('cada aviso tem o número da tela que abre, com e sem filtro, e o filtro continua na volta', async ({ browser }) => {
  test.setTimeout(60_000);
  const [ana, beto, caio] = [await novaPessoa('Ana Lima'), await novaPessoa('Beto Lima'), await novaPessoa('Caio')];
  const { page, context } = await celular(browser, contas.admin);
  await sql("delete from precos where produto_unidade_id = $1", [await vinculo('Rúcula', 'Molho')]);
  await pedir(context, ana, 1, { itens: [await rucula()], itensDigitados: ['gilo', 'caqui'].map(escrito) });
  await pedir(context, ana, 8, { itens: [await rucula(1)] });
  await pedir(context, beto, -1, { itens: [await rucula(2)], itensDigitados: [escrito('uva')] });
  await pedir(context, caio, -3, { itens: [await tomate()], itensDigitados: [escrito('figo')] });
  // Um aceito só desta vez, que também espera preço.
  const [{ id: figo }] = await sql("select i.id from pedido_itens i join pedidos p on p.id = i.pedido_id where i.nome = 'figo' and p.status = 'enviado'");
  expect((await mandar(context, 'post', `/itens-aguardando/${figo}/aceitar`, { versao: 1 })).status()).toBe(200);
  const nomes = ['3 itens aguardando', '4 itens sem preço', '2 entregas atrasadas'];
  for (const [nome, dia] of [['', ''], ['lima', ''], ['', await diaDaqui(8)], ['LIMÁ', await diaDaqui(1)], ['ninguém', ''], ['', await diaDaqui(13)]]) {
    await abrirPedidos(page);
    await busca(page).fill(nome);
    await campoData(page).fill(dia);
    const conferirVolta = async () => {
      await estaNaTela(page, 'admin', PEDIDOS);
      await expect(busca(page)).toHaveValue(nome);
      await expect(campoData(page)).toHaveValue(dia);
      await expect(principal(page).getByRole('list').first().getByRole('listitem')).toHaveText(nomes);
    };
    await conferirVolta();
    await link(page, nomes[0]).tap();
    await estaNaTela(page, 'admin', AGUARDANDO);
    await expect(principal(page).getByRole('listitem')).toHaveCount(3);
    await link(page, 'Voltar').tap();
    await conferirVolta();
    await link(page, nomes[1]).tap();
    await estaNaTela(page, 'admin', PRECOS);
    await expect(principal(page)).toContainText('3 itens sem preço');
    await expect(page.getByRole('heading', { name: 'Só desta vez (1)' })).toBeVisible();
    await page.goBack();
    await conferirVolta();
    await botao(page, nomes[2]).tap();
    await expect(clientesNaTela(page)).toHaveText(['Entregas atrasadas (2)', 'Loja de Beto Lima', 'Loja de Caio']);
    await expect(principal(page).getByRole('heading', { level: 3 })).toHaveCount(2);
    // Sair da tela com só as atrasadas, e voltar, mantém o que foi escolhido.
    await item(page, 'Mais').tap();
    await estaNaTela(page, 'admin', ['Mais', '/equipe/mais/']);
    await item(page, 'Pedidos').tap();
    await expect(page.getByRole('heading', { name: 'Entregas atrasadas (2)' })).toBeVisible();
    await botao(page, 'Ver todos').tap();
    await expect(clientesNaTela(page)).toHaveCount(3);
    await expect(principal(page).getByRole('heading', { level: 3 })).toHaveCount(4);
  }
});

test('navegação: "voltar" de outro papel, voltar e avançar do navegador, e troca de pessoa no mesmo aparelho', async ({ page, context, browser }) => {
  test.setTimeout(120_000);
  const eva = await novaPessoa('Eva');
  const outro = await celular(browser, contas.admin);
  await pedir(outro.context, eva, 1, { itens: [await tomate()], itensDigitados: [escrito('gilo')] });
  // Quem entra por um link que é de outro papel cai na própria tela inicial, uma vez só.
  for (const [pessoa, inicio, alheias] of [[rui, HOJE, [PEDIDOS[1], AGUARDANDO[1], NOTAS[1]]], [eva, INICIO, [PEDIDOS[1], HOJE[1], CRIAR[1]]], [contas.admin, PEDIDOS, [HOJE[1], '/equipe/receber/', '/cliente/pedidos/', '/equipe/hoje/nota/']]]) {
    for (const [i, caminho] of alheias.entries()) {
      const { page: tela, context: aparelho } = await celular(browser);
      const antes = servidor.pedidos.length;
      const visitas = [];
      tela.on('framenavigated', (f) => {
        const { pathname } = new URL(f.url());
        if (f === tela.mainFrame() && visitas.at(-1) !== pathname) visitas.push(pathname);
      });
      if (i > 0) await contas.entrarPelaApi(aparelho, servidor.url, pessoa);
      await tela.goto(`${servidor.url}/entrar/?voltar=${encodeURIComponent(caminho)}`);
      if (i === 0) await entrar(tela, pessoa.telefone, SENHA);
      await estaNaTela(tela, pessoa.papel, inicio);
      await tela.waitForTimeout(300);
      expect([caminho, visitas.filter((v) => v === inicio[1]).length]).toEqual([caminho, 1]);
      // Nada do que é de outro papel chega a ser consultado.
      if (pessoa !== contas.admin) expect(servidor.pedidos.slice(antes).filter((p) => /painel\/pedidos|itens-aguardando|\/api\/notas/.test(p.url))).toEqual([]);
      await aparelho.close();
    }
  }

  const vistos = await anotarQuadros(context);
  await contas.entrarPelaApi(context, servidor.url, contas.admin);
  await page.goto(servidor.url + NOTAS[1]);
  await estaNaTela(page, 'admin', NOTAS);
  await page.goto(servidor.url + HOJE[1]);
  await estaNaTela(page, 'admin', PEDIDOS);
  // O endereço antigo não fica no histórico.
  await page.goBack();
  await estaNaTela(page, 'admin', NOTAS);
  await page.goForward();
  await estaNaTela(page, 'admin', PEDIDOS);
  await busca(page).fill('eva');
  await link(page, '1 item aguardando').tap();
  await estaNaTela(page, 'admin', AGUARDANDO);
  await cartaoDe(page, 'gilo').tap();
  await estaNaTela(page, 'admin', RESOLVER);
  for (const [passo, tela] of [['goBack', AGUARDANDO], ['goBack', PEDIDOS], ['goForward', AGUARDANDO], ['goForward', RESOLVER], ['goBack', AGUARDANDO], ['goBack', PEDIDOS]]) {
    await page[passo]();
    await estaNaTela(page, 'admin', tela);
  }
  await expect(busca(page)).toHaveValue('eva');
  await de(page, eva).getByRole('link', { name: /^Ver nota/ }).tap();
  await estaNaTela(page, 'admin', NOTA);
  await page.goBack();
  await page.goForward();
  await estaNaTela(page, 'admin', NOTA);
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(de(page, eva)).toBeVisible();

  await abrirConta(page, contas.admin);
  await botaoSair(page).tap();
  await estaFora(page);
  // O último quadro do admin ainda pode estar a caminho.
  await page.waitForTimeout(300);
  vistos.length = 0;
  await entrar(page, rui.telefone, SENHA);
  await estaNaTela(page, 'funcionario', HOJE);
  for (let i = 0; i < 4; i += 1) {
    await page.goBack({ timeout: 5000 }).catch(() => {});
    if (page.url().startsWith(servidor.url)) await page.waitForTimeout(150);
  }
  await page.goto(servidor.url + AGUARDANDO[1]);
  await estaNaTela(page, 'funcionario', HOJE);
  // Amanhã está na janela dele, em Hoje; o que é só do admin não aparece em nenhum quadro.
  expect(vistos.join('\n')).not.toMatch(/gilo|Buscar cliente|Itens aguardando|Ver nota|item aguardando/);
  await abrirConta(page, rui);
  await botaoSair(page).tap();
  await estaFora(page);
  await entrar(page, contas.admin.telefone, SENHA);
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(busca(page)).toHaveValue('');
  await expect(de(page, eva)).toBeVisible();
});

test('muda com a tela aberta: pedido novo, cancelado e confirmado por outra pessoa, item já resolvido, e a busca continua', async ({ browser }) => {
  test.setTimeout(60_000);
  const [flavia, gil] = [await novaPessoa('Flávia'), await novaPessoa('Gil')];
  const outro = await celular(browser, segundoAdmin);
  const doGil = await celular(browser, gil);
  const { page } = await celular(browser, contas.admin);
  const daFlavia = await pedir(outro.context, flavia, 2, { itens: [await tomate()] });
  await abrirPedidos(page);
  await expect(clientesNaTela(page)).toHaveText(['Loja de Flávia']);
  await expect(principal(page).getByRole('link', { name: /aguardando|sem preço/ })).toHaveCount(0);

  // O cliente pede: aparece ao voltar para o app, com o aviso.
  const { enderecos } = await ler(doGil.context, '/opcoes-de-entrega');
  const id = randomUUID();
  expect((await mandar(doGil.context, 'post', '/pedidos', { id, dataEntrega: await diaDaqui(3), enderecoId: enderecos[0].id, itens: [await tomate(1)], itensDigitados: [escrito('gilo')] })).status()).toBe(201);
  await voltarParaFrente(page);
  await expect(clientesNaTela(page)).toHaveText(['Loja de Flávia', 'Loja de Gil']);
  await expect(link(page, '1 item aguardando')).toBeVisible();

  // Outro admin resolve com a tela ainda mostrando "Resolver".
  const [{ id: gilo }] = await sql("select id from pedido_itens where pedido_id = $1 and nome = 'gilo'", [id]);
  expect((await mandar(outro.context, 'post', `/itens-aguardando/${gilo}/aceitar`, { versao: 1 })).status()).toBe(200);
  await link(page, 'Resolver item: gilo, Caixa').tap();
  await estaNaTela(page, 'admin', RESOLVER);
  await expect(principal(page)).toContainText('Este item já foi resolvido ou saiu do pedido.');
  await item(page, 'Pedidos').tap();
  await expect(de(page, gil)).toContainText('Só desta vez');
  await expect(link(page, '1 item sem preço')).toBeVisible();

  // Confirmada por outro: "Ver nota" mostra como ficou, e "Voltar" encontra a lista sem ela.
  await confirmarPelaApi(outro.context, daFlavia.notaId);
  await de(page, flavia).getByRole('link', { name: /^Ver nota/ }).tap();
  await estaNaTela(page, 'admin', NOTA);
  await expect(principal(page)).toContainText('Confirmada');
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(clientesNaTela(page)).toHaveText(['Loja de Gil']);

  // O cliente cancela com a busca preenchida: some, e a busca continua.
  await busca(page).fill('gil');
  expect((await mandar(doGil.context, 'post', `/pedidos/${id}/cancelar`, {})).status()).toBe(200);
  await voltarParaFrente(page);
  await expect(principal(page)).toContainText('Nenhum pedido pendente. As notas emitidas ficam em Notas.');
  await expect(busca(page)).toHaveValue('gil');
  // A equipe pede na confirmada: ela volta (RN05).
  await pedir(outro.context, flavia, 2, { itens: [await tomate(9)] });
  await busca(page).fill('');
  await voltarParaFrente(page);
  await expect(de(page, flavia).getByRole('heading', { level: 4 })).toHaveCount(2);
  // A última atrasada é confirmada com a tela só delas.
  await sql('update notas set data_entrega = $1 where id = $2', [await diaDaqui(-1), daFlavia.notaId]);
  await voltarParaFrente(page);
  await botao(page, '1 entrega atrasada').tap();
  await expect(page.getByRole('heading', { name: 'Entregas atrasadas (1)' })).toBeVisible();
  await confirmarPelaApi(outro.context, daFlavia.notaId);
  await voltarParaFrente(page);
  await expect(principal(page)).toContainText('Nenhuma entrega atrasada.');
  await expect(page.getByRole('heading', { name: 'Entregas atrasadas (0)' })).toBeVisible();
  await botao(page, 'Ver todos').tap();
  await expect(principal(page)).toContainText('Nenhum pedido pendente. As notas emitidas ficam em Notas.');
});

test('sem internet, servidor com erro e sessão encerrada: a lista e os filtros ficam, nada velho aparece como novo, e quem entra de novo volta para Pedidos', async ({ browser }) => {
  test.setTimeout(60_000);
  const [hugo, iris] = [await novaPessoa('Hugo'), await novaPessoa('Íris')];
  const { page, context } = await celular(browser, contas.admin);
  await pedir(context, hugo, 1, { itens: [await tomate()], itensDigitados: [escrito('gilo')] });
  await pedir(context, iris, 2, { itens: [await tomate()] });
  await abrirPedidos(page);
  await expect(clientesNaTela(page)).toHaveCount(2);
  // As telas só abrem sem internet depois de guardadas.
  await esperarApp(page);
  await context.setOffline(true);
  await busca(page).fill('iris');
  await expect(clientesNaTela(page)).toHaveText(['Loja de Íris']);
  // Um dia que ele ainda não viu: avisa, sem mostrar a lista do filtro anterior.
  await campoData(page).fill(await diaDaqui(1));
  await expect(principal(page)).toContainText(TEXTOS.semInternet);
  await expect(clientesNaTela(page)).toHaveCount(0);
  await expect(busca(page)).toHaveValue('iris');
  await conferir(page, 'dia sem internet');
  await foto(page, 'o1-dia-sem-internet');
  await botao(page, 'Todas as datas').tap();
  await expect(clientesNaTela(page)).toHaveText(['Loja de Íris']);
  await busca(page).fill('');
  await link(page, '1 item aguardando').tap();
  await estaNaTela(page, 'admin', AGUARDANDO);
  await expect(principal(page)).toContainText(TEXTOS.semInternet);
  await context.setOffline(false);
  await expect(principal(page).getByRole('listitem')).toHaveCount(1);
  // A lista já vista aparece antes da resposta. Sem esperar por ela, a consulta seguinte se juntaria a esta.
  const atualizada = page.waitForResponse((res) => res.url().endsWith('/api/painel/pedidos'));
  await item(page, 'Pedidos').tap();
  await (await atualizada).finished();
  await expect(clientesNaTela(page)).toHaveCount(2);

  servidor.antes = (req, res) => {
    if (!req.url.startsWith('/api/painel/pedidos')) return false;
    res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ success: false, error: { code: 'ERRO_INTERNO', message: 'x' } }));
    return true;
  };
  await voltarParaFrente(page);
  await expect(principal(page)).toContainText('Não foi possível atualizar. A lista pode estar antiga.');
  await expect(clientesNaTela(page)).toHaveCount(2);
  servidor.antes = null;
  await principal(page).getByRole('button', { name: 'Tentar de novo' }).tap();
  await expect(principal(page)).not.toContainText('Não foi possível atualizar.');

  await sql('delete from sessoes');
  await voltarParaFrente(page);
  await estaFora(page);
  await expect(page.getByText('Loja de Hugo')).toHaveCount(0);
  await entrar(page, contas.admin.telefone, SENHA);
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(clientesNaTela(page)).toHaveCount(2);
});

test('Itens aguardando com muitos itens e textos longos: cabe em 360 px e a 200%, o teclado chega ao último, e resolver volta para a lista menor', async ({ browser }) => {
  test.setTimeout(60_000);
  const joana = await novaPessoa('Joana');
  await sql('update clientes set nome = $2 where id = $1', [joana.clienteId, `Loja de Joana ${LONGO}${LONGO}`]);
  const { page, context } = await celular(browser, contas.admin);
  await pedir(context, joana, 1, { itensDigitados: [...Array(19)].map((_, i) => ({ nome: `${'W'.repeat(70)} ${i}`, unidadeId, quantidade: 99999, observacao: 'M'.repeat(200) })) });
  await pedir(context, joana, 14, { itensDigitados: [escrito('jiló'), escrito('último')] });
  await page.goto(servidor.url + AGUARDANDO[1]);
  await estaNaTela(page, 'admin', AGUARDANDO);
  await expect(item(page, 'Pedidos')).toHaveAttribute('aria-current', 'true');
  const itens = principal(page).getByRole('link');
  await expect(itens).toHaveCount(21);
  await conferir(page, 'itens aguardando');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await foto(page, 'v1-aguardando-200', false);
  await titulo(page).focus();
  for (let i = 0; i < 40 && !(await itens.last().evaluate((el) => el === document.activeElement)); i += 1) {
    await page.keyboard.press('Tab');
    const escondido = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el.closest('main')) return null;
      const { top, bottom } = el.getBoundingClientRect();
      const base = document.querySelector('nav').parentElement.getBoundingClientRect().top;
      const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(el);
      const marcado = (outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2) || boxShadow !== 'none';
      return Math.min(bottom, base) - Math.max(top, 0) < 24 || !marcado ? el.innerText : null;
    });
    expect(escondido).toBeNull();
  }
  await expect(itens.last()).toBeFocused();
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  await page.keyboard.press('Enter');
  await estaNaTela(page, 'admin', RESOLVER);
  await expect(titulo(page)).toBeFocused();
  await page.getByRole('radio', { name: 'Aceitar só desta vez' }).check();
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'admin', AGUARDANDO);
  await expect(itens).toHaveCount(20);
  await abrirPedidos(page);
  await conferir(page, 'pedidos com textos longos');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await foto(page, 'v2-pedidos-200', false);
});
