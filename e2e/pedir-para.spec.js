// Fatia 1.7b: a equipe cria o pedido para o cliente, depois do horário dele. Em 360 px, com banco de verdade.
const { test, expect } = require('@playwright/test');
const { estaFora, voltarParaFrente } = require('./contas');
const { PEDIDO, LONGO, principal, alerta, mais, campo, irRevisar, enviar, conferir, abrirLoja } = require('./loja');
const { estaNaTela, item, NOTA_DO_DIA, PEDIR_PARA } = require('./telas');

const HOJE = ['Hoje', '/equipe/hoje/'];
const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const AGUARDANDO = ['Itens aguardando', '/equipe/pedidos/aguardando/'];
const NOTAS = ['Notas', '/equipe/notas/'];
const NOTA = ['Nota', '/equipe/notas/ver/'];
const [CRIAR, CATALOGO, ESCREVER, REVISAR] = PEDIR_PARA;
const CAIXA = 'Tomate italiano, Caixa';

let loja;
let contas, servidor, sql, precificar, vinculo, novaPessoa;
let rui;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, precificar, vinculo, novaPessoa } = loja);
  // O horário do cliente para hoje e para amanhã já passou, a qualquer hora que o teste rode.
  await sql("update configuracoes set limite_dias_antes = 1, limite_hora = '00:00'");
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  rui = await contas.convidar('Rui', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
});
// Um teste não pode começar em um dia e acabar no outro.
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
const diaDaqui = async (dias) => (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + $1::int)::text as dia", [dias]))[0].dia;
const diaEMes = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const cartaoDe = (page, texto) => principal(page).getByRole('link').filter({ hasText: texto });
const campoData = (page) => page.getByLabel('Data da entrega');
const duasVezes = (alvo) => alvo.evaluate((b) => [b.click(), b.click()]);
const doCliente = (pessoa) => `Pedido para Loja de ${pessoa.nome}`;
const guardado = (page, { clienteId }) => page.evaluate((id) => JSON.parse(localStorage.getItem(`rascunho:${id}`)), clienteId);
const notasDe = ({ clienteId }) => sql('select id, numero, status, data_entrega::text as dia from notas where cliente_id = $1 order by numero', [clienteId]);
const pedidosDe = ({ clienteId }) =>
  sql('select p.id, p.nota_id, a.nome as quem from pedidos p join notas n on n.id = p.nota_id join perfis a on a.id = p.criado_por where n.cliente_id = $1 order by p.criado_em', [clienteId]);

const verNotaDe = (page, loja) => page.getByRole('region', { name: loja }).getByRole('link', { name: /^Ver nota \d+$/ });
async function abrirCriar(page, papel) {
  const inicio = papel === 'admin' ? PEDIDOS : HOJE;
  await page.goto(servidor.url + inicio[1]);
  await estaNaTela(page, papel, inicio);
  await page.getByRole('link', { name: 'Criar pedido para o cliente' }).tap();
  await estaNaTela(page, papel, CRIAR);
}
async function escolher(page, papel, pessoa) {
  await page.getByLabel('Buscar cliente').fill(`loja de ${pessoa.nome}`);
  await cartaoDe(page, `Loja de ${pessoa.nome}`).tap();
  await estaNaTela(page, papel, CATALOGO);
  await expect(page.getByText(doCliente(pessoa), { exact: true })).toBeVisible();
}
async function irParaRevisar(page, papel) {
  await irRevisar(page).tap();
  await estaNaTela(page, papel, REVISAR);
  await expect(enviar(page)).toBeVisible();
}

