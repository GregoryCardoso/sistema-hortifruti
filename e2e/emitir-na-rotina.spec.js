// Etapa 1.9b, além de `emitir.spec.js`: a rotina entre os três perfis, duas e três notas no dia, falhas no meio da emissão e os textos e tamanhos com a pergunta aberta. Em 360 px, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS } = require('./helpers');
const { estaFora, voltarParaFrente } = require('./contas');
const { EMITIR, LONGO, principal, alerta, campo, conferir, conferirPergunta, abrirLoja } = require('./loja');
const { estaNaTela, item } = require('./telas');

const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const AGUARDANDO = ['Itens aguardando', '/equipe/pedidos/aguardando/'];
const RESOLVER = ['Resolver item', '/equipe/hoje/item/'];
const PRECOS = ['Preços do dia', '/equipe/mais/precos/'];
const NOTAS = ['Notas', '/equipe/notas/'];
const NOTA = ['Nota', '/equipe/notas/ver/'];
const NOTA_DO_DIA = ['Nota', '/equipe/hoje/nota/'];
const PEDIDO = ['Pedido', '/cliente/pedidos/ver/'];
const ALTERAR = ['Alterar pedido', '/cliente/pedidos/alterar/'];
const CAIXA = 'Tomate italiano, Caixa';
const AUTOR = 'Tio do Teste';

let loja;
let contas, servidor, sql, vinculo, novaPessoa;
let unidadeId, socio, rui;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, vinculo, novaPessoa } = loja);
  // O cliente pede e altera para hoje até as 23:59. O relógio é o de verdade.
  await sql("update configuracoes set limite_dias_antes = 0, limite_hora = '23:59'");
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  socio = await contas.convidar('Sócio', 'admin');
  rui = await contas.convidar('Rui', 'funcionario');
  for (const pessoa of [socio, rui]) await contas.criarPelaApi(servidor.url, pessoa);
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
const mandar = (context, metodo, caminho, data) => context.request[metodo](`${servidor.url}/api${caminho}`, { headers: { Origin: servidor.url }, data });
const ler = async (context, caminho) => (await (await context.request.get(`${servidor.url}/api${caminho}`)).json()).data;
const diaDaqui = async (dias) => (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + $1::int)::text as dia", [dias]))[0].dia;
const diaEMes = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const tomate = async (quantidade) => ({ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade, precoCentavos: 7500 });
async function pedir(context, { clienteId }, dia, dados = {}, caminho = `/pedir-para/${clienteId}/pedidos`) {
  const [{ id: enderecoId }] = await sql('select id from enderecos where cliente_id = $1', [clienteId]);
  const id = randomUUID();
  const res = await mandar(context, 'post', caminho, { id, dataEntrega: await diaDaqui(dia), enderecoId, itens: [await tomate(dados.quantidade ?? 8)], ...dados.corpo });
  expect([res.status(), (await res.json()).error]).toEqual([201, undefined]);
  const [{ nota_id: notaId, numero }] = await sql('select p.nota_id, n.numero from pedidos p join notas n on n.id = p.nota_id where p.id = $1', [id]);
  return { id, notaId, numero: String(numero).padStart(4, '0') };
}
async function emitirPelaApi(context, { notaId }, dataEntrega, vistas = []) {
  const { marca } = (await ler(context, `/notas/${notaId}`)).nota;
  const res = await mandar(context, 'post', `/notas/${notaId}/confirmar`, { marca, dataEntrega, outrasVistas: vistas.map((v) => v.notaId) });
  expect([res.status(), (await res.json()).error]).toEqual([200, undefined]);
}
const notasDe = ({ clienteId }) => sql('select status, data_entrega::text as dia, repetida_no_dia as repetida from notas where cliente_id = $1 order by numero', [clienteId]);
const emissoesDe = async ({ notaId }) => (await sql("select data_antes::text as de, data_depois::text as para from nota_historico where nota_id = $1 and status_depois = 'confirmada' order by feito_em", [notaId])).map(({ de, para }) => [de, para]);
const link = (page, name) => page.getByRole('link', { name, exact: true });
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const pergunta = (page) => page.getByRole('dialog');
const campoData = (page) => page.getByLabel('Data da entrega');
const de = (page, pessoa) => page.getByRole('region', { name: `Loja de ${pessoa.nome}`, exact: true });
const foto = (page, nome, fullPage = true) => page.screenshot({ path: test.info().outputPath(`${nome}.png`), fullPage });
async function irEmitir(page, { numero }) {
  await page.goto(servidor.url + PEDIDOS[1]);
  await link(page, `Emitir nota ${numero}`).tap();
  await estaNaTela(page, 'admin', EMITIR);
  await expect(campoData(page)).toBeVisible();
}
async function verPedido(page, { id }) {
  await page.goto(`${servidor.url}${PEDIDO[1]}?id=${id}`);
  await estaNaTela(page, 'cliente', PEDIDO);
}
// RN51. A frase tem de estar, e nenhuma outra pode lembrar documento fiscal.
async function semCaraDeNotaFiscal(page, onde) {
  await expect(principal(page), onde).toContainText('Controle interno, sem valor fiscal');
  const texto = (await page.locator('body').innerText()).replaceAll(/controle interno, sem valor fiscal/gi, '');
  expect([onde, texto.match(/fiscal|\bNF|DANFE|fatura|tribut|imposto|CNPJ|\bCPF|Confirmar nota|Confirmada/gi)]).toEqual([onde, null]);
}

