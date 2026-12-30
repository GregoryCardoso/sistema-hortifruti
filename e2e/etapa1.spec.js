// "Pronto quando" da Etapa 1, do primeiro pedido até a coleta marcada, só pelas telas, em 360 px, com os três perfis. O banco só é lido, para conferir a soma à parte.
const { test, expect } = require('@playwright/test');
const { voltarParaFrente } = require('./contas');
const { CATALOGO, REVISAR, PEDIDO, principal, campo, irRevisar, enviar, conferir, abrirLoja } = require('./loja');
const { estaNaTela, item, PEDIR_PARA } = require('./telas');

const COLETA = ['Coleta', '/equipe/coleta/'];
const HOJE = ['Hoje', '/equipe/hoje/'];
const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const AGUARDANDO = ['Itens aguardando', '/equipe/pedidos/aguardando/'];
const NOTAS = ['Notas', '/equipe/notas/'];
const NOTA = ['Nota', '/equipe/notas/ver/'];
const EDITAR = ['Editar item', '/equipe/notas/item/'];
const RESOLVER = ['Resolver item', '/equipe/hoje/item/'];
const PRECOS = ['Preços do dia', '/equipe/mais/precos/'];
const DO_ITEM = ['Preço do item', '/equipe/mais/precos/item/'];
const ALTERAR = ['Alterar pedido', '/cliente/pedidos/alterar/'];
const [CRIAR, DO_CLIENTE, , REVISAR_PARA] = PEDIR_PARA;
const [CAIXA, KG, MOLHO] = ['Tomate italiano, Caixa', 'Tomate italiano, Kg', 'Rúcula, Molho'];

let loja;
let contas, servidor, sql, novaPessoa;
let rui;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, novaPessoa } = loja);
  // Aqui o cliente pede para amanhã a qualquer hora. O relógio é o de verdade.
  await sql("update configuracoes set limite_dias_antes = 0, limite_hora = '23:59'");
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
test.afterEach(async () => {
  await Promise.all(outros.splice(0).map((c) => c.close()));
});
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  const page = await context.newPage();
  await page.goto(servidor.url);
  return page;
}
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const cartaoDe = (page, texto) => principal(page).getByRole('link').filter({ hasText: texto });
const linhas = (page) => page.getByRole('checkbox').evaluateAll((els) => els.map((el) => `${el.checked ? 'x' : '_'} ${el.closest('label').textContent.replace(/\s+/g, ' ').trim()}`));
async function escrever(page, { nome, unidade, quantidade, observacao }) {
  await page.getByRole('link', { name: 'Não encontrei o produto' }).tap();
  await page.getByLabel('Nome do produto').fill(nome);
  await page.getByLabel('Unidade').selectOption(unidade);
  await campo(page, nome).fill(quantidade);
  if (observacao) await page.getByLabel('Observação (opcional)').fill(observacao);
  await botao(page, 'Colocar no pedido').tap();
  await expect(page.getByText(`${nome} entrou no pedido.`)).toBeVisible();
}
// A conta à parte: os itens crus do dia, somados aqui, em milésimos inteiros.
async function somaAParte(dia) {
  const itens = await sql(
    `select i.nome, i.unidade, i.produto_unidade_id as vinculo, i.id, i.situacao, p.status as do_pedido, n.status as da_nota, (i.qtd_entregue * 1000)::int as milesimos
     from notas n, pedidos p, pedido_itens i where p.nota_id = n.id and i.pedido_id = p.id and n.data_entrega = $1`,
    [dia]
  );
  const soma = {};
  for (const i of itens) {
    if (i.situacao !== 'ok' || i.do_pedido === 'cancelado' || i.da_nota === 'cancelada' || i.milesimos === 0) continue;
    const chave = `${i.nome} ${i.unidade}`;
    soma[chave] = (soma[chave] ?? 0) + i.milesimos / 1000;
  }
  return Object.fromEntries(Object.entries(soma).map(([chave, total]) => [chave, Math.round(total * 1000) / 1000]));
}
const daTela = async (page) =>
  Object.fromEntries((await linhas(page)).filter((l) => !l.includes('Nenhum pedido')).map((l) => {
    const [, nome, quantidade, unidade] = /^[x_] (.+?) ([\d.,]+) (\S+)/.exec(l);
    return [`${nome} ${unidade}`, Number(quantidade.replace('.', '').replace(',', '.'))];
  }));