test('do começo ao fim: funcionário pede em nota confirmada, com catálogo e escrito à mão; admin vê, resolve e confirma de novo; o cliente vê', async ({ browser }) => {
  test.setTimeout(90_000);
  const ana = await novaPessoa('Ana');
  // O preço da Ana é só dela.
  await precificar(await vinculo('Tomate italiano', 'Caixa'), '60.00', ana.clienteId);
  const hoje = await diaDaqui(0);

  // O admin faz o primeiro, para hoje, e confirma a nota.
  const { page: admin } = await celular(browser, contas.admin);
  await abrirCriar(admin, 'admin');
  await conferir(admin, 'criar pedido');
  await escolher(admin, 'admin', ana);
  await expect(principal(admin)).toContainText(/Caixa \(20 kg\) R\$\s60,00/);
  await mais(admin, CAIXA).tap();
  await irParaRevisar(admin, 'admin');
  await expect(principal(admin)).not.toContainText('só o admin pode mudar');
  await campoData(admin).selectOption(hoje);
  await enviar(admin).tap();
  await estaNaTela(admin, 'admin', PEDIDOS);
  const [{ id: notaId, numero }] = await notasDe(ana);
  const nota = String(numero).padStart(4, '0');
  await expect(admin.getByText(`Pedido criado na nota ${nota}.`)).toBeVisible();
  await expect(admin.getByRole('region', { name: 'Loja de Ana' })).toContainText(/Hoje, .+feito pela equipe1 Caixa \(20 kg\) Tomate italiano/);
  await verNotaDe(admin, 'Loja de Ana').tap();
  await estaNaTela(admin, 'admin', NOTA);
  await expect(principal(admin)).toContainText(', por Tio do Teste');
  await botao(admin, 'Confirmar nota').tap();
  await botao(admin, 'Sim, confirmar').tap();
  await estaNaTela(admin, 'admin', NOTAS);

  // O funcionário pede mais, na mesma nota.
  const { page: dele } = await celular(browser, rui);
  await abrirCriar(dele, 'funcionario');
  await escolher(dele, 'funcionario', ana);
  await campo(dele, CAIXA).fill('2');
  await conferir(dele, 'catálogo do cliente');
  await dele.getByRole('link', { name: 'Não encontrei o produto' }).tap();
  await estaNaTela(dele, 'funcionario', ESCREVER);
  await expect(dele.getByText(doCliente(ana), { exact: true })).toBeVisible();
  await conferir(dele, 'escrever para o cliente');
  // "Voltar" continua no mesmo cliente.
  await dele.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(dele, 'funcionario', CATALOGO);
  await expect(campo(dele, CAIXA)).toHaveValue('2');
  await dele.getByRole('link', { name: 'Não encontrei o produto' }).tap();
  await dele.getByLabel('Nome do produto').fill('gilo');
  await dele.getByLabel('Unidade').selectOption('Caixa');
  await botao(dele, 'Colocar no pedido').tap();
  await estaNaTela(dele, 'funcionario', CATALOGO);
  await expect(dele.getByText('gilo entrou no pedido.')).toBeVisible();
  await irParaRevisar(dele, 'funcionario');
  await expect(campoData(dele).locator('option')).toHaveCount(16);
  await expect(campoData(dele).locator('option').first()).toHaveText('Escolha a data');
  await expect(principal(dele)).toContainText('Depois de enviar, só o admin pode mudar.');
  await expect(principal(dele)).not.toContainText('Peça até');
  await enviar(dele).tap();
  await expect(dele.getByText('Escolha a data.', { exact: true })).toBeVisible();
  await expect(campoData(dele)).toBeFocused();
  await campoData(dele).selectOption(hoje);
  await conferir(dele, 'revisar para o cliente');
  await dele.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  // De quem é o pedido continua à vista no fim da página.
  await expect(dele.getByText(doCliente(ana), { exact: true })).toBeInViewport({ ratio: 0.95 });
  await duasVezes(enviar(dele));
  await estaNaTela(dele, 'funcionario', HOJE);
  await expect(dele.getByText(`Pedido criado. A nota ${nota} estava confirmada e voltou para aberta.`)).toBeVisible();
  await expect(cartaoDe(dele, 'Loja de Ana')).toHaveText(/Aberta1 pendência$/);
  expect((await pedidosDe(ana)).map((p) => [p.nota_id, p.quem])).toEqual([[notaId, 'Tio do Teste'], [notaId, 'Rui']]);

  // O admin vê em Pedidos, resolve e confirma de novo.
  await item(admin, 'Pedidos').tap();
  await estaNaTela(admin, 'admin', PEDIDOS);
  await expect(verNotaDe(admin, 'Loja de Ana')).toBeVisible();
  await admin.getByRole('link', { name: '1 item aguardando', exact: true }).tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  await cartaoDe(admin, /^gilo/).tap();
  await admin.getByRole('radio', { name: 'Recusar', exact: true }).check();
  await admin.getByLabel('Motivo').fill('Não achamos');
  await botao(admin, 'Salvar').tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  await item(admin, 'Pedidos').tap();
  await expect(admin.getByRole('region', { name: 'Loja de Ana' })).toContainText('Não atendido');
  await verNotaDe(admin, 'Loja de Ana').tap();
  await estaNaTela(admin, 'admin', NOTA);
  await expect(principal(admin)).toContainText(/Reaberta por um pedido novo, de Rui, em \d\d\/\d\d, \d\d:\d\d/);
  await conferir(admin, 'nota reaberta por um pedido');
  await botao(admin, 'Confirmar nota').tap();
  await expect(admin.getByRole('dialog')).toContainText(/Total R\$\s180,00/);
  await botao(admin, 'Sim, confirmar').tap();
  await estaNaTela(admin, 'admin', NOTAS);
  await voltarParaFrente(dele);
  await cartaoDe(dele, 'Loja de Ana').tap();
  await estaNaTela(dele, 'funcionario', NOTA_DO_DIA);
  await expect(principal(dele)).toContainText('Confirmada');

  // O cliente vê os dois, sem nome de ninguém.
  const { page: cliente } = await celular(browser, ana);
  await cliente.goto(`${servidor.url}/cliente/pedidos/`);
  await expect(cartaoDe(cliente, 'Feito por nossa equipe')).toHaveCount(2);
  await conferir(cliente, 'lista com pedido da equipe');
  await cartaoDe(cliente, 'Feito por nossa equipe').first().tap();
  await estaNaTela(cliente, 'cliente', PEDIDO);
  await expect(principal(cliente)).toContainText(/Feito por nossa equipe em \d\d\/\d\d, \d\d:\d\d/);
  await expect(principal(cliente)).not.toContainText(/Rui|Tio do Teste|Enviado em|Você (pediu|escreveu)/);
  await conferir(cliente, 'pedido da equipe');
  expect(await notasDe(ana)).toMatchObject([{ status: 'confirmada', dia: hoje }]);
});

