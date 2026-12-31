// 4.1: lançar com comprovante, marcar como paga e anular, em 360 px e com banco de verdade. As regras da API estão em backend/src/services/lancamentos.test.js.
const { test, expect } = require('@playwright/test');
const { abrirContas } = require('./contas');
const { desenhar } = require('./fotos');
const { abrirServidor } = require('./helpers');
const { principal, conferir, conferirPergunta } = require('./loja');
const { estaNaTela, DENTRO_DE_MAIS: [FINANCEIRO], DO_FINANCEIRO: [LANCAMENTOS, LANCAR, LANCAMENTO, ANULAR] } = require('./telas');

let contas, servidor;
const sql = async (texto, valores) => (await contas.banco.pool.query(texto, valores)).rows;
test.beforeAll(async () => {
  contas = await abrirContas();
  servidor = await abrirServidor({ pool: contas.banco.pool });
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
});
test.beforeEach(async ({ context }) => {
  await sql('truncate lancamentos');
  await contas.entrarPelaApi(context, servidor.url, contas.admin);
});
test.afterEach(() => {
  servidor.antes = null;
});
test.afterAll(async () => {
  await servidor?.fechar();
  await contas?.banco.apagar();
});

const dinheiro = (texto) => new RegExp(texto.replace(/[.()?$]/g, '\\$&').replace(/ /g, '\\s'));
const opcao = (page, nome) => page.locator('label', { has: page.getByRole('radio', { name: nome, exact: true }) });
const pergunta = (page) => page.getByRole('dialog');
const responder = (page, nome) => pergunta(page).getByRole('button', { name: nome, exact: true });
const lancar = (page) => page.getByRole('button', { name: 'Lançar', exact: true });
const gravados = () =>
  sql(`select l.tipo::text, c.nome as categoria, l.valor::text, l.pago_em is not null as pago, l.metodo::text, l.motivo_anulacao as motivo, l.comprovante_path is not null as foto
    from lancamentos l join categorias_financeiras c on c.id = l.categoria_id order by l.criado_em, l.id`);
async function porFoto(page) {
  const buffer = await desenhar(page, { largura: 2000, altura: 1000 });
  await page.getByLabel('Foto do comprovante').and(page.locator('input')).setInputFiles({ name: 'comprovante.jpg', mimeType: 'image/jpeg', buffer });
  await expect(page.getByAltText('Foto que você escolheu')).toBeVisible();
}
async function preencherDespesa(page, valor) {
  await page.goto(servidor.url + LANCAR[1]);
  await opcao(page, 'Despesa').tap();
  await page.getByLabel('Valor, em R$').fill(valor);
  await page.getByLabel('Categoria').selectOption('Combustível');
}

