// Etapa 1.9a: Pedidos do admin, com o que está em nota aberta, por cliente. Em 360 px, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, esperarApp } = require('./helpers');
const { voltarParaFrente } = require('./contas');
const { LONGO, principal, mais, campo, irRevisar, enviar, conferir, abrirLoja } = require('./loja');
const { estaNaTela, item, PEDIR_PARA } = require('./telas');

const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const AGUARDANDO = ['Itens aguardando', '/equipe/pedidos/aguardando/'];
const RESOLVER = ['Resolver item', '/equipe/hoje/item/'];
const NOTAS = ['Notas', '/equipe/notas/'];
const NOTA = ['Nota', '/equipe/notas/ver/'];
const EDITAR = ['Editar item', '/equipe/notas/item/'];
const PRECOS = ['Preços do dia', '/equipe/mais/precos/'];
const [CRIAR, CATALOGO, , REVISAR] = PEDIR_PARA;
const CAIXA = 'Tomate italiano, Caixa';

let loja;
let contas, servidor, sql, vinculo, novaPessoa;
let unidadeId;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, vinculo, novaPessoa } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  unidadeId = (await sql("select id from unidades where nome = 'Caixa'"))[0].id;
});
// O relógio é o de verdade. Um teste não pode começar em um dia e acabar no outro.
test.beforeEach(async () => {
  const [{ falta }] = await sql("select extract(epoch from date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day' - (now() at time zone 'America/Sao_Paulo'))::float as falta");
  if (falta > 120) return;
  test.setTimeout(test.info().timeout + 130_000);
  await new Promise((resolve) => setTimeout(resolve, (falta + 1) * 1000));
});
const outros = [];
test.afterEach(async () => {
  await Promise.all(outros.splice(0).map((c) => c.close()));
  servidor.antes = null;
  // Nada fica pendente para o próximo teste.
  await sql("update pedidos set status = 'cancelado'");
});
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
const diaDaqui = async (dias) => (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + $1::int)::text as dia", [dias]))[0].dia;
const diaEMes = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
// O admin pede pela API, e o teste traz a nota para o dia que precisa.
async function pedir({ context }, pessoa, { dia, itens, ...dados }) {
  const [{ id: enderecoId }] = await sql('select id from enderecos where cliente_id = $1 and ativo', [pessoa.clienteId]);
  const res = await context.request.post(`${servidor.url}/api/pedir-para/${pessoa.clienteId}/pedidos`, {
    headers: { Origin: servidor.url },
    data: { id: randomUUID(), dataEntrega: await diaDaqui(Math.max(dia, 0)), enderecoId, itens: itens ?? [{ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade: 4, precoCentavos: 7500 }], ...dados },
  });
  expect(res.status()).toBe(201);
  const { pedidoId } = (await res.json()).data;
  const [{ nota_id: notaId }] = await sql('select nota_id from pedidos where id = $1', [pedidoId]);
  if (dia < 0) await sql('update notas set data_entrega = $1 where id = $2', [await diaDaqui(dia), notaId]);
  return { pedidoId, notaId };
}
const link = (page, name) => page.getByRole('link', { name, exact: true });
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const de = (page, pessoa) => page.getByRole('region', { name: `Loja de ${pessoa.nome}`, exact: true });
const verNota = (page, pessoa) => de(page, pessoa).getByRole('link', { name: /^Ver nota \d+$/ });
const busca = (page) => page.getByLabel('Buscar cliente');
const campoData = (page) => page.getByLabel('Data da entrega');
async function abrirPedidos(page) {
  await page.goto(servidor.url + PEDIDOS[1]);
  await estaNaTela(page, 'admin', PEDIDOS);
}

