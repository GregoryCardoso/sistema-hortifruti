// Etapas 2.2 e 2.3: receber parte e com sobra, usar o crédito, ver tudo na nota e no Início do cliente, e estornar. Com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { principal, conferir, conferirPergunta, abrirLoja } = require('./loja');
const { estaNaTela } = require('./telas');

const RECEBER = ['Receber', '/equipe/receber/'];
let loja;
let contas, servidor, sql, vinculo, novaPessoa;
let rui;
let ana;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, vinculo, novaPessoa } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  rui = await contas.convidar('Rui', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
  ana = await novaPessoa('Ana');
});
const outros = [];
test.afterEach(() => Promise.all(outros.splice(0).map((c) => c.close())));
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return context.newPage();
}
async function entregue(reais, dia) {
  const [{ id, numero }] = await sql(
    `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_em, entregue_por)
     select $1, e.id, (now() at time zone 'America/Sao_Paulo')::date + $2::int, 'entregue', now(), p.id from enderecos e, perfis p where e.cliente_id = $1 and p.telefone = $3 limit 1 returning id, numero::int`,
    [ana.clienteId, dia, rui.telefone]
  );
  const pedido = randomUUID();
  await sql('insert into pedidos (id, nota_id, criado_por) select $1, $2, id from perfis where telefone = $3', [pedido, id, ana.telefone]);
  await sql("insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario) values ($1, $2, 'Tomate italiano', 'Caixa', 1, 1, $3)", [pedido, await vinculo('Tomate italiano', 'Caixa'), reais]);
  return `Nota ${String(numero).padStart(4, '0')}`;
}
const botao = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const naPergunta = (page, name) => page.getByRole('dialog').getByRole('button', { name, exact: true });

test('o dinheiro do começo ao fim: parcial pelo funcionário, sobra, crédito, cliente e estorno pelo admin', async ({ browser }) => {
  test.slow();
  const [velha, nova] = [await entregue(300, -40), await entregue(190, -1)];
  const page = await celular(browser, rui);
  await page.goto(servidor.url + RECEBER[1]);
  await conferir(page);
  await page.getByRole('link', { name: /Loja de Ana/ }).tap();
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  await expect(principal(page)).not.toContainText('Crédito');
  await botao(page, 'Marcar todas').tap();
  const antes = await botao(page, /^Usar R/).boundingBox();
  await page.getByLabel('Valor recebido, em R$').fill('450');
  await expect(principal(page)).toContainText(/Paga R\$\s150,00\. Falta R\$\s40,00\./);
  expect((await botao(page, /^Usar R/).boundingBox()).y).toBe(antes.y);
  await page.getByRole('radio', { name: 'Dinheiro' }).check();
  await conferir(page);
  await botao(page, 'Lançar pagamento').tap();
  await conferirPergunta(page);
  // A resposta se perde: o segundo envio não lança outro.
  await page.route('**/api/pagamentos', async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await naPergunta(page, 'Lançar').tap();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('não vai lançar duas vezes');
  await naPergunta(page, 'Lançar').tap();
  await estaNaTela(page, 'funcionario', RECEBER);
  await expect(page.getByText(/^Recebido R\$\s450,00 de Loja de Ana\.$/)).toBeVisible();
  expect(await sql('select 1 from pagamentos')).toHaveLength(1);
  await page.getByRole('link', { name: 'Ver recebidos' }).tap();
  await expect(principal(page)).toContainText('Só o que você recebeu.');
  await expect(principal(page)).toContainText(/Loja de Ana\s*R\$\s450,00/);
  await conferir(page);

  // O admin recebe R$ 100,00 nos R$ 40,00 que faltam: sobram R$ 60,00, usados em outra nota.
  const admin = await celular(browser, contas.admin);
  await admin.goto(`${servidor.url}/equipe/mais/`);
  await admin.getByRole('link', { name: 'Receber', exact: true }).tap();
  await admin.getByRole('link', { name: /Loja de Ana/ }).tap();
  await expect(admin.getByRole('checkbox')).toBeChecked();
  await admin.getByLabel('Valor recebido, em R$').fill('100');
  await admin.getByRole('radio', { name: 'Pix' }).check();
  await botao(admin, 'Lançar pagamento').tap();
  await expect(admin.getByRole('dialog')).toContainText(/Sobram R\$\s60,00 de crédito\./);
  await naPergunta(admin, 'Lançar').tap();
  await expect(principal(admin)).toContainText('Sem nota em aberto');
  const terceira = await entregue(80, 0);
  await admin.reload();
  await admin.getByRole('link', { name: /Loja de Ana/ }).tap();
  await admin.getByRole('link', { name: 'Usar crédito' }).tap();
  await expect(admin.getByRole('checkbox')).toBeChecked();
  await conferir(admin);
  await botao(admin, /^Usar R\$\s60,00 de crédito/).tap();
  await naPergunta(admin, 'Usar crédito').tap();
  await expect(admin.getByText(/^Crédito usado em Loja de Ana: R\$\s60,00\.$/)).toBeVisible();

  const cliente = await celular(browser, ana);
  await cliente.goto(`${servidor.url}/cliente/inicio/`);
  await expect(cliente.getByRole('region', { name: 'Pagamentos' })).toContainText(/Em aberto R\$\s20,00/);
  await conferir(cliente);

  // Estornar o de R$ 100,00 reabre as duas notas em que ele entrou.
  await admin.getByRole('link', { name: 'Ver recebidos' }).tap();
  await admin.getByRole('link', { name: /R\$\s100,00/ }).tap();
  await expect(principal(admin)).toContainText(terceira);
  await conferir(admin);
  await admin.getByRole('link', { name: 'Estornar pagamento' }).tap();
  await expect(principal(admin)).toContainText(new RegExp(`${nova}: R\\$\\s40,00\\s*${terceira}, do crédito: R\\$\\s60,00`));
  await admin.getByRole('radio', { name: 'O dinheiro não caiu' }).check();
  await conferir(admin);
  await botao(admin, 'Estornar pagamento').tap();
  await expect(admin.getByText('Pagamento estornado.')).toBeVisible();
  await expect(principal(admin)).toContainText('Motivo: O dinheiro não caiu');
  await admin.getByRole('link', { name: `Ver ${nova}` }).tap();
  const pagamento = admin.getByRole('region', { name: 'Pagamento' });
  await expect(pagamento).toContainText(/Parcial\s*Pago R\$\s150,00\s*Falta R\$\s40,00/);
  await expect(pagamento).toContainText('Estornado em');
  await conferir(admin);
  await pagamento.getByRole('link', { name: 'Receber', exact: true }).tap();
  await expect(admin.getByRole('checkbox', { name: new RegExp(nova) })).toBeChecked();
  await expect(admin.getByRole('checkbox', { name: new RegExp(velha) })).toHaveCount(0);
  await cliente.reload();
  await expect(cliente.getByRole('region', { name: 'Pagamentos' })).toContainText(/Em aberto R\$\s120,00/);
});