test('funcionário pede para depois de amanhã: Hoje avisa que a nota aparece na véspera; e nota que já saiu não é mexida', async ({ browser }) => {
  const bia = await novaPessoa('Bia');
  const { page } = await celular(browser, rui);
  const pedir = async (dia) => {
    await abrirCriar(page, 'funcionario');
    await escolher(page, 'funcionario', bia);
    await mais(page, CAIXA).tap();
    await irParaRevisar(page, 'funcionario');
    await campoData(page).selectOption(dia);
    await enviar(page).tap();
    await estaNaTela(page, 'funcionario', HOJE);
  };
  const longe = await diaDaqui(14);
  await pedir(longe);
  await expect(page.getByText(new RegExp(`^Pedido criado na nota \\d+, para [^,]+, ${diaEMes(longe)}\\. Ela aparece aqui na véspera\\.$`))).toBeVisible();
  await conferir(page, 'aviso da véspera');
  await expect(cartaoDe(page, 'Loja de Bia')).toHaveCount(0);

  const amanha = await diaDaqui(1);
  await pedir(amanha);
  await sql("update notas set status = 'em_rota' where cliente_id = $1 and data_entrega = $2", [bia.clienteId, amanha]);
  await pedir(amanha);
  expect((await notasDe(bia)).map((n) => [n.dia, n.status])).toEqual([[longe, 'aberta'], [amanha, 'em_rota'], [amanha, 'aberta']]);
  await campoData(page).selectOption(amanha);
  await expect(cartaoDe(page, 'Loja de Bia')).toHaveCount(2);
});

test('dois clientes ao mesmo tempo, em duas abas: nada se mistura, continua ao fechar, e sair apaga os dois', async ({ browser }) => {
  const [caio, duda] = [await novaPessoa('Caio'), await novaPessoa('Duda')];
  const { page, context } = await celular(browser, rui);
  await abrirCriar(page, 'funcionario');
  await escolher(page, 'funcionario', caio);
  await campo(page, CAIXA).fill('3');
  await expect.poll(async () => (await guardado(page, caio))?.valor.itens[0].quantidade).toBe(3);
  await campo(page, CAIXA).fill('2,5');
  await page.getByLabel('Buscar produto').fill('tomate');
  await expect(page.getByText('Use um número inteiro, como 2.')).toBeVisible();

  const outra = await context.newPage();
  await abrirCriar(outra, 'funcionario');
  await expect(cartaoDe(outra, 'Loja de Caio')).toContainText('Pedido começado');
  await expect(cartaoDe(outra, 'Loja de Duda')).not.toContainText('Pedido começado');
  await escolher(outra, 'funcionario', duda);
  await expect(campo(outra, CAIXA)).toHaveValue('');
  await campo(outra, CAIXA).fill('7');
  await expect.poll(async () => (await guardado(outra, duda))?.valor.itens[0].quantidade).toBe(7);

  // Na primeira aba, trocar de cliente e voltar mantém o que cada um tem, inclusive o número errado.
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'funcionario', CRIAR);
  await escolher(page, 'funcionario', duda);
  await expect(campo(page, CAIXA)).toHaveValue('7');
  await expect(page.getByLabel('Buscar produto')).toHaveValue('');
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await escolher(page, 'funcionario', caio);
  await expect(campo(page, CAIXA)).toHaveValue('2,5');
  expect((await guardado(page, caio)).valor.id).not.toBe((await guardado(page, duda)).valor.id);

  // Fechar e abrir: o número que vale é o último certo.
  await outra.close();
  await page.goto(`${servidor.url}${CATALOGO[1]}?id=${caio.clienteId}`);
  await expect(campo(page, CAIXA)).toHaveValue('3');
  expect(await page.evaluate(() => localStorage.getItem('catalogo'))).toBeNull();

  await page.getByRole('link', { name: 'Conta', exact: true }).tap();
  await expect(principal(page)).toContainText('Ao sair, os pedidos que você está montando serão apagados.');
  await conferir(page, 'conta com dois rascunhos');
  await botao(page, 'Sair').tap();
  await estaFora(page);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
});