test('a tela toda: avisos que levam ao lugar certo, busca, data, atrasados, a nota e a volta', async ({ browser }) => {
  test.setTimeout(60_000);
  const [ana, joao] = [await novaPessoa('Ana'), await novaPessoa('João')];
  const doAdmin = await celular(browser, contas.admin);
  const { page } = doAdmin;
  await pedir(doAdmin, ana, { dia: 1, observacao: 'entregar cedo' });
  await pedir(doAdmin, ana, { dia: 1, itens: [{ produtoUnidadeId: await vinculo('Rúcula', 'Molho'), quantidade: 5 }], itensDigitados: [{ nome: 'gilo', unidadeId, quantidade: 2, observacao: 'bem verde' }] });
  await pedir(doAdmin, ana, { dia: 9 });
  await pedir(doAdmin, joao, { dia: -2 });
  await page.goto(servidor.url);
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(de(page, ana).getByRole('heading', { level: 3 })).toHaveText([/^Amanhã, /, new RegExp(`${diaEMes(await diaDaqui(9))}$`)]);
  await expect(de(page, ana).getByRole('heading', { level: 4 })).toHaveCount(3);
  await expect(de(page, joao)).toContainText('Atrasado');
  await expect(principal(page)).not.toContainText('R$');
  await expect(link(page, 'Criar pedido para o cliente')).toBeInViewport({ ratio: 1 });
  await conferir(page, 'pedidos');
  await page.screenshot({ path: test.info().outputPath('1-pedidos.png'), fullPage: true });

  // Resolver, direto do item e pela lista, volta para os aguardando.
  await link(page, '1 item aguardando').tap();
  await estaNaTela(page, 'admin', AGUARDANDO);
  await expect(principal(page).getByRole('listitem')).toHaveText([/^gilo, 2 CaixaLoja de Ana/]);
  await conferir(page, 'itens aguardando');
  await page.screenshot({ path: test.info().outputPath('2-aguardando.png'), fullPage: true });
  await link(page, 'Voltar').tap();
  await link(page, 'Resolver item: gilo, Caixa').tap();
  await estaNaTela(page, 'admin', RESOLVER);
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', AGUARDANDO);
  await item(page, 'Pedidos').tap();
  await link(page, '1 item sem preço').tap();
  await estaNaTela(page, 'admin', PRECOS);
  await item(page, 'Pedidos').tap();

  await busca(page).fill('JOAO');
  await expect(de(page, joao)).toBeVisible();
  await expect(de(page, ana)).toHaveCount(0);
  await busca(page).fill('');
  await botao(page, '1 entrega atrasada').tap();
  await expect(page.getByRole('heading', { name: 'Entregas atrasadas (1)' })).toBeFocused();
  await expect(principal(page).getByRole('heading', { level: 3 })).toHaveCount(1);
  await conferir(page, 'pedidos atrasados');
  await page.screenshot({ path: test.info().outputPath('3-atrasados.png'), fullPage: true });
  await botao(page, 'Ver todos').tap();

  // Busca e data continuam depois da nota, também com um item editado no caminho.
  await busca(page).fill('ana');
  await campoData(page).fill(await diaDaqui(1));
  await expect(verNota(page, ana)).toHaveCount(1);
  await expect(botao(page, '1 entrega atrasada')).toBeVisible();
  await verNota(page, ana).tap();
  await estaNaTela(page, 'admin', NOTA);
  await page.getByRole('link', { name: `Editar item: ${CAIXA}`, exact: true }).tap();
  await estaNaTela(page, 'admin', EDITAR);
  await campo(page, CAIXA).fill('3');
  await page.getByLabel('Motivo').fill('Faltou na lavoura');
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'admin', NOTA);
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(busca(page)).toHaveValue('ana');
  await expect(campoData(page)).toHaveValue(await diaDaqui(1));
  await expect(de(page, ana)).toContainText('3 Caixa (20 kg) Tomate italiano (pediu 4)');
  await page.screenshot({ path: test.info().outputPath('4-com-filtro.png'), fullPage: true });
  await botao(page, 'Todas as datas').tap();
  await expect(verNota(page, ana)).toHaveCount(2);

  // Aberta por Notas, a nota volta para Notas.
  await item(page, 'Notas').tap();
  await estaNaTela(page, 'admin', NOTAS);
  await expect(page.getByLabel('Situação')).toHaveValue('todas');
  await conferir(page, 'notas');
  await page.screenshot({ path: test.info().outputPath('5-notas.png'), fullPage: true });
  await page.getByLabel('Situação').selectOption('atrasadas');
  await expect(principal(page).getByRole('listitem')).toHaveText([/^Loja de João/]);
  await principal(page).getByRole('listitem').getByRole('link').tap();
  await estaNaTela(page, 'admin', NOTA);
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', NOTAS);
});

test('criar pedido para daqui a 10 dias, com um filtro que o esconderia: volta para Pedidos, e ele está lá', async ({ browser }) => {
  const [bia, caio] = [await novaPessoa('Bia'), await novaPessoa('Caio')];
  const doAdmin = await celular(browser, contas.admin);
  const { page } = doAdmin;
  await pedir(doAdmin, caio, { dia: 1 });
  await abrirPedidos(page);
  await busca(page).fill('caio');
  await campoData(page).fill(await diaDaqui(1));
  await expect(de(page, caio)).toBeVisible();
  await link(page, 'Criar pedido para o cliente').tap();
  await estaNaTela(page, 'admin', CRIAR);
  await expect(item(page, 'Pedidos')).toHaveAttribute('aria-current', 'true');
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(busca(page)).toHaveValue('caio');
  await link(page, 'Criar pedido para o cliente').tap();
  await principal(page).getByRole('link').filter({ hasText: 'Loja de Bia' }).tap();
  await estaNaTela(page, 'admin', CATALOGO);
  await mais(page, CAIXA).tap();
  await irRevisar(page).tap();
  await estaNaTela(page, 'admin', REVISAR);
  const longe = await diaDaqui(10);
  await campoData(page).selectOption(longe);
  await enviar(page).tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(page.getByText(/^Pedido criado na nota \d+\.$/)).toBeVisible();
  await expect(de(page, bia)).toContainText(diaEMes(longe));
  await expect(de(page, bia)).toContainText('feito pela equipe');
  await expect(de(page, caio)).toBeVisible();
});

