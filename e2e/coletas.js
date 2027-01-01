// Apoio dos testes da coleta: um banco com fornecedores, o celular de cada pessoa e o que se toca em Coleta, Lançar e Anular.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { principal, campo, abrirLoja } = require('./loja');
const { estaNaTela } = require('./telas');

const COLETA = ['Coleta', '/equipe/coleta/'];
const LANCAR = ['Lançar coleta', '/equipe/coleta/lancar/'];
const ENVIOS = ['Envios', '/equipe/envios/'];
const ANULAR = ['Anular lançamento', '/equipe/coleta/anular/'];
const CAIXA = 'Tomate italiano, Caixa (20 kg)';
const VIEWPORT = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' };

// O administrador, o funcionário Rui e três fornecedores. `usar` registra a limpeza entre os testes do arquivo.
async function abrirColetas({ now } = {}) {
  const loja = await abrirLoja({ now });
  const { contas, servidor, sql, vinculo } = loja;
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  const rui = await contas.convidar('Rui', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
  const idDe = async (pessoa) => (await sql('select id from perfis where telefone = $1', [pessoa.telefone]))[0].id;
  for (const nome of ['João', 'Maria', 'Seu Zé']) await sql('insert into fornecedores (nome) values ($1)', [nome]);

  const abertos = [];
  async function celular(browser, pessoa) {
    const context = await browser.newContext(VIEWPORT);
    abertos.push(context);
    await contas.entrarPelaApi(context, servidor.url, pessoa);
    return { context, page: await context.newPage() };
  }
  // Direto no banco, para outro dia ou muitas linhas. O dia vale ao meio-dia de São Paulo. A hora vai até o milissegundo, como a da API.
  async function gravar(pessoa, { quantidade, fornecedor = 'João', produto = 'Tomate italiano', unidade = 'Caixa', dias = 0 }) {
    const id = randomUUID();
    await sql(
      `insert into coletas (id, produto_unidade_id, nome, unidade, conteudo, fornecedor_id, quantidade, lancado_por, lancado_em)
       select $1, v.id, $3, $4, v.conteudo, (select id from fornecedores where nome = $5), $6, $7,
         case when $8::int = 0 then date_trunc('milliseconds', now()) else ((now() at time zone 'America/Sao_Paulo')::date + $8::int + time '12:00') at time zone 'America/Sao_Paulo' end
       from produto_unidades v where v.id = $2`,
      [id, await vinculo(produto, unidade), produto, unidade, fornecedor, quantidade, await idDe(pessoa), dias]
    );
    return id;
  }
  const diaDaqui = async (dias) => (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + $1::int)::text as dia", [dias]))[0].dia;
  // Na ordem em que foram lançadas.
  const gravadas = () => sql(`select k.nome, k.unidade, f.nome as de, k.quantidade::float as qtd, p.nome as por, k.motivo_anulacao as motivo
    from coletas k join perfis p on p.id = k.lancado_por left join fornecedores f on f.id = k.fornecedor_id order by k.recebido_em, k.id`);
  // Um teste não pode começar em um dia e acabar no outro, e cada um começa sem lançamentos.
  async function preparar() {
    await sql('truncate coletas, encomendas cascade');
    servidor.pedidos.length = 0;
    const [{ falta }] = await sql("select extract(epoch from date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day' - (now() at time zone 'America/Sao_Paulo'))::float as falta");
    if (falta > 180) return;
    test.setTimeout(test.info().timeout + 190_000);
    await new Promise((resolve) => setTimeout(resolve, (falta + 1) * 1000));
  }
  async function limpar() {
    servidor.antes = null;
    await Promise.all(abertos.splice(0).map((c) => c.close()));
  }
  async function abrir(page, papel = 'funcionario') {
    await page.goto(servidor.url + COLETA[1]);
    await estaNaTela(page, papel, COLETA);
    await expect(page.getByRole('heading', { name: /^Coleta de / })).toBeVisible();
  }
  return { ...loja, rui, celular, gravar, gravadas, diaDaqui, preparar, limpar, abrir };
}

const diaEMes = (dia) => `${dia.slice(8)}/${dia.slice(5, 7)}`;
const tituloDo = (page, dia) => page.getByRole('heading', { name: new RegExp(`^Coleta de .+, ${diaEMes(dia)}$`) });
const linhas = (page) => principal(page).getByRole('listitem').allInnerTexts().then((textos) => textos.map((t) => t.replace(/\s+/g, ' ').trim()));
const lancados = (page) => page.getByRole('region', { name: /^Já lançados/ }).getByRole('listitem');
const irLancar = (page) => page.getByRole('link', { name: 'Lançar coleta', exact: true });
const lancar = (page) => page.getByRole('button', { name: 'Lançar', exact: true });

async function escolherProduto(page, nome) {
  await page.getByLabel('Buscar produto').fill(nome);
  await page.getByRole('button', { name: nome, exact: true }).tap();
  await expect(page.getByRole('heading', { level: 2, name: nome, exact: true })).toBeVisible();
}
async function escreverProduto(page, nome, unidade) {
  await page.getByLabel('Buscar produto').fill(nome);
  await page.getByRole('button', { name: 'Escrever o nome' }).tap();
  await expect(page.getByLabel('Nome do produto')).toHaveValue(nome);
  await page.getByLabel('Unidade', { exact: true }).selectOption(unidade);
}
// Pelo botão, se já foi usado hoje, ou pela busca.
async function escolherFornecedor(page, nome) {
  const radio = page.getByRole('radio', { name: nome, exact: true });
  if ((await radio.count()) === 0) {
    const outro = page.getByRole('button', { name: 'Buscar outro fornecedor' });
    if (await outro.isVisible()) await outro.tap();
    await page.getByLabel('Buscar fornecedor').fill(nome);
    await page.getByRole('button', { name: nome, exact: true }).tap();
  } else await page.locator('label', { has: radio }).tap();
  await expect(radio).toBeChecked();
}
// O que está na fila do aparelho, lido direto do banco dele. Sem banco, `null`: abrir criaria um.
const naFila = (page) =>
  page.evaluate(async () => {
    if (!(await indexedDB.databases()).some(({ name }) => name === 'fila')) return null;
    const esperar = (pedido) => new Promise((resolve, reject) => Object.assign(pedido, { onsuccess: () => resolve(pedido.result), onerror: () => reject(pedido.error) }));
    const banco = await esperar(indexedDB.open('fila'));
    try {
      return await esperar(banco.transaction('envios').objectStore('envios').getAll());
    } finally {
      banco.close();
    }
  });
// Lançar volta para Coleta sem esperar o servidor. Vazia, tudo já está no banco.
const esperarFila = (page, quantos = 0, timeout = 5000) => expect.poll(async () => (await naFila(page))?.length ?? 0, { message: 'itens na fila do aparelho', timeout }).toBe(quantos);
// O aparelho está cheio: a tela envia direto e mostra o erro no formulário. Vale da próxima página em diante.
const semEspaco = (page) =>
  page.addInitScript(() => {
    IDBObjectStore.prototype.add = () => {
      throw new DOMException('cheio', 'QuotaExceededError');
    };
  });
// De Lançar, com o produto já escolhido, até o lançamento chegar ao servidor e a pessoa estar em Coleta.
async function lancarTudo(page, papel, { nome, quantidade, fornecedor }) {
  await campo(page, nome).fill(quantidade);
  await escolherFornecedor(page, fornecedor);
  await lancar(page).tap();
  await estaNaTela(page, papel, COLETA);
  await esperarFila(page);
}

module.exports = { COLETA, LANCAR, ENVIOS, ANULAR, CAIXA, abrirColetas, diaEMes, tituloDo, linhas, lancados, irLancar, lancar, escolherProduto, escreverProduto, escolherFornecedor, naFila, esperarFila, semEspaco, lancarTudo };
