// Fatia 1.7a: o dia inteiro entre cliente, admin e funcionário, e o que dá errado em "Mudar pedido" e em Hoje. Em 360 px, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS } = require('./helpers');
const { estaFora, voltarParaFrente } = require('./contas');
const { CATALOGO, REVISAR, PEDIDO, LONGO, principal, alerta, campo, enviar, revisar, conferir, conferirPergunta, abrirLoja } = require('./loja');
const { estaNaTela, item } = require('./telas');

const INICIO = ['Início', '/cliente/inicio/'];
const HOJE = ['Hoje', '/equipe/hoje/'];
const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const AGUARDANDO = ['Itens aguardando', '/equipe/pedidos/aguardando/'];
const NOTAS = ['Notas', '/equipe/notas/'];
const NOTA = ['Nota', '/equipe/notas/ver/'];
const NOTA_DO_DIA = ['Nota', '/equipe/hoje/nota/'];
const RESOLVER = ['Resolver item', '/equipe/hoje/item/'];
const MUDAR = ['Mudar pedido', '/equipe/notas/pedido/'];
const PRECOS = ['Preços do dia', '/equipe/mais/precos/'];
const CAIXA = 'Tomate italiano, Caixa';
const PEDIDO_MUDOU = 'Este pedido mudou depois que você abriu. Veja como ficou antes de salvar.';
const MUDOU_AO_CANCELAR = 'Este pedido mudou depois que você abriu. Veja como ficou antes de cancelar.';
const FECHADA = 'Só dá para mudar pedido de nota aberta. Se ela estiver confirmada, reabra antes.';
const NAO_PODE = 'Este pedido não pode ser mudado.Ver nota';

let loja;
let contas, servidor, sql, vinculo, novaPessoa, abrir;
let segundoAdmin, rui;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, vinculo, novaPessoa, abrir } = loja);
  // Aqui o cliente pede para hoje até as 23:59. O relógio é o de verdade.
  await sql("update configuracoes set limite_dias_antes = 0, limite_hora = '23:59'");
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  segundoAdmin = await contas.convidar('Segundo admin', 'admin');
  rui = await contas.convidar('Rui', 'funcionario');
  for (const pessoa of [segundoAdmin, rui]) await contas.criarPelaApi(servidor.url, pessoa);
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
async function pedirPelaApi(context, { dia = 0, quantidade = 4, ...resto } = {}) {
  const { enderecos } = await ler(context, '/opcoes-de-entrega');
  const res = await mandar(context, 'post', '/pedidos', {
    id: randomUUID(), dataEntrega: await diaDaqui(dia), enderecoId: enderecos[0].id, itens: [{ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade, precoCentavos: 7500 }], ...resto,
  });
  expect([res.status(), (await res.json()).error]).toEqual([201, undefined]);
  return (await res.json()).data.pedido;
}
const notaDe = async ({ id }) => (await sql('select nota_id from pedidos where id = $1', [id]))[0].nota_id;
async function clienteComPedido(browser, nome, opcoes) {
  const pessoa = await novaPessoa(nome);
  const dele = await celular(browser, pessoa);
  const pedido = await pedirPelaApi(dele.context, opcoes);
  return { ...dele, pessoa, pedido, notaId: await notaDe(pedido) };
}
const statusDe = async (id) => (await sql('select status from notas where id = $1', [id]))[0].status;
const passosDe = async (id) => (await sql('select status_depois, motivo, automatico, pedido_id is not null as do_pedido from nota_historico where nota_id = $1 order by feito_em, id', [id])).map((h) => [h.status_depois, h.motivo, h.automatico, h.do_pedido]);
const doBanco = async ({ id }) => (await sql('select versao, observacao, status from pedidos where id = $1', [id]))[0];
const enviados = (metodo, trecho) => servidor.pedidos.filter((p) => p.metodo === metodo && p.url.includes(trecho)).length;
// As próximas respostas a esse endereço se perdem, com o servidor já tendo gravado.
function perderResposta(metodo, trecho) {
  servidor.antes = (req, res) => {
    if (req.method === metodo && req.url.includes(trecho)) res.end = () => res.destroy();
    return false;
  };
}

