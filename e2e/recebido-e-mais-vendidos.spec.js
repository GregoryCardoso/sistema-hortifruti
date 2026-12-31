// 4.3: Recebido por pessoa e Mais vendidos, em 360 px e com banco de verdade. As contas estão em backend/src/services/recebidoEMaisVendidos.test.js.
const { test, expect } = require('@playwright/test');
const { principal, conferir, abrirLoja, LONGO } = require('./loja');
const { estaNaTela, estaNoInicio, DO_FINANCEIRO } = require('./telas');

const RECEBIDO = DO_FINANCEIRO.find(([nome]) => nome === 'Recebido por pessoa');
const VENDIDOS = DO_FINANCEIRO.find(([nome]) => nome === 'Mais vendidos');
const HOJE = "(now() at time zone 'America/Sao_Paulo')::date";
let loja, contas, servidor, sql, rui, ana;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  rui = await contas.convidar(`Rui ${LONGO}`, 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
  ana = await loja.novaPessoa('Ana');
  // Hoje, em Pix, recebido e estornado; na pedra, em dinheiro, uma venda com itens e outra só com o total.
  await sql(
    `insert into pagamentos (id, cliente_id, valor, metodo, recebido_por, estornado_por, estornado_em, motivo_estorno)
     select gen_random_uuid(), $1, v.valor, 'pix', p.id, case when v.volta then p.id end, case when v.volta then now() end, case when v.volta then 'Errado' end
     from perfis p, (values (999999.99, false), (50, true)) v(valor, volta) where p.telefone = $2`,
    [ana.clienteId, rui.telefone]
  );
  const [{ id: venda }] = await sql(`insert into vendas_pedra (id, data, valor_dinheiro, vendido_por) select gen_random_uuid(), ${HOJE}, 150, id from perfis where telefone = $1 returning id`, [rui.telefone]);
  await sql(`insert into vendas_pedra (id, data, valor_dinheiro, vendido_por) select gen_random_uuid(), ${HOJE}, 800, id from perfis where telefone = $1`, [rui.telefone]);
  await sql("insert into venda_pedra_itens (venda_id, produto_unidade_id, nome, unidade, conteudo, quantidade, preco_unitario) values ($1, $2, 'Tomate italiano', 'Caixa', '20 kg', 2, 75)", [venda, await loja.vinculo('Tomate italiano', 'Caixa')]);
});
test.afterAll(() => loja?.fechar());

const periodo = (page) => page.getByLabel('Período');
const opcao = (page, nome) => page.locator('label', { has: page.getByRole('radio', { name: nome, exact: true }) });
async function abrir(page, context, pessoa, tela) {
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  await page.goto(servidor.url + tela[1]);
}

test('Recebido por pessoa: abre em Hoje, com o estorno à parte, e o período fica no endereço', async ({ page, context }) => {
  await abrir(page, context, contas.admin, RECEBIDO);
  await estaNaTela(page, 'admin', RECEBIDO);
  await expect(periodo(page)).toHaveValue('hoje');
  const cartao = principal(page).getByRole('listitem');
  await expect(cartao).toHaveCount(1);
  await expect(cartao).toContainText(/Pix\s*R\$\s1\.000\.049,99\s*Dinheiro\s*R\$\s950,00/);
  await expect(cartao).toContainText(/Pedra\s*R\$\s950,00\s*Estornado:\s*R\$\s50,00 em Pix\s*Fica em Pix\s*R\$\s999\.999,99/);
  await page.screenshot({ path: test.info().outputPath('recebido.png'), fullPage: true });
  await conferir(page, 'Recebido por pessoa');
  const lugar = (await periodo(page).boundingBox()).y;
  await periodo(page).selectOption('mes');
  await page.getByRole('button', { name: 'Mês anterior' }).tap();
  await expect(principal(page)).toContainText('Ninguém recebeu nada neste período.');
  await expect(cartao).toHaveCount(0);
  expect((await periodo(page).boundingBox()).y).toBe(lugar);
  await page.reload();
  await expect(periodo(page)).toHaveValue('mes');
  await expect(principal(page)).toContainText('Ninguém recebeu nada neste período.');
});

test('Mais vendidos: abre no mês, filtra a origem e diz o que ficou fora', async ({ page, context }) => {
  await abrir(page, context, contas.admin, VENDIDOS);
  await estaNaTela(page, 'admin', VENDIDOS);
  await expect(periodo(page)).toHaveValue('mes');
  await expect(principal(page).getByRole('listitem')).toHaveText(/1\. Tomate italiano, Caixa \(20 kg\)\s*2\s*R\$\s150,00/);
  await expect(principal(page)).toContainText(/Vendas na pedra só com o total, R\$\s800,00, ficam fora\./);
  await page.screenshot({ path: test.info().outputPath('vendidos.png'), fullPage: true });
  await conferir(page, 'Mais vendidos');
  await opcao(page, 'Notas').tap();
  await expect(principal(page)).toContainText('Nada vendido neste período.');
  await expect(principal(page)).not.toContainText('só com o total');
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'admin', ['Financeiro', '/equipe/mais/financeiro/']);
});

test('o funcionário não abre nenhuma das duas', async ({ page, context }) => {
  for (const tela of [RECEBIDO, VENDIDOS]) {
    await abrir(page, context, rui, tela);
    await estaNoInicio(page, 'funcionario');
  }
});