test('a rotina: o cliente pede com item escrito, o admin resolve, põe preço e emite no dia pedido; outra sai com data nova; o cliente altera depois de reaberta, e os filtros continuam', async ({ browser }) => {
  test.setTimeout(120_000);
  const [ana, beto] = [await novaPessoa('Ana'), await novaPessoa('Beto')];
  const [cliente, dono, equipe] = [await celular(browser, ana), await celular(browser, contas.admin), await celular(browser, rui)];
  const [amanha, depois] = [await diaDaqui(1), await diaDaqui(2)];
  const rucula = { produtoUnidadeId: await vinculo('Rúcula', 'Molho'), quantidade: 5 };
  const daAna = await pedir(cliente.context, ana, 2, { corpo: { itens: [await tomate(4), rucula], itensDigitados: [{ nome: 'gilo', unidadeId, quantidade: 2 }] } }, '/pedidos');
  const doBeto = await pedir(dono.context, beto, 2, { quantidade: 3 });

  const { page } = dono;
  await page.goto(servidor.url);
  await estaNaTela(page, 'admin', PEDIDOS);
  await page.getByLabel('Buscar cliente').fill('ana');
  await campoData(page).fill(depois);
  const filtrosIguais = async () => {
    await estaNaTela(page, 'admin', PEDIDOS);
    await expect(page.getByLabel('Buscar cliente')).toHaveValue('ana');
    await expect(campoData(page)).toHaveValue(depois);
    await expect(de(page, beto)).toHaveCount(0);
  };
  await expect(de(page, ana)).toContainText('Para emitir, falta: 1 item para resolver, 1 sem preço.');
  await expect(link(page, `Emitir nota ${daAna.numero}`)).toHaveCount(0);
  await foto(page, 'q1-falta');
  await conferir(page, 'pedidos com o que falta');
  await link(page, 'Resolver item: gilo, Caixa').tap();
  await estaNaTela(page, 'admin', RESOLVER);
  await page.getByRole('radio', { name: 'Aceitar só desta vez' }).check();
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'admin', AGUARDANDO);
  await link(page, 'Voltar').tap();
  await filtrosIguais();
  await expect(de(page, ana)).toContainText('Para emitir, falta: 2 itens sem preço.');
  await link(page, 'Ver preços do dia').tap();
  await estaNaTela(page, 'admin', PRECOS);
  await page.getByLabel('Preço em R$ de Rúcula, Molho', { exact: true }).fill('3');
  await botao(page, 'Salvar preços').tap();
  await pergunta(page).getByRole('button', { name: 'Salvar', exact: true }).tap();
  await expect(page.getByText('1 preço salvo. 1 item recebeu preço.')).toBeVisible();
  await principal(page).getByRole('link').filter({ hasText: 'gilo' }).tap();
  await page.getByLabel(/^Preço de 1 /).fill('10');
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'admin', PRECOS);
  await item(page, 'Pedidos').tap();
  await filtrosIguais();

  // Emite no dia que a Ana pediu.
  await link(page, `Emitir nota ${daAna.numero}`).tap();
  await estaNaTela(page, 'admin', EMITIR);
  await expect(campoData(page)).toHaveValue(depois);
  await expect(principal(page).getByRole('list', { name: 'Itens' }).getByRole('listitem')).toHaveText([/^2 Caixa gilo\s*R\$\s20,00$/, /^5 Molho Rúcula\s*R\$\s15,00$/, /^4 Caixa \(20 kg\) Tomate italiano\s*R\$\s300,00$/], { useInnerText: true });
  await expect(principal(page)).toContainText(/Total\s*R\$\s335,00/);
  await semCaraDeNotaFiscal(page, 'emitir');
  await foto(page, 'q2-emitir');
  await botao(page, 'Emitir nota').tap();
  await filtrosIguais();
  await expect(principal(page)).toContainText('Nenhum');
  await expect(page.getByText(new RegExp(`^Nota ${daAna.numero} emitida para .+, ${diaEMes(depois)}\\.$`))).toBeVisible();
  expect([await notasDe(ana), await emissoesDe(daAna)]).toEqual([[{ status: 'confirmada', dia: depois, repetida: false }], [[null, null]]]);

  // A do Beto sai amanhã, antes do pedido.
  await page.getByLabel('Buscar cliente').fill('');
  await link(page, `Emitir nota ${doBeto.numero}`).tap();
  // Pedidos também tem "Data da entrega", o filtro.
  await estaNaTela(page, 'admin', EMITIR);
  await campoData(page).fill(amanha);
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(campoData(page)).toHaveValue(depois);

  // O funcionário a vê no dia novo.
  await equipe.page.goto(`${servidor.url}/equipe/hoje/`);
  await campoData(equipe.page).selectOption(amanha);
  await expect(principal(equipe.page)).toContainText('Loja de Beto');
  await expect(principal(equipe.page)).not.toContainText('Loja de Ana');
  await foto(equipe.page, 'q3-hoje');
  await principal(equipe.page).getByRole('link').filter({ hasText: 'Loja de Beto' }).tap();
  await estaNaTela(equipe.page, 'funcionario', NOTA_DO_DIA);
  await expect(principal(equipe.page)).toContainText('Emitida');
  await expect(principal(equipe.page)).not.toContainText(AUTOR);
  await semCaraDeNotaFiscal(equipe.page, 'nota do funcionário');
  await conferir(equipe.page, 'nota do funcionário');

  // A Ana vê o dela como pediu, sem a frase. Depois o admin reabre e adia.
  await verPedido(cliente.page, daAna);
  await expect(principal(cliente.page)).toContainText('Confirmado');
  await expect(principal(cliente.page)).not.toContainText('A entrega mudou');
  await expect(link(cliente.page, 'Alterar pedido')).toHaveCount(0);
  await page.goto(`${servidor.url}${NOTA[1]}?id=${daAna.notaId}`);
  await semCaraDeNotaFiscal(page, 'nota emitida');
  await botao(page, 'Reabrir nota').tap();
  await botao(page, 'Sim, reabrir').tap();
  await expect(page.getByText('Nota reaberta.')).toBeVisible();
  await link(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', EMITIR);
  await campoData(page).fill(await diaDaqui(4));
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  const frase = `A entrega mudou de ${diaEMes(depois)} para ${diaEMes(await diaDaqui(4))}.`;
  await voltarParaFrente(cliente.page);
  await expect(principal(cliente.page)).toContainText(frase);
  await expect(principal(cliente.page)).not.toContainText(AUTOR);
  await semCaraDeNotaFiscal(cliente.page, 'pedido do cliente');
  for (const nome of ['Início', 'Pedidos']) {
    await item(cliente.page, nome).tap();
    await expect(principal(cliente.page)).toContainText(diaEMes(await diaDaqui(4)));
    await expect(principal(cliente.page)).not.toContainText(diaEMes(depois));
  }

  // Reaberta, a data nova fica, o cliente altera, e o admin emite outra vez.
  expect((await mandar(dono.context, 'post', `/notas/${daAna.notaId}/reabrir`, {})).status()).toBe(200);
  await verPedido(cliente.page, daAna);
  await expect(principal(cliente.page)).toContainText(frase);
  await link(cliente.page, 'Alterar pedido').tap();
  await estaNaTela(cliente.page, 'cliente', ALTERAR);
  await campo(cliente.page, CAIXA).fill('6');
  await botao(cliente.page, 'Salvar').tap();
  await estaNaTela(cliente.page, 'cliente', PEDIDO);
  await irEmitir(page, daAna);
  await expect(campoData(page)).toHaveValue(await diaDaqui(4));
  await expect(principal(page)).toContainText('A entrega está marcada para');
  await expect(principal(page)).toContainText(/Total\s*R\$\s485,00/);
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await voltarParaFrente(cliente.page);
  await expect(principal(cliente.page)).toContainText('Confirmado');
  await expect(principal(cliente.page)).toContainText(frase);
  await foto(cliente.page, 'q4-cliente');
  expect(await emissoesDe(daAna)).toEqual([[null, null], [depois, await diaDaqui(4)], [null, null]]);
});