test('o caminho completo: lançar a pagar, marcar como paga, pôr a foto e anular', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(servidor.url + FINANCEIRO[1]);
  await estaNaTela(page, 'admin', FINANCEIRO);
  await expect(principal(page)).toContainText('Resultado');
  // Logo depois de os números chegarem, o toque nos links é ignorado de propósito.
  await page.waitForTimeout(600);
  await principal(page).getByRole('link', { name: 'Lançamentos' }).tap();
  await estaNaTela(page, 'admin', LANCAMENTOS);
  await expect(principal(page)).toContainText('Nenhum lançamento neste mês.');
  await page.getByRole('link', { name: 'Lançar', exact: true }).tap();
  await estaNaTela(page, 'admin', LANCAR);
  await opcao(page, 'Despesa').tap();
  await page.getByLabel('Valor, em R$').fill('120');
  // O aviso da compra tem lugar reservado: nada desce.
  const topo = () => page.getByLabel('Data', { exact: true }).evaluate((el) => el.getBoundingClientRect().top + scrollY);
  await page.getByLabel('Categoria').selectOption('Combustível');
  const antes = await topo();
  await page.getByLabel('Categoria').selectOption('Compra de mercadoria');
  await expect(principal(page)).toContainText('Só para compra que não passou pela Coleta.');
  expect(await topo()).toBe(antes);
  await page.getByLabel('Categoria').selectOption('Combustível');
  await lancar(page).tap();
  await expect(page.getByText('Diga se já foi pago.')).toBeVisible();
  await opcao(page, 'Sim').tap();
  await conferir(page, 'Lançar');
  await page.screenshot({ path: test.info().outputPath('lancar.png'), fullPage: true });
  await opcao(page, 'Não').tap();
  await lancar(page).tap();
  await expect(pergunta(page)).toContainText(dinheiro('Lançar despesa de R$ 120,00 em Combustível?'));
  await conferirPergunta(page, 'Lançar');
  // Toque duplo: um envio só.
  servidor.pedidos.length = 0;
  await responder(page, 'Lançar').evaluate((b) => { b.click(); b.click(); });
  await estaNaTela(page, 'admin', LANCAMENTOS);
  await expect(page.getByText(dinheiro('Despesa lançada: R$ 120,00.'))).toBeVisible();
  expect(servidor.pedidos.filter(({ metodo }) => metodo === 'POST')).toHaveLength(1);
  const cartao = principal(page).getByRole('link', { name: /Combustível/ });
  await expect(cartao).toContainText('A pagar');
  await conferir(page, 'Lançamentos');
  await page.waitForTimeout(600);
  await cartao.tap();
  await estaNaTela(page, 'admin', LANCAMENTO);
  await opcao(page, 'Pix').tap();
  await conferir(page, 'Lançamento a pagar');
  await page.getByRole('button', { name: 'Marcar como paga', exact: true }).tap();
  await conferirPergunta(page, 'Marcar como paga');
  await responder(page, 'Marcar').tap();
  await expect(page.getByText('Despesa marcada como paga.')).toBeVisible();
  await expect(principal(page)).toContainText('Paga em');
  await porFoto(page);
  await page.getByRole('button', { name: 'Guardar foto' }).tap();
  const foto = page.getByAltText('Foto do comprovante. Toque para ver grande');
  await expect.poll(() => foto.evaluate((img) => img.naturalWidth)).toBe(1600);
  await conferir(page, 'Lançamento pago');
  await page.screenshot({ path: test.info().outputPath('lancamento.png'), fullPage: true });
  await page.getByRole('link', { name: 'Anular', exact: true }).tap();
  await estaNaTela(page, 'admin', ANULAR);
  await opcao(page, 'Valor errado').tap();
  await conferir(page, 'Anular');
  await page.getByRole('button', { name: 'Anular lançamento' }).tap();
  await estaNaTela(page, 'admin', LANCAMENTO);
  await expect(principal(page)).toContainText(/Anulado em .+, por Tio do Teste\. Motivo: Valor errado/);
  await expect(foto).toBeVisible();
  expect(await gravados()).toEqual([{ tipo: 'despesa', categoria: 'Combustível', valor: '120.00', pago: true, metodo: 'pix', motivo: 'Valor errado', foto: true }]);
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await expect(principal(page).getByRole('listitem')).toContainText('Anulado');
});

test('a resposta se perde: tentar de novo não lança duas vezes, e a foto vai junto', async ({ page }) => {
  await preencherDespesa(page, '80,50');
  await opcao(page, 'Sim').tap();
  await porFoto(page);
  // Grava, mas a resposta não chega. Perde todas até o aviso: o navegador reenvia sozinho quando a conexão cai.
  servidor.antes = (req, res) => {
    if (req.method === 'POST') res.end = () => res.destroy();
    return false;
  };
  await lancar(page).tap();
  await responder(page, 'Lançar').tap();
  await expect(pergunta(page).getByRole('alert')).toContainText('Tente de novo: não vai lançar duas vezes.');
  expect(await gravados()).toHaveLength(1);
  servidor.antes = null;
  await responder(page, 'Lançar').tap();
  await estaNaTela(page, 'admin', LANCAMENTOS);
  await expect(page.getByText(dinheiro('Despesa lançada: R$ 80,50.'))).toBeVisible();
  expect(await gravados()).toEqual([{ tipo: 'despesa', categoria: 'Combustível', valor: '80.50', pago: true, metodo: null, motivo: null, foto: true }]);
});
