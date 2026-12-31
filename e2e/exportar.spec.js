// 4.4: Exportar mês, em 360 px e com banco de verdade. O que vai em cada arquivo está em backend/src/services/exportacao.test.js.
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { abrirColetas } = require('./coletas');
const { principal, conferir } = require('./loja');
const { estaNaTela, DO_FINANCEIRO } = require('./telas');

const EXPORTAR = DO_FINANCEIRO.find(([nome]) => nome === 'Exportar mês');
const ARQUIVOS = [
  ['Notas', 'notas', 'Número;Data da entrega;Cliente;Total;Pago;Falta;Situação;Aviso'],
  ['Recebimentos e estornos', 'recebimentos-e-estornos', 'Tipo;Data;Hora;Cliente;Forma;Entrou;Saiu;Recebido por;Notas;Motivo do estorno'],
  ['Vendas na pedra', 'vendas-na-pedra', 'Data;Hora;Pix;Dinheiro;Cartão;Total;Vendido por;Produtos'],
  ['Lançamentos', 'lancamentos', 'Tipo;Categoria;Descrição;Pessoa;Data;Pago em;Forma;Valor;Receita do mês;Despesa do mês;Entrou no caixa;Saiu do caixa'],
];
let apoio, contas, servidor, sql, mes, anterior;
test.beforeAll(async () => {
  apoio = await abrirColetas();
  ({ contas, servidor, sql } = apoio);
  // Sem preço: fica fora dos arquivos, e a tela avisa.
  await apoio.gravar(contas.admin, { quantidade: 10 });
  await sql(
    `insert into lancamentos (id, tipo, categoria_id, valor, data, descricao, criado_por)
     select gen_random_uuid(), 'despesa', c.id, 1120.5, (now() at time zone 'America/Sao_Paulo')::date, 'Posto; "Estrada"', p.id
     from perfis p, categorias_financeiras c where p.telefone = $1 and c.nome = 'Combustível'`,
    [contas.admin.telefone]
  );
  [{ mes, anterior }] = await sql(`select to_char(d, 'YYYY-MM') as mes, to_char(d - interval '1 month', 'YYYY-MM') as anterior from (select now() at time zone 'America/Sao_Paulo' as d) t`);
});
test.beforeEach(({ context }) => contas.entrarPelaApi(context, servidor.url, contas.admin));
test.afterAll(() => apoio?.fechar());

// O compartilhar do celular, de mentira: guarda o que recebeu e termina como o teste mandar. Sem `erro`, dá certo.
const comCompartilhar = (page, erro) =>
  page.addInitScript((nome) => {
    window.enviados = [];
    const por = (chave, value) => Object.defineProperty(navigator, chave, { value, configurable: true });
    por('canShare', ({ files }) => files.length === 4 && files.every((f) => f.type.startsWith('text/csv')));
    por('share', async ({ files }) => {
      for (const file of files) window.enviados.push({ nome: file.name, bytes: [...new Uint8Array(await file.arrayBuffer())] });
      if (nome) throw new DOMException('teste', nome);
    });
  }, erro);
const semCompartilhar = (page) => page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }));
const enviar = (page) => page.getByRole('button', { name: 'Enviar os quatro' });
const baixar = (page, titulo) => page.getByRole('button', { name: `Baixar ${titulo}`, exact: true });
async function baixado(page, titulo) {
  const [arquivo] = await Promise.all([page.waitForEvent('download'), baixar(page, titulo).tap()]);
  return { nome: arquivo.suggestedFilename(), bytes: fs.readFileSync(await arquivo.path()) };
}
const abrir = async (page, qual = mes) => {
  await page.goto(`${servidor.url}${EXPORTAR[1]}?mes=${qual}`);
  await expect(baixar(page, 'Notas')).toBeVisible();
};

test('baixa os quatro, com o nome e o conteúdo certos, e outro mês sai com o nome dele', async ({ page, context }) => {
  test.setTimeout(90_000);
  await semCompartilhar(page);
  await abrir(page);
  await estaNaTela(page, 'admin', EXPORTAR);
  await expect(principal(page)).toContainText('Este mês ainda não terminou. Os números podem mudar.');
  await expect(principal(page)).toContainText('1 lançamento da coleta sem preço ficou fora.');
  await expect(page.getByRole('link', { name: 'Pôr preços' })).toBeVisible();
  await expect(enviar(page)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('exportar.png'), fullPage: true });
  await conferir(page, 'Exportar mês');
  const { data } = await (await context.request.get(`${servidor.url}/api/financeiro/exportar?mes=${mes}`)).json();
  for (const [i, [titulo, nome, cabecalho]] of ARQUIVOS.entries()) {
    const arquivo = await baixado(page, titulo);
    expect(arquivo.nome).toBe(`${mes}-${nome}.csv`);
    // BOM, para o Excel ler os acentos.
    expect([...arquivo.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(arquivo.bytes.toString('utf8')).toBe(data.arquivos[i].conteudo);
    expect(arquivo.bytes.toString('utf8').slice(1).split('\r\n')[0]).toBe(cabecalho);
    if (nome === 'lancamentos') expect(arquivo.bytes.toString('utf8')).toContain(';"Posto; ""Estrada""";');
  }
  await page.getByRole('button', { name: 'Mês anterior' }).tap();
  await expect(page).toHaveURL((url) => url.searchParams.get('mes') === anterior);
  await expect(principal(page).getByText('0 linhas')).toHaveCount(4);
  const vazio = await baixado(page, 'Notas');
  expect(vazio.nome).toBe(`${anterior}-notas.csv`);
  expect(vazio.bytes.toString('utf8')).toBe(`\uFEFF${ARQUIVOS[0][2]}\r\n`);
});

test('envia os quatro pelo compartilhar do celular', async ({ page }) => {
  await comCompartilhar(page);
  await abrir(page);
  await enviar(page).tap();
  await expect.poll(() => page.evaluate(() => window.enviados.map(({ nome }) => nome))).toEqual(ARQUIVOS.map(([, nome]) => `${mes}-${nome}.csv`));
  expect(await page.evaluate(() => window.enviados.every(({ bytes }) => bytes[0] === 0xef && bytes.length > 50))).toBe(true);
  await expect(page.getByText('Não foi possível enviar.')).toHaveCount(0);
  await conferir(page, 'Exportar mês, com enviar');
});

test('fechar o compartilhar sem escolher não é erro; outra falha manda baixar', async ({ page, context }) => {
  await comCompartilhar(page, 'AbortError');
  await abrir(page);
  await enviar(page).tap();
  await expect.poll(() => page.evaluate(() => window.enviados.length)).toBe(4);
  await expect(enviar(page)).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.getByText('Não foi possível enviar.')).toHaveCount(0);
  const outra = await context.newPage();
  await comCompartilhar(outra, 'NotAllowedError');
  await abrir(outra);
  await enviar(outra).tap();
  await expect(outra.getByText('Não foi possível enviar. Baixe os arquivos.')).toBeVisible();
});