const botao = (page, name) => page.getByRole('button', { name, exact: true });
const cartaoDe = (page, texto) => principal(page).getByRole('link').filter({ hasText: texto });
const secao = (page, name) => page.getByRole('region', { name });
const campoData = (page) => page.getByLabel('Data da entrega');
const observacao = (page) => page.getByLabel('Observação (opcional)');
const motivo = (page) => page.getByLabel('Motivo');
const pergunta = (page) => page.getByRole('dialog', { name: 'Cancelar este pedido?' });
const duasVezes = (alvo) => alvo.evaluate((b) => [b.click(), b.click()]);
async function abrirHoje(page, papel) {
  await page.goto(servidor.url + HOJE[1]);
  await estaNaTela(page, papel, HOJE);
  await expect(secao(page, /^Notas de /)).toBeVisible();
}
async function abrirMudar(page, notaId, { id }) {
  await page.goto(`${servidor.url}${MUDAR[1]}?nota=${notaId}&id=${id}`);
  await expect(botao(page, 'Cancelar pedido')).toBeVisible();
}
async function verPedido(page, { id }) {
  await page.goto(`${servidor.url}${PEDIDO[1]}?id=${id}`);
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(principal(page)).toContainText('Controle interno');
}
async function voltouParaNota(page, aviso) {
  await estaNaTela(page, 'admin', NOTA);
  await expect(page.getByText(aviso, { exact: true })).toBeVisible();
}
const confirmarPelaApi = async (context, notaId) => {
  const { marca } = (await ler(context, `/notas/${notaId}`)).nota;
  expect((await mandar(context, 'post', `/notas/${notaId}/confirmar`, { marca })).status()).toBe(200);
};