test('três notas no dia, reabrir todas, cancelar uma: cada nota tem o próprio cartão em Pedidos, em Notas, em Hoje e no app do cliente', async ({ browser }) => {
  test.setTimeout(90_000);
  const ana = await novaPessoa('Ana Três');
  const [{ page, context }, equipe, cliente] = [await celular(browser, contas.admin), await celular(browser, rui), await celular(browser, ana)];
  const [doDia, um, dois] = [await pedir(context, ana, 1, { quantidade: 1 }), await pedir(context, ana, 3, { quantidade: 2 }), await pedir(context, ana, 4, { quantidade: 3 })];
  const amanha = await diaDaqui(1);
  await emitirPelaApi(context, um, amanha, [doDia]);
  await irEmitir(page, dois);
  await campoData(page).fill(amanha);
  await expect(principal(page)).toContainText(/Este cliente já tem 2 notas para .+, neste endereço:/);
  await expect(principal(page)).toContainText(new RegExp(`Nota ${doDia.numero}\\s*Aberta\\s*R\\$\\s75,00`));
  await expect(principal(page)).toContainText(new RegExp(`Nota ${um.numero}\\s*Emitida\\s*R\\$\\s150,00`));
  await foto(page, 'w1-duas-no-dia');
  await conferir(page, 'duas no dia');
  await botao(page, 'Emitir nota').tap();
  await expect(pergunta(page)).toHaveAccessibleName('Ficar com 3 notas para o mesmo dia?');
  await foto(page, 'w2-pergunta', false);
  await conferirPergunta(page, 'três notas');
  await botao(page, 'Não').tap();
  expect(await notasDe(ana)).toMatchObject([{ status: 'aberta' }, { status: 'confirmada' }, { status: 'aberta', dia: await diaDaqui(4) }]);
  await botao(page, 'Emitir nota').tap();
  await botao(page, 'Sim, emitir').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(page.getByText(new RegExp(`^Nota ${dois.numero} emitida para `))).toBeVisible();

  // Todas de volta a Pedidos, cada uma no seu cartão.
  for (const { notaId } of [um, dois]) expect((await mandar(context, 'post', `/notas/${notaId}/reabrir`, {})).status()).toBe(200);
  await page.goto(servidor.url + PEDIDOS[1]);
  await expect(de(page, ana).getByRole('link', { name: /^Emitir nota / })).toHaveCount(3);
  await expect(de(page, ana).getByRole('heading', { level: 3 })).toHaveText(Array(3).fill(/^Amanhã, /));
  await foto(page, 'w3-tres-cartoes');
  await conferir(page, 'três cartões');
  await equipe.page.goto(`${servidor.url}/equipe/hoje/`);
  await campoData(equipe.page).selectOption(amanha);
  await expect(principal(equipe.page).getByRole('link').filter({ hasText: 'Loja de Ana Três' })).toHaveCount(3);
  await conferir(equipe.page, 'hoje com três notas do cliente');
  await cliente.page.goto(`${servidor.url}/cliente/inicio/`);
  await expect(principal(cliente.page).getByRole('listitem').filter({ hasText: 'Rua das Flores, 10' })).toHaveText([/75,00/, /150,00/, /225,00/]);
  await foto(cliente.page, 'w4-inicio');
  await conferir(cliente.page, 'início com três entregas');

  // Emitir de novo no mesmo dia não pergunta. Cancelar uma não mexe nas outras.
  await irEmitir(page, dois);
  await expect(principal(page)).not.toContainText('Este cliente já tem');
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await verPedido(cliente.page, um);
  await botao(cliente.page, 'Cancelar pedido').tap();
  await botao(cliente.page, 'Sim, cancelar').tap();
  await expect(cliente.page.getByText('Pedido cancelado.')).toBeVisible();
  expect(await notasDe(ana)).toEqual([
    { status: 'aberta', dia: amanha, repetida: false }, { status: 'cancelada', dia: amanha, repetida: true }, { status: 'confirmada', dia: amanha, repetida: true },
  ]);
  await verPedido(cliente.page, um);
  await expect(principal(cliente.page)).toContainText('Cancelado');
  await expect(principal(cliente.page)).not.toContainText('A entrega mudou');
  // Pedido novo do cliente entra na aberta, sem criar nota.
  expect((await pedir(cliente.context, ana, 1, {}, '/pedidos')).notaId).toBe(doDia.notaId);
  expect(await notasDe(ana)).toHaveLength(3);
});