test('endereço antigo de Hoje: o admin chega a Pedidos uma vez só, também pelo Entrar, reaberto sem internet e com "voltar"', async ({ browser }) => {
  const dani = await novaPessoa('Dani');
  const doAdmin = await celular(browser, contas.admin);
  const { page, context } = doAdmin;
  await pedir(doAdmin, dani, { dia: 0 });
  const visitas = [];
  page.on('framenavigated', (frame) => {
    const { pathname } = new URL(frame.url());
    // Ao abrir, o Next reescreve o próprio endereço, em qualquer tela.
    if (frame === page.mainFrame() && visitas.at(-1) !== pathname) visitas.push(pathname);
  });
  const chega = async (caminho, passos) => {
    visitas.length = 0;
    await page.goto(servidor.url + caminho);
    await estaNaTela(page, 'admin', PEDIDOS);
    // Dá tempo de um laço aparecer.
    await page.waitForTimeout(500);
    expect(visitas).toEqual(passos);
  };
  await chega('/equipe/pedidos/', ['/equipe/pedidos/']);
  await chega('/equipe/hoje/', ['/equipe/hoje/', '/equipe/pedidos/']);
  await expect(de(page, dani)).toBeVisible();
  await page.goto(`${servidor.url}/entrar/?voltar=/equipe/hoje/`);
  await estaNaTela(page, 'admin', PEDIDOS);
  await esperarApp(page);
  await context.setOffline(true);
  await chega('/equipe/hoje/', ['/equipe/hoje/', '/equipe/pedidos/']);
  await expect(principal(page)).toContainText(TEXTOS.semInternet);
  await conferir(page, 'pedidos aberto sem internet');
  await context.setOffline(false);
  await expect(de(page, dani)).toBeVisible();
  // Já visto, continua na tela com o aviso.
  await context.setOffline(true);
  await voltarParaFrente(page);
  await expect(principal(page)).toContainText('Não foi possível atualizar. A lista pode estar antiga.');
  await expect(de(page, dani)).toBeVisible();
});

test('60 clientes, com nomes longos: vêm todos, cabem em 360 px e a 200%, a busca acha o último, e ele abre', async ({ browser }) => {
  const eva = await novaPessoa('Eva', { ruas: [`${LONGO}${LONGO}`] });
  const doAdmin = await celular(browser, contas.admin);
  const { page } = doAdmin;
  const { pedidoId } = await pedir(doAdmin, eva, { dia: 1, observacao: 'M'.repeat(200), itensDigitados: [{ nome: 'W'.repeat(80), unidadeId, quantidade: 99999, observacao: 'N'.repeat(200) }] });
  await sql("insert into clientes (nome, telefone) select 'Mercado ' || lpad(g::text, 2, '0') || ' ' || $1, '109' || lpad((70000000 + g)::text, 8, '0') from generate_series(1, 59) g", [`${LONGO}${LONGO}`]);
  await sql("insert into enderecos (cliente_id, descricao) select id, $1 from clientes where nome like 'Mercado %'", [`Rua ${LONGO}${LONGO}`]);
  await sql(
    `with n as (insert into notas (cliente_id, endereco_id, data_entrega) select c.id, e.id, $1 from clientes c join enderecos e on e.cliente_id = c.id where c.nome like 'Mercado %' returning id),
     p as (insert into pedidos (nota_id, criado_por) select n.id, q.criado_por from n, pedidos q where q.id = $2 returning id)
     insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, conteudo, qtd_pedida, qtd_entregue, preco_unitario, situacao)
     select p.id, i.produto_unidade_id, i.nome, i.unidade, i.conteudo, 99999, 99998, i.preco_unitario, i.situacao from p, pedido_itens i where i.pedido_id = $2 and i.situacao = 'ok'`,
    [await diaDaqui(2), pedidoId]
  );
  await abrirPedidos(page);
  await expect(principal(page).getByRole('heading', { level: 2 })).toHaveCount(60);
  await conferir(page, 'pedidos de 60 clientes');
  await busca(page).fill('59 superextra');
  await expect(principal(page).getByRole('heading', { level: 2 })).toHaveText([/^Mercado 59/]);
  await expect(principal(page)).toContainText('99998 Caixa (20 kg) Tomate italiano (pediu 99999)');
  await page.screenshot({ path: test.info().outputPath('6-nome-longo.png'), fullPage: true });
  await principal(page).getByRole('link', { name: /^Ver nota/ }).tap();
  await estaNaTela(page, 'admin', NOTA);
});