test('o dia inteiro, só pelas telas: cliente pede para hoje e amanhã; admin resolve, põe preço e confirma; funcionário vê; admin cancela os dois; cliente vê o motivo e pede de novo', async ({ page, context, browser }) => {
  test.setTimeout(90_000);
  const ana = await novaPessoa('Ana');
  const pedirNaTela = async (dia) => {
    await revisar(page);
    await campoData(page).selectOption(await diaDaqui(dia));
    await enviar(page).tap();
    await estaNaTela(page, 'cliente', PEDIDO);
    return { id: new URL(page.url()).searchParams.get('id') };
  };
  await abrir(page, context, ana);
  await campo(page, CAIXA).fill('4');
  await page.getByRole('link', { name: 'Não encontrei o produto' }).tap();
  await page.getByLabel('Nome do produto').fill('gilo');
  await page.getByLabel('Unidade').selectOption('Caixa');
  await campo(page, 'gilo').fill('2');
  await botao(page, 'Colocar no pedido').tap();
  await estaNaTela(page, 'cliente', CATALOGO);
  const deHoje = await pedirNaTela(0);
  await item(page, 'Catálogo').tap();
  await campo(page, CAIXA).fill('1');
  const segundo = await pedirNaTela(0);
  await item(page, 'Catálogo').tap();
  await campo(page, CAIXA).fill('3');
  await pedirNaTela(1);
  const notaId = await notaDe(deHoje);
  expect(await notaDe(segundo)).toBe(notaId);

  const { page: admin } = await celular(browser, contas.admin);
  await admin.goto(servidor.url);
  await estaNaTela(admin, 'admin', PEDIDOS);
  const daAna = secao(admin, 'Loja de Ana');
  await expect(daAna.getByRole('heading', { level: 3 })).toHaveText([/^Hoje, /, /^Amanhã, /]);
  await expect(daAna.getByRole('heading', { level: 4 })).toHaveCount(3);
  await expect(principal(admin)).not.toContainText('R$');
  await item(admin, 'Notas').tap();
  await expect(cartaoDe(admin, 'Loja de Ana').filter({ hasText: '375,00' })).toHaveText(/Total até agora R\$\s375,00Aberta1 pendência$/);
  await item(admin, 'Pedidos').tap();
  await admin.getByRole('link', { name: '1 item aguardando', exact: true }).tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  await cartaoDe(admin, /^gilo, 2 Caixa/).tap();
  await estaNaTela(admin, 'admin', RESOLVER);
  await admin.getByRole('radio', { name: 'Aceitar só desta vez' }).check();
  await botao(admin, 'Salvar').tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  await expect(principal(admin)).toContainText('Nenhum item aguardando.');
  await admin.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(admin, 'admin', PEDIDOS);
  await expect(daAna).toContainText('Só desta vez');
  await expect(admin.getByRole('link', { name: /aguardando$/ })).toHaveCount(0);
  await admin.getByRole('link', { name: '1 item sem preço', exact: true }).tap();
  await estaNaTela(admin, 'admin', PRECOS);
  await cartaoDe(admin, 'gilo').tap();
  await admin.getByLabel(/^Preço de 1 /).fill('10');
  await botao(admin, 'Salvar').tap();
  await estaNaTela(admin, 'admin', PRECOS);
  await item(admin, 'Pedidos').tap();
  await estaNaTela(admin, 'admin', PEDIDOS);
  await expect(daAna).toBeVisible();
  await expect(admin.getByRole('link', { name: /sem preço$/ })).toHaveCount(0);
  await daAna.getByRole('link', { name: /^Ver nota/ }).first().tap();
  await estaNaTela(admin, 'admin', NOTA);
  await botao(admin, 'Confirmar nota').tap();
  await botao(admin, 'Sim, confirmar').tap();
  await estaNaTela(admin, 'admin', NOTAS);

  const { page: dele, context: doRui } = await celular(browser, rui);
  await abrirHoje(dele, 'funcionario');
  await expect(cartaoDe(dele, 'Loja de Ana')).toHaveText(/Total R\$\s395,00Confirmada$/);
  await cartaoDe(dele, 'Loja de Ana').tap();
  await estaNaTela(dele, 'funcionario', NOTA_DO_DIA);
  await expect(principal(dele)).toContainText('Total R$ 395,00');
  await expect(principal(dele).locator('a, button, input, select')).toHaveCount(0);
  await expect(principal(dele)).not.toContainText(/por Ana|Tio do Teste|Histórico/);
  await dele.goBack();
  await estaNaTela(dele, 'funcionario', HOJE);
  await campoData(dele).selectOption(await diaDaqui(1));
  await expect(cartaoDe(dele, 'Loja de Ana')).toHaveText(/Total R\$\s225,00Aberta$/);
  // A resposta que chega ao celular dele não traz o que a tela não mostra.
  const recebido = JSON.stringify([await ler(doRui, '/painel'), await ler(doRui, `/painel/notas/${notaId}`)]);
  expect(recebido).not.toContain(ana.telefone);
  expect(recebido).not.toMatch(/telefone|documento|Tio do Teste|criadoPor/);

  // Confirmada, só a de amanhã continua em Pedidos.
  await item(admin, 'Pedidos').tap();
  await expect(daAna.getByRole('heading', { level: 3 })).toHaveText([/^Amanhã, /]);
  await item(admin, 'Notas').tap();
  await estaNaTela(admin, 'admin', NOTAS);
  await cartaoDe(admin, 'Loja de Ana').filter({ hasText: 'Confirmada' }).tap();
  await expect(admin.getByRole('link', { name: /^Mudar pedido/ })).toHaveCount(0);
  await botao(admin, 'Reabrir nota').tap();
  await botao(admin, 'Sim, reabrir').tap();
  await expect(admin.getByRole('link', { name: /^Mudar pedido/ })).toHaveCount(2);
  await admin.getByRole('link', { name: /^Mudar pedido/ }).first().tap();
  await estaNaTela(admin, 'admin', MUDAR);
  await expect(principal(admin)).toContainText('Loja de Ana');
  await motivo(admin).fill('Acabou na lavoura');
  await botao(admin, 'Cancelar pedido').tap();
  await expect(pergunta(admin)).toContainText('Os outros pedidos desta nota continuam.');
  await expect(botao(admin, 'Voltar')).toBeFocused();
  await botao(admin, 'Sim, cancelar').tap();
  await voltouParaNota(admin, 'Pedido cancelado.');
  await verPedido(page, deHoje);
  await expect(principal(page)).toContainText('CanceladoMotivo: Acabou na lavoura.');
  await verPedido(page, segundo);
  await expect(principal(page)).not.toContainText('Acabou na lavoura');

  // O segundo está aberto no celular do cliente quando o admin cancela.
  await expect(botao(page, 'Cancelar pedido')).toBeVisible();
  await admin.getByRole('link', { name: /^Mudar pedido/ }).tap();
  await motivo(admin).fill('Choveu muito');
  await botao(admin, 'Cancelar pedido').tap();
  await expect(pergunta(admin)).toContainText('É o único pedido: a nota também será cancelada.');
  await botao(admin, 'Sim, cancelar').tap();
  await voltouParaNota(admin, 'Pedido cancelado.');
  await expect(principal(admin)).toContainText(/^CanceladaNota \d+Motivo: Todos os pedidos foram cancelados\./);
  await expect(principal(admin).locator('a, button')).toHaveCount(0);
  await voltarParaFrente(page);
  await expect(principal(page)).toContainText('CanceladoMotivo: Choveu muito.');
  await expect(page.getByRole('link', { name: 'Alterar pedido' })).toHaveCount(0);
  await expect(botao(page, 'Cancelar pedido')).toHaveCount(0);
  await expect(principal(page)).not.toContainText(/Tio do Teste|Todos os pedidos foram/);
  await conferir(page, 'pedido cancelado com a tela aberta');
  await voltarParaFrente(dele);
  await campoData(dele).selectOption({ index: 0 });
  await expect(cartaoDe(dele, 'Loja de Ana')).toHaveText(/Total R\$\s0,00Cancelada$/);

  // Início só tem a de amanhã; a lista mostra os dois cancelados; e o pedido novo nasce em outra nota.
  await item(page, 'Início').tap();
  await expect(secao(page, 'Próxima entrega')).toContainText(/1 pedidoTotal R\$\s225,00/);
  await expect(secao(page, 'Próxima entrega').getByRole('listitem')).toHaveCount(1);
  await item(page, 'Pedidos').tap();
  await expect(cartaoDe(page, /Cancelado$/)).toHaveCount(2);
  await item(page, 'Catálogo').tap();
  await campo(page, CAIXA).fill('2');
  const novo = await pedirNaTela(0);
  expect(await notaDe(novo)).not.toBe(notaId);
  await item(admin, 'Pedidos').tap();
  await estaNaTela(admin, 'admin', PEDIDOS);
  await expect(daAna.getByRole('heading', { level: 3 })).toHaveText([/^Hoje, /, /^Amanhã, /]);
  await expect(daAna.getByRole('heading', { level: 4 })).toHaveCount(2);
  await item(admin, 'Notas').tap();
  // Pedidos também tem uma data.
  await estaNaTela(admin, 'admin', NOTAS);
  await campoData(admin).fill(await diaDaqui(0));
  await expect(cartaoDe(admin, 'Loja de Ana')).toHaveCount(2);
  await expect(cartaoDe(admin, 'Loja de Ana').filter({ hasText: /Aberta$/ })).toHaveCount(1);
  await expect(cartaoDe(admin, 'Loja de Ana').filter({ hasText: /Cancelada$/ })).toHaveCount(1);
  expect(await passosDe(notaId)).toEqual([
    ['aberta', null, false, false], ['confirmada', null, false, false], ['aberta', null, false, false], ['aberta', 'Acabou na lavoura', false, true], ['aberta', 'Choveu muito', false, true],
    ['cancelada', 'Todos os pedidos foram cancelados.', true, false],
  ]);
});

