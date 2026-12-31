// 4.2: Resumo, A receber e A pagar, em 360 px e com banco de verdade. As contas estão em backend/src/services/financeiro.test.js.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { principal, conferir, abrirLoja } = require('./loja');
const { estaNaTela, DENTRO_DE_MAIS: [FINANCEIRO], DO_FINANCEIRO } = require('./telas');

const tela = (nome) => DO_FINANCEIRO.find(([titulo]) => titulo === nome);
const [LANCAMENTOS, LANCAR, LANCAMENTO, A_RECEBER, A_PAGAR] = ['Lançamentos', 'Lançar', 'Lançamento', 'A receber', 'A pagar'].map(tela);
let loja;
let contas, servidor, sql, vinculo;
let ana;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, vinculo } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  ana = await loja.novaPessoa('Ana');
});
test.beforeEach(async ({ context }) => {
  await sql('truncate lancamentos, notas, pagamentos cascade');
  await sql('update clientes set ativo = true');
  await contas.entrarPelaApi(context, servidor.url, contas.admin);
});
test.afterAll(() => loja?.fechar());

async function entregue(reais) {
  const [{ id, numero }] = await sql(
    `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_em, entregue_por)
     select $1, e.id, (now() at time zone 'America/Sao_Paulo')::date, 'entregue', now(), p.id from enderecos e, perfis p where e.cliente_id = $1 and p.telefone = $2 limit 1 returning id, numero::int`,
    [ana.clienteId, contas.admin.telefone]
  );
  const pedido = randomUUID();
  await sql('insert into pedidos (id, nota_id, criado_por) select $1, $2, id from perfis where telefone = $3', [pedido, id, ana.telefone]);
  await sql("insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario) values ($1, $2, 'Tomate italiano', 'Caixa', 1, 1, $3)", [pedido, await vinculo('Tomate italiano', 'Caixa'), reais]);
  return `Nota ${String(numero).padStart(4, '0')}`;
}
const dinheiro = (texto) => new RegExp(texto.replace(/[.()?$]/g, '\\$&').replace(/ /g, '\\s'));
const contem = (page, texto) => expect(principal(page)).toContainText(dinheiro(texto));
const link = (page, name) => page.getByRole('link', { name, exact: typeof name === 'string' });
// Logo depois de algo chegar e mudar de lugar, o toque nos links da lista é ignorado de propósito.
async function abrirLink(page, name) {
  await page.waitForTimeout(600);
  await link(page, name).tap();
}
const opcao = (page, nome) => page.locator('label', { has: page.getByRole('radio', { name: nome, exact: true }) });
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const naPergunta = (page, name) => page.getByRole('dialog').getByRole('button', { name, exact: true });
const foto = (page, nome) => page.screenshot({ path: test.info().outputPath(`${nome}.png`), fullPage: true });