test('falhas com a pergunta aberta: sem internet, resposta perdida e toque duplo gravam uma vez, com a data escolhida', async ({ browser }) => {
  test.setTimeout(60_000);
  const ana = await novaPessoa('Ana Falha');
  const { page, context } = await celular(browser, contas.admin);
  const [doDia, um] = [await pedir(context, ana, 2, { quantidade: 1 }), await pedir(context, ana, 1)];
  const [amanha, depois] = [await diaDaqui(1), await diaDaqui(2)];
  await irEmitir(page, um);
  // A data escolhida sem internet: a busca das outras não chega, e nada é emitido.
  await context.setOffline(true);
  await campoData(page).fill(depois);
  await botao(page, 'Emitir nota').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await foto(page, 'f1-sem-internet');
  await conferir(page, 'emitir sem internet');
  await context.setOffline(false);
  expect(await notasDe(ana)).toMatchObject([{ status: 'aberta' }, { status: 'aberta', dia: amanha }]);
  // De volta, a API impede: ele ainda não viu a outra.
  await botao(page, 'Emitir nota').tap();
  await expect(link(page, `Ver nota ${doDia.numero}`)).toBeVisible();
  await expect(campoData(page)).toHaveValue(depois);
  expect((await notasDe(ana))[1]).toMatchObject({ status: 'aberta', dia: amanha });

  // Pode já ter perguntado, se a busca voltou sozinha antes do toque.
  await expect(async () => {
    if (!(await pergunta(page).isVisible())) await botao(page, 'Emitir nota').tap({ timeout: 1000 });
    await expect(pergunta(page)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await context.setOffline(true);
  await botao(page, 'Sim, emitir').tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  await foto(page, 'f2-pergunta-sem-internet', false);
  await conferirPergunta(page, 'sem internet na pergunta');
  await context.setOffline(false);
  expect((await notasDe(ana))[1]).toMatchObject({ status: 'aberta' });
  // Grava, mas a resposta se perde. Tocar de novo devolve a nota já emitida.
  servidor.antes = (req, res) => {
    if (req.method === 'POST' && req.url.endsWith('/confirmar')) res.end = () => res.destroy();
    return false;
  };
  await botao(page, 'Sim, emitir').tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  await expect(botao(page, 'Sim, emitir')).toBeEnabled();
  servidor.antes = null;
  await botao(page, 'Sim, emitir').evaluate((b) => [b.click(), b.click(), b.click()]);
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(page.getByText(new RegExp(`^Nota ${um.numero} emitida para `))).toBeVisible();
  expect(await notasDe(ana)).toMatchObject([{ status: 'aberta', dia: depois, repetida: false }, { status: 'confirmada', dia: depois, repetida: true }]);
  expect(await emissoesDe(um)).toEqual([[amanha, depois]]);
});

test('resposta perdida e depois outra data: diz para que dia já foi emitida, e "Ver como ficou" mostra', async ({ browser }) => {
  const ana = await novaPessoa('Ana Perdida');
  const { page, context } = await celular(browser, contas.admin);
  const um = await pedir(context, ana, 1);
  const [amanha, depois] = [await diaDaqui(1), await diaDaqui(2)];
  await irEmitir(page, um);
  await campoData(page).fill(depois);
  servidor.antes = (req, res) => {
    if (req.method === 'POST' && req.url.endsWith('/confirmar')) res.end = () => res.destroy();
    return false;
  };
  await botao(page, 'Emitir nota').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await campoData(page).fill(await diaDaqui(3));
  await botao(page, 'Emitir nota').tap();
  await expect(alerta(page)).toHaveText(`Esta nota já foi emitida para ${diaEMes(depois)}. Veja como ficou.`);
  await foto(page, 'g1-ja-emitida');
  await conferir(page, 'já emitida');
  await botao(page, 'Ver como ficou').tap();
  await expect(principal(page)).toContainText('Esta nota já foi emitida.');
  await foto(page, 'g2-como-ficou');
  await link(page, 'Ver nota').tap();
  await estaNaTela(page, 'admin', NOTA);
  await expect(principal(page)).toContainText(`Entrega de ${diaEMes(amanha)} para ${diaEMes(depois)}.`);
  expect(await emissoesDe(um)).toEqual([[amanha, depois]]);
});

test('dois admins na mesma nota, e sessão encerrada com a pergunta aberta: nada é desfeito nem gravado', async ({ browser }) => {
  test.setTimeout(60_000);
  const ana = await novaPessoa('Ana Sócios');
  const [um, dois] = [await celular(browser, contas.admin), await celular(browser, socio)];
  const pedido = await pedir(um.context, ana, 1);
  const [amanha, depois, terceiro] = [await diaDaqui(1), await diaDaqui(2), await diaDaqui(3)];
  await irEmitir(um.page, pedido);
  await irEmitir(dois.page, pedido);
  await campoData(um.page).fill(depois);
  await campoData(dois.page).fill(terceiro);
  // Os dois tocam juntos: uma data vale, e o outro lê qual.
  await Promise.all([botao(um.page, 'Emitir nota').tap(), botao(dois.page, 'Emitir nota').tap()]);
  await expect.poll(async () => (await notasDe(ana))[0].status).toBe('confirmada');
  const [{ dia }] = await notasDe(ana);
  const [ganhou, perdeu] = dia === depois ? [um.page, dois.page] : [dois.page, um.page];
  await estaNaTela(ganhou, 'admin', PEDIDOS);
  await expect(alerta(perdeu)).toHaveText(`Esta nota já foi emitida para ${diaEMes(dia)}. Veja como ficou.`);
  expect(await emissoesDe(pedido)).toEqual([[amanha, dia]]);

  // Reaberta e com pedido a mais, a tela que ficou para trás não emite o que não mostrou.
  expect((await mandar(um.context, 'post', `/notas/${pedido.notaId}/reabrir`, {})).status()).toBe(200);
  await botao(perdeu, 'Emitir nota').tap();
  await expect(alerta(perdeu)).toContainText('mudou');
  expect(await notasDe(ana)).toMatchObject([{ status: 'aberta', dia }]);

  // Com a pergunta aberta, a sessão acaba.
  const outra = await pedir(um.context, ana, 5);
  await irEmitir(um.page, outra);
  await campoData(um.page).fill(dia);
  await expect(link(um.page, `Ver nota ${pedido.numero}`)).toBeVisible();
  await botao(um.page, 'Emitir nota').tap();
  await expect(pergunta(um.page)).toBeVisible();
  await sql("delete from sessoes where perfil_id = (select id from perfis where nome = 'Tio do Teste')");
  await botao(um.page, 'Sim, emitir').tap();
  await estaFora(um.page);
  await expect(pergunta(um.page)).toHaveCount(0);
  expect((await notasDe(ana))[1]).toMatchObject({ status: 'aberta', dia: await diaDaqui(5) });
});

test('nota atrasada avisa que o dia passou e emite sem mudar; sem item valendo não oferece; cliente e funcionário não abrem a tela', async ({ browser }) => {
  test.setTimeout(60_000);
  const [ana, beto] = [await novaPessoa('Ana Atrasada'), await novaPessoa('Beto Vazio')];
  const { page, context } = await celular(browser, contas.admin);
  const [um, vazio] = [await pedir(context, ana, 0), await pedir(context, beto, 1)];
  const ontem = await diaDaqui(-1);
  await sql('update notas set data_entrega = $1 where id = $2', [ontem, um.notaId]);
  await sql('update pedido_itens set qtd_entregue = 0 where pedido_id = $1', [vazio.id]);
  await page.goto(servidor.url + PEDIDOS[1]);
  await expect(de(page, beto)).toContainText('Nenhum item para entregar.');
  await expect(link(page, `Emitir nota ${vazio.numero}`)).toHaveCount(0);
  await link(page, `Emitir nota ${um.numero}`).tap();
  await expect(principal(page)).toContainText('Este dia já passou. Confira a data.');
  await foto(page, 'h1-atrasada');
  await conferir(page, 'atrasada');
  // Vazia, a data não vai. Outra data passada também não.
  await campoData(page).fill('');
  await botao(page, 'Emitir nota').tap();
  await expect(principal(page)).toContainText('Escolha a data da entrega.');
  await expect(campoData(page)).toBeFocused();
  await campoData(page).fill(await diaDaqui(-2));
  await botao(page, 'Emitir nota').tap();
  await expect(principal(page)).toContainText(/Escolha uma data de /);
  await campoData(page).fill(ontem);
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  expect(await notasDe(ana)).toMatchObject([{ status: 'confirmada', dia: ontem }]);
  await item(page, 'Notas').tap();
  await estaNaTela(page, 'admin', NOTAS);
  await expect(principal(page).getByRole('link').filter({ hasText: `Nota ${um.numero}` })).toContainText('Emitida');

  for (const pessoa of [ana, rui]) {
    const { page: dele } = await celular(browser, pessoa);
    await dele.goto(`${servidor.url}${EMITIR[1]}?id=${vazio.notaId}`);
    await expect(dele).not.toHaveURL((url) => url.pathname === EMITIR[1]);
    await expect(botao(dele, 'Emitir nota')).toHaveCount(0);
  }
});

test('três notas com nomes e valores longos: tela, erros e pergunta cabem em 360 px com a letra a 200%, e o teclado chega a tudo', async ({ browser }) => {
  test.setTimeout(60_000);
  const bia = await novaPessoa('Bia', { ruas: [`${LONGO} ${'com nome comprido '.repeat(4)}`.trim()] });
  await sql('update clientes set nome = $2 where id = $1', [bia.clienteId, `Mercado ${LONGO}${LONGO}`]);
  const { page, context } = await celular(browser, contas.admin);
  const outras = [await pedir(context, bia, 2, { quantidade: 99999 })];
  for (const dia of [3, 4]) {
    const nova = await pedir(context, bia, dia, { quantidade: 99999 });
    await emitirPelaApi(context, nova, await diaDaqui(2), outras);
    outras.push(nova);
  }
  await sql("update notas set status = 'em_rota' where id = $1", [outras[1].notaId]);
  const um = await pedir(context, bia, 1, { quantidade: 99999 });
  await sql('update pedido_itens set nome = $2 where pedido_id = $1', [um.id, `Tomate ${LONGO}${LONGO}`]);
  await irEmitir(page, um);
  await campoData(page).fill(await diaDaqui(2));
  await expect(link(page, `Ver nota ${outras[2].numero}`)).toBeVisible();
  await conferir(page, 'três outras com nomes longos');
  await semCaraDeNotaFiscal(page, 'emitir com outras notas');
  await campoData(page).focus();
  // O campo de data tem partes. Depois delas, cada "Ver nota" e o botão, na ordem da tela.
  const vistos = [];
  for (let i = 0; i < 15 && vistos.at(-1) !== 'Emitir nota'; i += 1) {
    await page.keyboard.press('Tab');
    const nome = await page.evaluate(() => (document.activeElement.tagName === 'INPUT' ? '' : document.activeElement.innerText));
    if (nome) vistos.push(nome);
    if (nome) expect(await page.evaluate(() => document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle !== 'none')).toBe(true);
  }
  expect(vistos).toEqual([...outras.map(({ numero }) => `Ver nota ${numero}`), 'Emitir nota']);
  await page.keyboard.press('Enter');
  await expect(pergunta(page)).toHaveAccessibleName('Ficar com 4 notas para o mesmo dia?');
  await expect(pergunta(page)).toHaveAccessibleDescription(`As notas ${outras[0].numero}, ${outras[1].numero} e ${outras[2].numero} continuam separadas.`);
  await conferirPergunta(page, 'quatro notas');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await foto(page, 'z1-pergunta-200', false);
  // Preso na pergunta: o foco não vai para o que está atrás.
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement.closest('dialog')))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  await expect(botao(page, 'Emitir nota')).toBeFocused();
  // Uma nota nova entre a tela e o envio: a recusa também cabe.
  await sql("update notas set status = 'entregue', entregue_por = confirmada_por, entregue_em = now() where cliente_id = $1 and status = 'confirmada'", [bia.clienteId]);
  await sql("update notas set status = 'em_rota' where id = $1", [outras[0].notaId]);
  await botao(page, 'Emitir nota').tap();
  const nova = await pedir(context, bia, 2, { quantidade: 1 });
  await botao(page, 'Sim, emitir').tap();
  await expect(link(page, `Ver nota ${nova.numero}`)).toBeVisible();
  await expect(pergunta(page)).toHaveCount(0);
  await expect(alerta(page)).toBeInViewport();
  await foto(page, 'z2-surgiu');
  await conferir(page, 'recusa com nomes longos');
  expect((await notasDe(bia)).at(-2)).toMatchObject({ status: 'aberta', dia: await diaDaqui(1) });
});