test('o que dá errado: resposta perdida, preço que mudou, cliente sem endereço e cliente desativado; o digitado fica', async ({ browser }) => {
  const edu = await novaPessoa('Edu');
  const { page } = await celular(browser, rui);
  await abrirCriar(page, 'funcionario');
  await escolher(page, 'funcionario', edu);
  await campo(page, CAIXA).fill('2');
  await irParaRevisar(page, 'funcionario');
  await campoData(page).selectOption(await diaDaqui(0));
  await page.getByLabel('Observação (opcional)').fill('Portão dos fundos');

  // O preço muda com a tela aberta.
  await precificar(await vinculo('Tomate italiano', 'Caixa'), '61.00', edu.clienteId, new Date());
  await enviar(page).tap();
  await expect(alerta(page)).toContainText('O preço mudou: Tomate italiano.');
  await expect(principal(page)).toContainText(/Preço novo: R\$\s61,00/);
  await expect(page.getByLabel('Observação (opcional)')).toHaveValue('Portão dos fundos');

  // O servidor grava, e a resposta se perde.
  servidor.antes = (req, res) => {
    if (req.method === 'POST' && req.url.endsWith('/pedidos')) res.end = () => res.destroy();
    return false;
  };
  await enviar(page).tap();
  await expect(alerta(page)).toContainText('O pedido continua salvo neste aparelho.');
  await conferir(page, 'revisar com falha');
  servidor.antes = null;
  await enviar(page).tap();
  await estaNaTela(page, 'funcionario', HOJE);
  await expect(page.getByText(/^Pedido criado na nota \d+\.$/)).toBeVisible();
  expect(await pedidosDe(edu)).toHaveLength(1);

  // Sem endereço, não dá para enviar.
  await sql('update enderecos set ativo = false where cliente_id = $1', [edu.clienteId]);
  await abrirCriar(page, 'funcionario');
  await escolher(page, 'funcionario', edu);
  await mais(page, CAIXA).tap();
  await irRevisar(page).tap();
  await expect(principal(page)).toContainText('Este cliente não tem endereço ativo.');
  await expect(enviar(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Ver cliente' })).toHaveCount(0);
  await conferir(page, 'sem endereço');

  // Desativado, some da lista, e o endereço da tela dele mostra a saída.
  await contas.ligarCliente(edu, false);
  await page.reload();
  await expect(principal(page)).toContainText('Este cliente está desativado. Reative o cadastro para pedir.');
  await conferir(page, 'cliente desativado');
  await page.getByRole('link', { name: 'Escolher outro cliente' }).tap();
  await estaNaTela(page, 'funcionario', CRIAR);
  await expect(cartaoDe(page, 'Loja de Edu')).toHaveCount(0);
});

test('nome comprido de cliente cabe em todas as telas, em 360 px e com letra a 200%', async ({ browser }) => {
  const fabio = await novaPessoa('Fábio');
  await sql('update clientes set nome = $2 where id = $1', [fabio.clienteId, `${LONGO} ${LONGO} Comércio de Alimentos`]);
  const { page } = await celular(browser, contas.admin);
  await abrirCriar(page, 'admin');
  await page.getByLabel('Buscar cliente').fill('superextra');
  await conferir(page, 'busca com nome comprido');
  await cartaoDe(page, LONGO).tap();
  await estaNaTela(page, 'admin', CATALOGO);
  await mais(page, CAIXA).tap();
  await conferir(page, 'catálogo com nome comprido');
  await irParaRevisar(page, 'admin');
  await conferir(page, 'revisar com nome comprido');
  // Com letra grande e a página rolada, a faixa deixa mais da metade da tela para o resto.
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await enviar(page).tap();
  await expect(campoData(page)).toBeFocused();
  const faixa = await page.getByText(/^Pedido para /).boundingBox();
  const campoFocado = await campoData(page).boundingBox();
  expect(faixa.height).toBeLessThan(250);
  expect(campoFocado.y).toBeGreaterThanOrEqual(faixa.y + faixa.height);
});