test('cliente com o único pedido cancelado: a tela de alterar aberta avisa, Início fica vazio e "Repetir" não envia sozinho', async ({ browser }) => {
  const { page, context, pessoa, pedido, notaId } = await clienteComPedido(browser, 'Bento');
  const { context: doAdmin } = await celular(browser, contas.admin);
  await page.goto(`${servidor.url}/cliente/pedidos/alterar/?pedido=${pedido.id}`);
  await campo(page, CAIXA).fill('2');
  expect((await mandar(doAdmin, 'post', `/notas/pedidos/${pedido.id}/cancelar`, { versao: 1, motivo: 'Faltou' })).status()).toBe(200);
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toBeVisible();
  await expect(alerta(page)).not.toContainText(/Algo deu errado|Tio/);
  await conferir(page, 'alterar o que o admin cancelou');
  expect(await doBanco(pedido)).toEqual({ versao: 1, observacao: null, status: 'cancelado' });
  await item(page, 'Início').tap();
  await expect(secao(page, 'Próxima entrega')).toHaveText('Próxima entregaNenhuma entrega marcada.');
  // Repete o último que não foi cancelado. Sem nenhum, não há o que repetir.
  await expect(botao(page, 'Repetir último pedido')).toHaveCount(0);
  const outro = await pedirPelaApi(context, { quantidade: 5 });
  expect(await notaDe(outro)).not.toBe(notaId);
  await page.reload();
  await botao(page, 'Repetir último pedido').tap();
  await estaNaTela(page, 'cliente', REVISAR);
  await expect(campo(page, CAIXA)).toHaveValue('5');
  expect(await sql('select count(*)::int as n from pedidos p join notas n on n.id = p.nota_id where n.cliente_id = $1', [pessoa.clienteId])).toEqual([{ n: 2 }]);
});

