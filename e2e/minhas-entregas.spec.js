// Etapa 1.13b: o admin dá acesso, o fornecedor entra pelo link e vê só a conta dele, em 360 px. As regras da API estão em backend/tests/minhas-entregas.qa.test.js.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { criarSenha, estaDentro, estaFora, voltarParaFrente } = require('./contas');
const { principal, conferir } = require('./loja');
const { DO_FORNECEDOR: [VER], DO_ACESSO: [ACESSO, NOVA], MENUS, estaNaTela } = require('./telas');
const { abrirColetas } = require('./coletas');

const [MINHAS] = MENUS.fornecedor;
let tudo;
let contas, servidor, sql, rui, celular, gravar;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, rui, celular, gravar } = tudo);
});
test.beforeEach(() => tudo.preparar());
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const texto = async (page) => (await principal(page).innerText()).replace(/\s+/g, ' ');

test('o admin gera o link, o fornecedor cria a senha, vê só o dele e perde o acesso ao ser desativado', async ({ browser }) => {
  test.setTimeout(120_000);
  const [{ id: joao }] = await sql("select id from fornecedores where nome = 'João'");
  const comprada = await gravar(rui, { quantidade: 10 });
  await sql('insert into coleta_precos (coleta_id, preco_unitario, definido_por) select $1, 40, id from perfis where telefone = $2', [comprada, contas.admin.telefone]);
  await gravar(rui, { quantidade: 5, produto: 'Rúcula', unidade: 'Molho' });
  await gravar(rui, { quantidade: 77, fornecedor: 'Maria' });
  await sql(
    `insert into pagamentos_fornecedor (id, fornecedor_id, valor, metodo, pago_em, lancado_por)
     select $1, $2, 150, 'pix', (now() at time zone 'America/Sao_Paulo')::date, id from perfis where telefone = $3`,
    [randomUUID(), joao, contas.admin.telefone]
  );

  const { page: doAdmin } = await celular(browser, contas.admin);
  await doAdmin.goto(`${servidor.url}${VER[1]}?id=${joao}`);
  await doAdmin.getByRole('link', { name: 'Acesso ao sistema', exact: true }).tap();
  await estaNaTela(doAdmin, 'admin', ACESSO);
  await expect(principal(doAdmin)).toContainText('Ninguém entra por este fornecedor. O acesso é opcional.');
  await conferir(doAdmin, 'Acesso do fornecedor');
  await doAdmin.getByRole('link', { name: 'Adicionar pessoa', exact: true }).tap();
  await estaNaTela(doAdmin, 'admin', NOVA);
  await doAdmin.getByLabel('Nome').fill('João da Horta');
  await doAdmin.getByLabel('Telefone com DDD').fill('10911112222');
  const resposta = doAdmin.waitForResponse((res) => res.url().endsWith('/api/convites'));
  await doAdmin.getByRole('button', { name: 'Salvar e gerar link' }).tap();
  const { caminho } = (await (await resposta).json()).data;
  await doAdmin.getByRole('link', { name: 'Pronto', exact: true }).tap();
  await estaNaTela(doAdmin, 'admin', ACESSO);
  await expect(principal(doAdmin).getByRole('link', { name: /João da Horta/ })).toBeVisible();

  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  try {
    const page = await context.newPage();
    await criarSenha(page, servidor.url, caminho);
    await estaDentro(page, { papel: 'fornecedor' });
    await estaNaTela(page, 'fornecedor', MINHAS);
    await expect(principal(page)).toContainText('Preço a confirmar');
    const visto = await texto(page);
    for (const parte of ['A receber, até agora R$ 250,00', 'Entregue R$ 400,00', 'Recebido R$ 150,00', 'Tomate italiano, Caixa (20 kg) 10 x R$ 40,00 R$ 400,00', 'Rúcula, Molho 5 Preço a confirmar']) expect(visto).toContain(parte);
    expect(visto).not.toMatch(/Rui|Maria|77/);
    await conferir(page, 'Minhas entregas');

    await sql('update fornecedores set ativo = false where id = $1', [joao]);
    await voltarParaFrente(page);
    await estaFora(page);
  } finally {
    await context.close();
    await sql('update fornecedores set ativo = true where id = $1', [joao]);
  }
});