test('cinco pedidos viram uma nota; o admin resolve, põe preços, edita e confirma; a coleta mostra a soma certa, é marcada, e mostra falta e sobra quando o cliente muda', async ({ browser }) => {
  test.setTimeout(150_000);
  const ana = await novaPessoa('Ana');
  const amanha = (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + 1)::text as dia"))[0].dia;
  const dela = await celular(browser, ana);
  const pedidos = [];
  async function pedir(itens, digitado) {
    await item(dela, 'Catálogo').tap();
    await estaNaTela(dela, 'cliente', CATALOGO);
    for (const [nome, quantidade] of itens) await campo(dela, nome).fill(quantidade);
    if (digitado) await escrever(dela, digitado);
    await irRevisar(dela).tap();
    await estaNaTela(dela, 'cliente', REVISAR);
    await dela.getByLabel('Data da entrega').selectOption(amanha);
    await enviar(dela).tap();
    await estaNaTela(dela, 'cliente', PEDIDO);
    pedidos.push(new URL(dela.url()).searchParams.get('id'));
  }
  await pedir([[CAIXA, '4'], [KG, '0,125']], { nome: 'gilo', unidade: 'Caixa', quantidade: '2', observacao: 'bem verde' });
  await pedir([[CAIXA, '3']]);
  await pedir([[KG, '1,005'], [MOLHO, '5']]);
  await pedir([[CAIXA, '1']]);

  // O quinto é da equipe, com outro item escrito à mão.
  const dele = await celular(browser, rui);
  await estaNaTela(dele, 'funcionario', HOJE);
  await dele.getByRole('link', { name: 'Criar pedido para o cliente' }).tap();
  await estaNaTela(dele, 'funcionario', CRIAR);
  await cartaoDe(dele, 'Loja de Ana').tap();
  await estaNaTela(dele, 'funcionario', DO_CLIENTE);
  await campo(dele, CAIXA).fill('2');
  await campo(dele, MOLHO).fill('7');
  await escrever(dele, { nome: 'maxixe', unidade: 'Kg', quantidade: '1,5' });
  await estaNaTela(dele, 'funcionario', DO_CLIENTE);
  await irRevisar(dele).tap();
  await estaNaTela(dele, 'funcionario', REVISAR_PARA);
  await dele.getByLabel('Data da entrega').selectOption(amanha);
  await enviar(dele).tap();
  await estaNaTela(dele, 'funcionario', HOJE);
  const contagem = () => sql("select (select count(*)::int from notas) as notas, (select count(*)::int from pedidos where status = 'enviado') as pedidos");
  expect(await contagem()).toEqual([{ notas: 1, pedidos: 5 }]);

  // Antes de resolver: os dois escritos à mão ficam fora da soma.
  await item(dele, 'Coleta').tap();
  await estaNaTela(dele, 'funcionario', COLETA);
  await dele.getByLabel('Data da entrega').selectOption(amanha);
  await expect.poll(() => linhas(dele)).toEqual(['_ Rúcula 12 Molho', '_ Tomate italiano 10 Caixa (20 kg)', '_ Tomate italiano 1,13 Kg']);
  await expect(principal(dele)).toContainText('2 itens aguardando ficaram fora da soma. Veja no fim da lista.');
  await expect(dele.getByRole('region', { name: 'Itens aguardando (2)' })).toContainText('gilo, 2 CaixaLoja de AnaObservação: bem verdemaxixe, 1,5 KgLoja de Ana');
  await conferir(dele, 'coleta antes de resolver');
  await dele.screenshot({ path: test.info().outputPath('1-aguardando.png'), fullPage: true });

  // Admin: aceita um só desta vez e cadastra o outro.
  const admin = await celular(browser, contas.admin);
  await estaNaTela(admin, 'admin', PEDIDOS);
  await admin.getByRole('link', { name: '2 itens aguardando', exact: true }).tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  for (const [nome, forma] of [[/^gilo/, 'Aceitar só desta vez'], [/^maxixe/, 'Cadastrar no catálogo']]) {
    await cartaoDe(admin, nome).tap();
    await estaNaTela(admin, 'admin', RESOLVER);
    await admin.getByRole('radio', { name: forma, exact: true }).check();
    await botao(admin, 'Salvar').tap();
    await estaNaTela(admin, 'admin', AGUARDANDO);
  }
  // Os preços do dia.
  await item(admin, 'Pedidos').tap();
  await admin.getByRole('link', { name: /sem preço$/ }).tap();
  await estaNaTela(admin, 'admin', PRECOS);
  await admin.getByLabel('Preço em R$ de Rúcula, Molho', { exact: true }).fill('3');
  await admin.getByLabel('Preço em R$ de maxixe, Kg', { exact: true }).fill('8,50');
  await botao(admin, 'Salvar preços').tap();
  await admin.getByRole('dialog').getByRole('button', { name: 'Salvar', exact: true }).tap();
  await expect(admin.getByRole('dialog')).toHaveCount(0);
  await cartaoDe(admin, 'gilo').tap();
  await estaNaTela(admin, 'admin', DO_ITEM);
  await admin.getByLabel(/^Preço de 1 /).fill('40');
  await botao(admin, 'Salvar').tap();
  await estaNaTela(admin, 'admin', PRECOS);
  // Edita um item e confirma.
  await item(admin, 'Notas').tap();
  await estaNaTela(admin, 'admin', NOTAS);
  await cartaoDe(admin, 'Loja de Ana').tap();
  await estaNaTela(admin, 'admin', NOTA);
  await admin.getByRole('link', { name: `Editar item: ${CAIXA}`, exact: true }).first().tap();
  await estaNaTela(admin, 'admin', EDITAR);
  await expect(principal(admin)).toContainText('Pedido: 4');
  await campo(admin, CAIXA).fill('3');
  await admin.getByLabel('Motivo').fill('Faltou na lavoura');
  await botao(admin, 'Salvar').tap();
  await estaNaTela(admin, 'admin', NOTA);
  await botao(admin, 'Confirmar nota').tap();
  await botao(admin, 'Sim, confirmar').tap();
  await estaNaTela(admin, 'admin', NOTAS);

  // A soma, igual para os dois, conferida à parte.
  const SOMA = ['_ gilo 2 Caixa Loja de Ana Observação: bem verde', '_ maxixe 1,5 Kg', '_ Rúcula 12 Molho', '_ Tomate italiano 9 Caixa (20 kg)', '_ Tomate italiano 1,13 Kg'];
  await voltarParaFrente(dele);
  await item(admin, 'Coleta').tap();
  await estaNaTela(admin, 'admin', COLETA);
  await admin.getByLabel('Data da entrega').fill(amanha);
  const aParte = await somaAParte(amanha);
  expect(aParte).toEqual({ 'gilo Caixa': 2, 'maxixe Kg': 1.5, 'Rúcula Molho': 12, 'Tomate italiano Caixa': 9, 'Tomate italiano Kg': 1.13 });
  for (const page of [dele, admin]) {
    await expect.poll(() => linhas(page)).toEqual(SOMA);
    expect(await daTela(page)).toEqual(aParte);
    await expect(principal(page)).toContainText('Coletados: 0 de 5');
    await expect(principal(page)).not.toContainText('aguardando');
  }
  await conferir(admin, 'coleta do admin');

  // A equipe marca: o funcionário, quatro; o admin, o que falta.
  for (const nome of [/^gilo/, /^maxixe/, /^Rúcula/, /^Tomate italiano 9 Caixa/]) {
    const caixa = dele.getByRole('checkbox', { name: nome });
    await caixa.tap();
    await expect(caixa).toBeChecked();
    await expect(caixa).not.toHaveAttribute('aria-busy');
  }
  await voltarParaFrente(admin);
  await expect(principal(admin)).toContainText('Coletados: 4 de 5');
  await admin.getByRole('checkbox', { name: /^Tomate italiano 1,13 Kg/ }).tap();
  await expect(principal(admin)).toContainText('Coletados: 5 de 5');
  await voltarParaFrente(dele);
  await expect(principal(dele)).toContainText('Coletados: 5 de 5');
  await dele.screenshot({ path: test.info().outputPath('2-tudo-coletado.png'), fullPage: true });

  // Com a nota confirmada, o cliente só vê. Reaberta, ele tira o "só desta vez", cancela um pedido e faz outro.
  const verPedido = async (id) => {
    await item(dela, 'Pedidos').tap();
    await principal(dela).locator(`a[href*="${id}"]`).tap();
    await estaNaTela(dela, 'cliente', PEDIDO);
    await expect(principal(dela)).toContainText('Controle interno');
  };
  await verPedido(pedidos[0]);
  await expect(principal(dela)).toContainText('Confirmado');
  await expect(dela.getByRole('link', { name: 'Alterar pedido' })).toHaveCount(0);
  await item(admin, 'Notas').tap();
  await cartaoDe(admin, 'Loja de Ana').tap();
  await botao(admin, 'Reabrir nota').tap();
  await botao(admin, 'Sim, reabrir').tap();
  await expect(admin.getByText('Nota reaberta.')).toBeVisible();
  await voltarParaFrente(dela);
  await dela.getByRole('link', { name: 'Alterar pedido' }).tap();
  await estaNaTela(dela, 'cliente', ALTERAR);
  await botao(dela, 'Tirar gilo, Caixa').tap();
  await botao(dela, 'Salvar').tap();
  await estaNaTela(dela, 'cliente', PEDIDO);
  await expect(principal(dela).getByRole('listitem').filter({ hasText: 'gilo' })).toContainText(/Removido.*Você pediu 2\..*Motivo: Tirado pelo cliente\./);
  await expect(principal(dela)).not.toContainText(/colet/i);
  await conferir(dela, 'pedido com item tirado');
  await dela.screenshot({ path: test.info().outputPath('3-cliente-tirou.png'), fullPage: true });
  await verPedido(pedidos[1]);
  await botao(dela, 'Cancelar pedido').tap();
  await botao(dela, 'Sim, cancelar').tap();
  await expect(dela.getByText('Pedido cancelado.')).toBeVisible();
  await pedir([[MOLHO, '4']]);
  expect(await contagem()).toEqual([{ notas: 1, pedidos: 5 }]);

  await voltarParaFrente(dele);
  await expect.poll(() => linhas(dele)).toEqual([
    'x maxixe 1,5 Kg Coletado', '_ Rúcula 16 Molho Já coletado: 12. Falta: 4.', 'x Tomate italiano 6 Caixa (20 kg) Coletado: 9. Sobra: 3.', 'x Tomate italiano 1,13 Kg Coletado',
    'x gilo Caixa Coletado: 2. Nenhum pedido precisa mais. Loja de Ana Observação: bem verde',
  ]);
  expect(await daTela(dele)).toEqual(await somaAParte(amanha));
  await expect(principal(dele)).toContainText('Coletados: 3 de 4');
  await expect(dele.getByRole('region', { name: 'Não precisa mais (1)' })).toBeVisible();
  await conferir(dele, 'coleta com falta e sobra');
  await dele.screenshot({ path: test.info().outputPath('4-falta-e-sobra.png'), fullPage: true });

  // Busca o que falta e larga o que sobrou inteiro.
  const rucula = dele.getByRole('checkbox', { name: /^Rúcula/ });
  await rucula.tap();
  await expect(principal(dele)).toContainText('Coletados: 4 de 4');
  await dele.getByRole('checkbox', { name: /^gilo/ }).tap();
  await expect(dele.getByRole('region', { name: /^Não precisa mais/ })).toHaveCount(0);
  expect((await sql('select qtd_coletada::float as qtd from coletas order by 1')).map((k) => k.qtd)).toEqual([0, 1.13, 1.5, 9, 16]);
});