test('resposta perdida ao salvar e ao cancelar: repetir não grava de novo; quem sai antes da resposta fica sabendo', async ({ browser }) => {
  const { context: cliente, pedido, notaId } = await clienteComPedido(browser, 'Caio');
  await pedirPelaApi(cliente, { quantidade: 1 });
  const { page } = await celular(browser, contas.admin);
  await abrirMudar(page, notaId, pedido);
  await observacao(page).fill('Nos fundos');
  perderResposta('PUT', '/api/notas/pedidos/');
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(PEDIDO_MUDOU);
  await motivo(page).fill('Guardado');
  await botao(page, 'Ver como ficou').first().tap();
  await expect(observacao(page)).toHaveValue('Nos fundos');
  await expect(motivo(page)).toHaveValue('Guardado');
  await botao(page, 'Salvar').tap();
  await voltouParaNota(page, 'Pedido salvo.');
  expect([await doBanco(pedido), await sql('select 1 from pedido_versoes where pedido_id = $1', [pedido.id])]).toMatchObject([{ versao: 2, observacao: 'Nos fundos' }, { length: 1 }]);

  await abrirMudar(page, notaId, pedido);
  await motivo(page).fill('Acabou');
  await botao(page, 'Cancelar pedido').tap();
  perderResposta('POST', '/cancelar');
  await botao(page, 'Sim, cancelar').tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  await conferirPergunta(page, 'cancelar sem resposta');
  servidor.antes = null;
  await botao(page, 'Sim, cancelar').tap();
  await voltouParaNota(page, 'Pedido cancelado.');
  expect(await passosDe(notaId)).toEqual([['aberta', null, false, false], ['aberta', 'Acabou', false, true]]);

  // Sai com o cancelamento a caminho: não é puxado de volta.
  await page.getByRole('link', { name: /^Mudar pedido/ }).tap();
  await estaNaTela(page, 'admin', MUDAR);
  await motivo(page).fill('Acabou também');
  await botao(page, 'Cancelar pedido').tap();
  let soltar;
  servidor.antes = (req, res) => {
    if (req.method !== 'POST') return false;
    soltar = () => servidor.responder(req, res);
    return true;
  };
  await botao(page, 'Sim, cancelar').tap();
  await expect.poll(() => typeof soltar).toBe('function');
  // Com a pergunta aberta, o resto da página não responde ao toque: a saída é o voltar do navegador, sem recarregar.
  await page.evaluate(() => history.back());
  await estaNaTela(page, 'admin', NOTA);
  soltar();
  await expect(page.getByText('O pedido foi cancelado.', { exact: true })).toBeVisible();
  await expect(principal(page)).toContainText(/^Cancelada/);
  await estaNaTela(page, 'admin', NOTA);
  expect(await statusDe(notaId)).toBe('cancelada');
});

test('sessão encerrada com "Mudar pedido" aberto: vai para Entrar e nada é gravado', async ({ browser }) => {
  const { pedido, notaId } = await clienteComPedido(browser, 'Davi');
  const { page, context } = await celular(browser, segundoAdmin);
  const encerrar = () => sql('delete from sessoes where perfil_id = (select id from perfis where telefone = $1)', [segundoAdmin.telefone]);
  await abrirMudar(page, notaId, pedido);
  await observacao(page).fill('Nos fundos');
  await encerrar();
  await botao(page, 'Salvar').tap();
  await estaFora(page);
  await contas.entrarPelaApi(context, servidor.url, segundoAdmin);
  await abrirMudar(page, notaId, pedido);
  await motivo(page).fill('Acabou');
  await botao(page, 'Cancelar pedido').tap();
  await encerrar();
  await botao(page, 'Sim, cancelar').tap();
  await estaFora(page);
  expect(await doBanco(pedido)).toEqual({ versao: 1, observacao: null, status: 'enviado' });
  expect(await passosDe(notaId)).toEqual([['aberta', null, false, false]]);
});