test('o caminho completo: vender, lançar despesa, marcar como paga e receber, com o Resumo sempre certo', async ({ page }) => {
  test.setTimeout(90_000);
  const nota = await entregue(300);
  await page.goto(`${servidor.url}/equipe/mais/`);
  await link(page, 'Financeiro').tap();
  await estaNaTela(page, 'admin', FINANCEIRO);
  await contem(page, 'ResultadoR$ 300,00');
  await contem(page, 'Nenhuma despesa lançada neste período.');
  await contem(page, 'A receber R$ 300,00');
  await foto(page, 'resumo');
  await conferir(page, 'Financeiro');

  await link(page, 'Lançar').tap();
  await estaNaTela(page, 'admin', LANCAR);
  await opcao(page, 'Despesa').tap();
  await page.getByLabel('Valor, em R$').fill('420');
  await page.getByLabel('Categoria').selectOption('Combustível');
  await opcao(page, 'Não').tap();
  await botao(page, 'Lançar').tap();
  await naPergunta(page, 'Lançar').tap();
  await estaNaTela(page, 'admin', LANCAMENTOS);
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', FINANCEIRO);
  await contem(page, 'ResultadoPrejuízo −R$ 120,00');
  await expect(principal(page)).not.toContainText('Nenhuma despesa');
  await conferir(page, 'Financeiro com prejuízo');

  await abrirLink(page, /^A pagar/);
  await estaNaTela(page, 'admin', A_PAGAR);
  await contem(page, 'Total a pagarR$ 420,00');
  await foto(page, 'a-pagar');
  await conferir(page, 'A pagar');
  await abrirLink(page, /^Marcar como paga/);
  await estaNaTela(page, 'admin', LANCAMENTO);
  await opcao(page, 'Pix').tap();
  await botao(page, 'Marcar como paga').tap();
  await naPergunta(page, 'Marcar').tap();
  await expect(page.getByText('Despesa marcada como paga.')).toBeVisible();
  await page.goto(servidor.url + A_PAGAR[1]);
  await contem(page, 'Nada a pagar.');

  await link(page, 'Voltar').tap();
  await contem(page, 'SaiuR$ 420,00');
  await abrirLink(page, /^A receber/);
  await estaNaTela(page, 'admin', A_RECEBER);
  await foto(page, 'a-receber');
  await conferir(page, 'A receber');
  await abrirLink(page, new RegExp(`^${nota}`));
  await estaNaTela(page, 'admin', ['Nota', '/equipe/notas/ver/']);
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', A_RECEBER);
  await abrirLink(page, /^Receber de/);
  await page.getByLabel('Valor recebido, em R$').fill('100');
  await page.getByRole('radio', { name: 'Pix' }).check();
  await botao(page, 'Lançar pagamento').tap();
  await naPergunta(page, 'Lançar').tap();
  await estaNaTela(page, 'admin', ['Receber', '/equipe/receber/']);
  await page.goto(servidor.url + FINANCEIRO[1]);
  await contem(page, 'EntrouR$ 100,00SaiuR$ 420,00MovimentoNegativo −R$ 320,00');
  await contem(page, 'A receber R$ 200,00');
});

test('o período: fica no endereço, volta igual, e as datas escolhidas são conferidas', async ({ page }) => {
  await entregue(300);
  await page.goto(servidor.url + FINANCEIRO[1]);
  await contem(page, 'ResultadoR$ 300,00');
  await botao(page, 'Mês anterior').tap();
  await contem(page, 'ResultadoR$ 0,00');
  // Os números são de outro mês. O que há a receber é de hoje.
  await contem(page, 'A receber R$ 300,00');
  const endereco = page.url();
  const mes = new URL(endereco).searchParams.get('mes');
  for (const nome of ['Recebido por pessoa', 'Mais vendidos', 'Exportar mês']) {
    await abrirLink(page, nome);
    await estaNaTela(page, 'admin', tela(nome));
    expect(new URL(page.url()).searchParams.get('mes')).toBe(mes);
    await link(page, 'Voltar').tap();
    await estaNaTela(page, 'admin', FINANCEIRO);
    expect(page.url()).toBe(endereco);
  }
  expect(endereco).toMatch(/\?mes=\d{4}-\d\d$/);
  await abrirLink(page, /^A receber/);
  await estaNaTela(page, 'admin', A_RECEBER);
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', FINANCEIRO);
  expect(page.url()).toBe(endereco);
  await page.reload();
  await contem(page, 'ResultadoR$ 0,00');
  await botao(page, 'Mês seguinte').tap();
  await contem(page, 'ResultadoR$ 300,00');
  await page.getByLabel('Período').selectOption('Hoje');
  await contem(page, 'ResultadoR$ 300,00');
  await page.getByLabel('Período').selectOption('Escolher datas');
  await page.getByLabel('Do dia').fill('2020-01-01');
  await botao(page, 'Ver').tap();
  await expect(page.getByText('Escolha até um ano.')).toBeVisible();
  await foto(page, 'datas');
  await conferir(page, 'Escolher datas');
});

test('cliente desativado que ainda deve: aparece, e Receber abre', async ({ page }) => {
  await entregue(300);
  await sql('update clientes set ativo = false where id = $1', [ana.clienteId]);
  await page.goto(servidor.url + A_RECEBER[1]);
  await contem(page, 'Cliente desativadoR$ 300,00');
  await abrirLink(page, /^Receber de/);
  await expect(page.getByLabel('Valor recebido, em R$')).toBeVisible();
});