test('dois admins: observação mudada pelo outro, pedido cancelado pelo outro com outro motivo, e nota confirmada ou cancelada com a tela aberta', async ({ browser }) => {
  const { page: cliente, context: doCliente, pedido, notaId } = await clienteComPedido(browser, 'Enzo');
  const { page } = await celular(browser, contas.admin);
  const { context: doOutro } = await celular(browser, segundoAdmin);

  // Cancelar com a versão velha: a pergunta avisa, e só depois de ver como ficou vale.
  await abrirMudar(page, notaId, pedido);
  await motivo(page).fill('Acabou');
  expect((await mandar(doOutro, 'put', `/notas/pedidos/${pedido.id}`, { versao: 1, observacao: 'Cliente precisa muito' })).status()).toBe(200);
  await voltarParaFrente(page);
  await expect(observacao(page)).toHaveValue('');
  await botao(page, 'Cancelar pedido').tap();
  await botao(page, 'Sim, cancelar').tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(MUDOU_AO_CANCELAR);
  await botao(page, 'Voltar').tap();
  await expect(pergunta(page)).toHaveCount(0);
  // Fechada a pergunta, o botão continua explicado.
  await expect(principal(page).getByRole('paragraph').filter({ hasText: MUDOU_AO_CANCELAR })).toBeVisible();
  await conferir(page, 'cancelar o que mudou');
  await botao(page, 'Ver como ficou').tap();
  await expect(observacao(page)).toHaveValue('Cliente precisa muito');
  await expect(motivo(page)).toHaveValue('Acabou');
  expect((await doBanco(pedido)).status).toBe('enviado');

  // O outro confirma: a pergunta e o formulário dizem por que não dá.
  await confirmarPelaApi(doOutro, notaId);
  await botao(page, 'Cancelar pedido').tap();
  await botao(page, 'Sim, cancelar').tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(FECHADA);
  await conferirPergunta(page, 'nota confirmada pelo outro');
  await botao(page, 'Voltar').tap();
  await observacao(page).fill('Outra coisa');
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(FECHADA);
  await expect(observacao(page)).toHaveValue('Outra coisa');
  await conferir(page, 'salvar em nota confirmada pelo outro');
  expect(await doBanco(pedido)).toEqual({ versao: 2, observacao: 'Cliente precisa muito', status: 'enviado' });
  await page.reload();
  await expect(principal(page)).toHaveText(NAO_PODE);
  await page.getByRole('link', { name: 'Ver nota' }).tap();
  await estaNaTela(page, 'admin', NOTA);

  // Os dois cancelam: vale o motivo do primeiro, um registro só, e o cliente vê esse.
  expect((await mandar(doOutro, 'post', `/notas/${notaId}/reabrir`, {})).status()).toBe(200);
  await pedirPelaApi(doCliente, { quantidade: 1 });
  await abrirMudar(page, notaId, pedido);
  await motivo(page).fill('Motivo do segundo');
  await botao(page, 'Cancelar pedido').tap();
  expect((await mandar(doOutro, 'post', `/notas/pedidos/${pedido.id}/cancelar`, { versao: 2, motivo: 'Motivo do primeiro' })).status()).toBe(200);
  await botao(page, 'Sim, cancelar').tap();
  await voltouParaNota(page, 'Pedido cancelado.');
  await expect(principal(page)).toContainText(/Pedido cancelado por Segundo admin em .+Motivo: Motivo do primeiro\./);
  await expect(principal(page)).not.toContainText('Motivo do segundo');
  await verPedido(cliente, pedido);
  await expect(principal(cliente)).toContainText('CanceladoMotivo: Motivo do primeiro.');
  await expect(principal(cliente)).not.toContainText('Segundo admin');

  // A nota inteira cancelada pelo outro, com a tela aberta.
  const [{ id }] = await sql("select id from pedidos where nota_id = $1 and status = 'enviado'", [notaId]);
  await abrirMudar(page, notaId, { id });
  const { marca } = (await ler(doOutro, `/notas/${notaId}`)).nota;
  expect((await mandar(doOutro, 'post', `/notas/${notaId}/cancelar`, { marca, motivo: 'Choveu' })).status()).toBe(200);
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toBeVisible();
  await page.reload();
  await expect(principal(page)).toHaveText(NAO_PODE);
});

test('motivo enorme é cortado em 200, só espaços não vale, e o texto com marcação aparece como texto para o cliente', async ({ browser }) => {
  const { page: cliente, context: doCliente, pedido, notaId } = await clienteComPedido(browser, 'Fábio');
  const { page } = await celular(browser, contas.admin);
  await abrirMudar(page, notaId, pedido);
  await motivo(page).fill('   ');
  await botao(page, 'Cancelar pedido').tap();
  await expect(motivo(page)).toBeFocused();
  await expect(motivo(page)).toHaveAccessibleDescription(/Preencha este campo\./);
  await expect(pergunta(page)).toHaveCount(0);
  await motivo(page).fill('');
  await motivo(page).pressSequentially(`${LONGO}${'y'.repeat(200)}`);
  expect((await motivo(page).inputValue()).length).toBe(200);
  await conferir(page, 'motivo enorme');
  await botao(page, 'Cancelar pedido').tap();
  await botao(page, 'Sim, cancelar').tap();
  await voltouParaNota(page, 'Pedido cancelado.');
  await conferir(page, 'nota com motivo enorme');
  await verPedido(cliente, pedido);
  await conferir(cliente, 'cliente com motivo enorme');

  const outro = await pedirPelaApi(doCliente);
  await abrirMudar(page, await notaDe(outro), outro);
  await motivo(page).fill('<img src=x onerror=alert(1)> & "fim"');
  await botao(page, 'Cancelar pedido').tap();
  await botao(page, 'Sim, cancelar').tap();
  await voltouParaNota(page, 'Pedido cancelado.');
  await verPedido(cliente, outro);
  await expect(principal(cliente)).toContainText('Motivo: <img src=x onerror=alert(1)> & "fim".');
  await expect(principal(cliente).locator('img')).toHaveCount(0);
});

test('Pedidos: trocar de data depressa fica com a última, campo apagado mostra todas, dia vazio, endereço com data errada e o voltar do navegador', async ({ browser }) => {
  await clienteComPedido(browser, 'Gael', { dia: 5, quantidade: 1 });
  await clienteComPedido(browser, 'Hugo', { dia: 6, quantidade: 2 });
  const { page, context } = await celular(browser, contas.admin);
  // `data` no endereço não é usada: nem a certa, nem a errada, derruba a tela.
  for (const consulta of ['?data=2026-02-30', '?data=abc', '?data=', `?data=${await diaDaqui(5)}`]) {
    await page.goto(`${servidor.url}${PEDIDOS[1]}${consulta}`);
    await estaNaTela(page, 'admin', PEDIDOS);
    await expect(campoData(page)).toHaveValue('');
    await expect(secao(page, 'Loja de Gael')).toBeVisible();
    await expect(secao(page, 'Loja de Hugo')).toBeVisible();
  }
  const [cinco, seis] = [await diaDaqui(5), await diaDaqui(6)];
  // A resposta da primeira data chega depois da segunda.
  let soltar;
  servidor.antes = (req, res) => {
    if (!req.url.endsWith(`/painel/pedidos?data=${cinco}`)) return false;
    soltar = () => !res.destroyed && servidor.responder(req, res);
    return true;
  };
  await campoData(page).fill(cinco);
  await expect.poll(() => typeof soltar).toBe('function');
  await campoData(page).fill(seis);
  await expect(secao(page, 'Loja de Hugo')).toContainText(diaEMes(seis));
  await expect(principal(page)).not.toContainText('Loja de Gael');
  soltar();
  servidor.antes = null;
  await item(page, 'Mais').tap();
  await item(page, 'Pedidos').tap();
  await expect(campoData(page)).toHaveValue(seis);
  await expect(principal(page)).toContainText('Loja de Hugo');
  await expect(principal(page)).not.toContainText('Loja de Gael');

  await secao(page, 'Loja de Hugo').getByRole('link', { name: /^Ver nota/ }).tap();
  await estaNaTela(page, 'admin', NOTA);
  await page.getByRole('link', { name: /^Mudar pedido/ }).tap();
  await estaNaTela(page, 'admin', MUDAR);
  await page.goBack();
  await estaNaTela(page, 'admin', NOTA);
  await page.goBack();
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(campoData(page)).toHaveValue(seis);
  await campoData(page).fill('');
  await expect(secao(page, 'Loja de Gael')).toBeVisible();
  await expect(secao(page, 'Loja de Hugo')).toBeVisible();
  const vazio = await diaDaqui(200);
  await campoData(page).fill(vazio);
  await expect(principal(page)).toContainText('Nenhum pedido pendente para este dia.');
  await conferir(page, 'dia vazio');
  // Data impossível, pela API: recusada, e a tela continua como estava.
  expect((await context.request.get(`${servidor.url}/api/painel/pedidos?data=2026-02-30`)).status()).toBe(400);
});

test('muitas notas, com nomes longos e em todas as situações: vêm todas, cabem em 360 px e a 200%, e abrir a última responde', async ({ browser }) => {
  const { pessoa } = await clienteComPedido(browser, 'Zeca');
  await sql("insert into enderecos (cliente_id, descricao) select $1, 'Rua ' || g || ' ' || $2 from generate_series(1, 150) g", [pessoa.clienteId, LONGO]);
  await sql('update clientes set nome = $2 where id = $1', [pessoa.clienteId, `Loja de Zeca ${LONGO}`]);
  const dia = await diaDaqui(1);
  await sql(
    `insert into notas (cliente_id, endereco_id, data_entrega, status, motivo_cancelamento)
     select $1, e.id, $2, (array['aberta', 'confirmada', 'em_rota', 'cancelada']::status_nota[])[1 + (row_number() over ()) % 4], case when (row_number() over ()) % 4 = 3 then 'x' end
     from enderecos e where e.cliente_id = $1 and e.descricao like 'Rua % %' and e.descricao like $3`,
    [pessoa.clienteId, dia, `%${LONGO}`]
  );
  // As do admin, com 60 clientes, estão em pedidos-pendentes.spec.js.
  const { page } = await celular(browser, rui);
  await abrirHoje(page, 'funcionario');
  await campoData(page).selectOption(dia);
  const notas = secao(page, new RegExp(`^Notas de .+, ${diaEMes(dia)} `));
  const { n } = (await sql('select count(*)::int as n from notas where data_entrega = $1', [dia]))[0];
  await expect(notas.getByRole('link')).toHaveCount(n);
  expect(n).toBeGreaterThanOrEqual(150);
  await expect(notas.getByRole('heading')).toContainText(`(${n})`);
  await expect(notas.getByRole('link').last()).toContainText('Cancelada');
  await conferir(page, 'muitas notas');
  await notas.getByRole('link').last().tap();
  await estaNaTela(page, 'funcionario', NOTA_DO_DIA);
});

test('cliente e funcionário não abrem as telas novas do admin, o cliente não abre as da equipe, e sem login vai para Entrar', async ({ browser }) => {
  const dono = await clienteComPedido(browser, 'Igor', { dia: 1 });
  const doRui = await celular(browser, rui);
  const mudar = `${MUDAR[1]}?nota=${dono.notaId}&id=${dono.pedido.id}`;
  const daEquipe = `${NOTA_DO_DIA[1]}?id=${dono.notaId}`;
  for (const [{ page }, papel, inicio, caminhos] of [[dono, 'cliente', INICIO, [mudar, daEquipe, HOJE[1]]], [doRui, 'funcionario', HOJE, [mudar, `${NOTA[1]}?id=${dono.notaId}`]]]) {
    for (const caminho of caminhos) {
      await page.goto(servidor.url + caminho);
      await estaNaTela(page, papel, inicio);
    }
  }
  // O admin tem a Nota com as ações: a do funcionário não é dele.
  const { page: admin } = await celular(browser, contas.admin);
  await admin.goto(servidor.url + daEquipe);
  await estaNaTela(admin, 'admin', PEDIDOS);
  await doRui.context.clearCookies();
  await doRui.page.goto(servidor.url + daEquipe);
  await expect(doRui.page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  // Amanhã ela sai da janela do funcionário com a tela aberta.
  await contas.entrarPelaApi(doRui.context, servidor.url, rui);
  await doRui.page.goto(servidor.url + daEquipe);
  await expect(principal(doRui.page)).toContainText('Loja de Igor');
  await sql('update notas set data_entrega = $1 where id = $2', [await diaDaqui(2), dono.notaId]);
  await voltarParaFrente(doRui.page);
  await expect(principal(doRui.page)).toHaveText('Nota não encontrada.Voltar para Hoje');
});

test('só pelo teclado: o foco aparece, chega ao motivo e à pergunta, Escape fecha e devolve o foco', async ({ browser }) => {
  const { pedido, notaId } = await clienteComPedido(browser, 'Joana');
  const { page } = await celular(browser, contas.admin);
  await abrirMudar(page, notaId, pedido);
  await observacao(page).focus();
  const ordem = [];
  for (let i = 0; i < 4; i += 1) {
    const [nome, visivel] = await page.evaluate(() => {
      const el = document.activeElement;
      const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(el);
      return [el.getAttribute('name') ?? el.innerText, (outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2) || boxShadow !== 'none'];
    });
    ordem.push(nome);
    expect([nome, visivel]).toEqual([nome, true]);
    await page.keyboard.press('Tab');
  }
  expect(ordem).toEqual(['observacao', 'Salvar', 'motivo', 'Cancelar pedido']);
  await motivo(page).fill('Acabou');
  await botao(page, 'Cancelar pedido').focus();
  await page.keyboard.press('Enter');
  await expect(botao(page, 'Voltar')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(pergunta(page)).toHaveCount(0);
  await expect(botao(page, 'Cancelar pedido')).toBeFocused();
  expect(enviados('POST', `/notas/pedidos/${pedido.id}`)).toBe(0);
  await botao(page, 'Cancelar pedido').press('Enter');
  await duasVezes(botao(page, 'Sim, cancelar'));
  await voltouParaNota(page, 'Pedido cancelado.');
  expect(enviados('POST', `/notas/pedidos/${pedido.id}`)).toBe(1);
});
