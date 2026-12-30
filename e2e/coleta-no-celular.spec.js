// 1.10b, além de `coleta.spec.js`: o que dá errado ao lançar, a data trocada depressa, dois celulares, a rede que cai e uma lista grande, em 360 px.
const { test, expect } = require('@playwright/test');
const { esperarApp } = require('./helpers');
const { voltarParaFrente, entrar, sair } = require('./contas');
const { LONGO, principal, campo, conferir } = require('./loja');
const { estaNaTela, item } = require('./telas');
const { COLETA, LANCAR, CAIXA, abrirColetas, tituloDo, linhas, lancar, escolherProduto, escolherFornecedor, esperarFila, semEspaco, lancarTudo } = require('./coletas');

let tudo;
let contas, servidor, sql, criarProduto, novaPessoa, rui, celular, gravar, gravadas, diaDaqui, abrir;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, criarProduto, novaPessoa, rui, celular, gravar, gravadas, diaDaqui, abrir } = tudo);
});
test.beforeEach(() => tudo.preparar());
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const guardada = (page, chave = 'coleta') => page.evaluate((c) => localStorage.getItem(c), chave);
// Segura as requisições que `serve` escolher. `soltar` atende as presas, na ordem.
function segurar(serve) {
  const presas = [];
  servidor.antes = (req, res) => serve(req) && presas.push(() => servidor.responder(req, res)) > 0;
  return {
    quantas: () => presas.length,
    soltar() {
      servidor.antes = null;
      presas.splice(0).forEach((atender) => atender());
    },
  };
}
async function preencher(page, quantidade = '6', fornecedor = 'João') {
  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill(quantidade);
  await escolherFornecedor(page, fornecedor);
}

test('aparelho cheio e resposta perdida, com toque duplo: reenviar não lança duas vezes, e o que mudou no meio é avisado', async ({ browser }) => {
  const { page } = await celular(browser, rui);
  await semEspaco(page);
  await preencher(page);
  servidor.antes = (req, res) => {
    if (req.method === 'POST') res.end = () => res.destroy();
    return false;
  };
  await lancar(page).evaluate((el) => [el.click(), el.click()]);
  await expect(principal(page).getByRole('alert')).toHaveText('Este aparelho não conseguiu guardar o lançamento, e não há internet. Não feche esta tela e tente de novo.');
  await expect.poll(async () => (await gravadas()).length).toBe(1);
  await expect(campo(page, CAIXA)).toHaveValue('6');
  await conferir(page, 'lançar sem resposta');
  servidor.antes = null;
  await campo(page, CAIXA).fill('7');
  await lancar(page).tap();
  await expect(page.getByText(/^O primeiro envio já tinha chegado, .+ Ficou: 6 Caixa de Tomate italiano, de João\./)).toBeVisible();
  expect((await gravadas()).map(({ qtd }) => qtd)).toEqual([6]);
});

// O que não dá para trazer inteiro para cima do botão e do menu, e o botão fora do lugar.
const cobertos = (page) =>
  page.evaluate(() => {
    const base = document.querySelector('nav').parentElement;
    const botao = [...base.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Lançar');
    if (!botao) return ['sem botão'];
    const achados = [];
    for (const el of document.querySelectorAll('main :is(input, select, button, a, p, h2, li, legend)')) {
      if (!el.checkVisibility()) continue;
      const alvo = ['radio'].includes(el.type) ? el.closest('label') : el;
      alvo.scrollIntoView({ block: 'nearest' });
      const topo = base.getBoundingClientRect().top;
      const { bottom, height } = alvo.getBoundingClientRect();
      const b = botao.getBoundingClientRect();
      if (height > 0 && bottom > topo + 1) achados.push(`coberto: ${alvo.innerText || el.name}`);
      if (b.bottom > innerHeight || b.top < topo) achados.push('botão fora da tela');
    }
    scrollTo(0, 0);
    return achados;
  });

test('o botão Lançar fica sempre à vista e não cobre nada, com erros, aviso, "Já lançados" e a busca aberta, também a 200%', async ({ browser }) => {
  for (let i = 0; i < 8; i += 1) await gravar(rui, { quantidade: i + 1, fornecedor: i % 2 ? 'João' : 'Maria' });
  const { page } = await celular(browser, rui);
  // Só assim o erro geral aparece no formulário.
  await semEspaco(page);
  await abrir(page);
  await principal(page).getByRole('link', { name: /^Tomate/ }).tap();
  await estaNaTela(page, 'funcionario', LANCAR);
  await expect(page.getByLabel('Buscar fornecedor')).toBeVisible();
  // Sem rolar, o botão já está na tela.
  await expect(lancar(page)).toBeInViewport({ ratio: 1 });
  await lancar(page).tap();
  await expect(principal(page)).toContainText('Escolha o fornecedor.');
  const conferirTudo = async (onde) => {
    for (const letra of ['', '200%']) {
      await page.evaluate((t) => (document.documentElement.style.fontSize = t), letra);
      await expect.poll(() => cobertos(page), `${onde} ${letra}`).toEqual([]);
      if (letra) await page.screenshot({ path: test.info().outputPath(`${onde}-200.png`) });
    }
    await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    await conferir(page, onde);
  };
  await conferirTudo('busca-e-erros');
  await escolherFornecedor(page, 'João');
  await expect(principal(page)).toContainText('Hoje já tem');
  await campo(page, CAIXA).fill('6');
  // O erro geral fica no fim da página, e a tela rola até ele.
  servidor.antes = (req, res) => {
    if (req.method !== 'POST') return false;
    res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ success: false, error: { code: 'ERRO', message: 'Não deu certo.' } }));
    return true;
  };
  await lancar(page).tap();
  const alerta = principal(page).getByRole('alert');
  await expect(alerta).toHaveText('Não deu certo.');
  await expect.poll(() => alerta.evaluate((el) => el.getBoundingClientRect().bottom <= document.querySelector('nav').parentElement.getBoundingClientRect().top)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('erro-geral.png') });
  await conferirTudo('aviso-e-lancados');
});

test('aparelho cheio, e a rede cai ao lançar: o que foi digitado fica, e com ela de volta entra uma vez só', async ({ browser }) => {
  const { page, context } = await celular(browser, rui);
  await semEspaco(page);
  await preencher(page);
  await context.setOffline(true);
  await lancar(page).tap();
  await expect(principal(page).getByRole('alert')).toContainText('não conseguiu guardar o lançamento');
  await expect(page.getByText(/^Lançado/)).toHaveCount(0);
  await expect(campo(page, CAIXA)).toHaveValue('6');
  await expect(page.getByRole('radio', { name: 'João' })).toBeChecked();
  expect(await gravadas()).toEqual([]);
  await context.setOffline(false);
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  expect((await gravadas()).map(({ qtd }) => qtd)).toEqual([6]);
});

test('sessão encerrada com Lançar aberto: vai para Entrar, nada é gravado, o item espera por quem lançou, e as cópias não ficam para outra pessoa', async ({ browser }) => {
  await gravar(rui, { quantidade: 1 });
  const { page, context } = await celular(browser, rui);
  await abrir(page);
  await preencher(page);
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  await esperarFila(page);
  expect(await guardada(page, 'fornecedores-do-dia')).not.toBeNull();
  expect(await guardada(page, 'opcoes-da-coleta')).not.toBeNull();
  await preencher(page);
  await sql('delete from sessoes where perfil_id = (select id from perfis where telefone = $1)', [rui.telefone]);
  await lancar(page).tap();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  expect(await gravadas()).toHaveLength(2);
  await esperarFila(page, 1);
  await entrar(page, contas.admin.telefone);
  await expect(item(page, 'Mais')).toBeVisible();
  for (const chave of ['coleta', 'opcoes-da-coleta', 'fornecedores-do-dia']) expect(await guardada(page, chave)).toBeNull();
  await esperarApp(page);
  await context.setOffline(true);
  await page.goto(servidor.url + COLETA[1]);
  await expect(principal(page)).toContainText('Sem conexão com o sistema.');
  await expect(principal(page).getByRole('listitem')).toHaveCount(0);
});

test('trocar de data depressa, com respostas fora de ordem: fica a última; e a resposta atrasada depois de sair não fica no aparelho', async ({ browser }) => {
  await gravar(rui, { quantidade: 10 });
  await gravar(rui, { quantidade: 7, dias: -1 });
  const [hoje, ontem, anteontem] = [await diaDaqui(0), await diaDaqui(-1), await diaDaqui(-2)];
  const { page } = await celular(browser, contas.admin);
  await abrir(page, 'admin');
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 10, de João`]);
  const data = page.getByLabel('Dia da coleta');
  const deOntem = segurar((req) => req.url === `/api/coleta?data=${ontem}`);
  await data.fill(ontem);
  await expect.poll(deOntem.quantas).toBe(1);
  // Enquanto não chega, a de hoje não aparece como se fosse a de ontem.
  await expect(principal(page).getByRole('listitem')).toHaveCount(0);
  await data.fill(hoje);
  await expect(tituloDo(page, hoje)).toBeVisible();
  deOntem.soltar();
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 10, de João`]);
  for (const dia of [ontem, anteontem, hoje, ontem]) await data.fill(dia);
  await expect(tituloDo(page, ontem)).toBeVisible();
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 7, de João`]);

  const lista = segurar((req) => req.method === 'GET' && req.url.startsWith('/api/coleta'));
  await voltarParaFrente(page);
  await expect.poll(lista.quantas).toBeGreaterThan(0);
  await sair(page, contas.admin);
  expect(await guardada(page)).toBeNull();
  lista.soltar();
  await page.waitForLoadState('networkidle');
  expect(await guardada(page)).toBeNull();
});

test('dois celulares lançam ao mesmo tempo: os dois contam, sem erro', async ({ browser }) => {
  const [{ page: a }, { page: b }] = [await celular(browser, rui), await celular(browser, contas.admin)];
  await preencher(a, '6', 'João');
  await preencher(b, '4', 'João');
  await Promise.all([lancar(a).tap(), lancar(b).tap()]);
  await estaNaTela(a, 'funcionario', COLETA);
  await estaNaTela(b, 'admin', COLETA);
  for (const page of [a, b]) {
    await voltarParaFrente(page);
    await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 10, de João`]);
  }
});

test('sair antes da resposta: com o aparelho cheio, se falhou, o aviso diz qual produto; se deu certo, o lançamento está lá', async ({ browser }) => {
  const { page } = await celular(browser, rui);
  const aviso = page.getByRole('alert').filter({ hasText: 'Tomate' });
  await preencher(page);
  const certa = segurar((req) => req.method === 'POST');
  await lancar(page).tap();
  await expect.poll(certa.quantas).toBe(1);
  await item(page, 'Hoje').tap();
  await estaNaTela(page, 'funcionario', ['Hoje', '/equipe/hoje/']);
  certa.soltar();
  await expect.poll(async () => (await gravadas()).length).toBe(1);
  await item(page, 'Coleta').tap();
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 6, de João`]);
  await expect(aviso).toHaveCount(0);
  await esperarFila(page);

  await semEspaco(page);
  await preencher(page);
  let recebido = false;
  servidor.antes = (req, res) => {
    if (req.method !== 'POST') return false;
    recebido = true;
    setTimeout(() => res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ success: false, error: { code: 'ERRO', message: 'Não deu certo.' } })), 1500);
    return true;
  };
  await lancar(page).tap();
  await expect.poll(() => recebido).toBe(true);
  await item(page, 'Hoje').tap();
  await estaNaTela(page, 'funcionario', ['Hoje', '/equipe/hoje/']);
  await expect(aviso).toContainText('Tomate italiano, Caixa');
  expect(await gravadas()).toHaveLength(1);
});

test('lista de 100 produtos e 40 fornecedores, com nomes longos: vêm todos, cabem em 360 px e a 200%', async ({ browser }) => {
  test.setTimeout(90_000);
  const deQuem = `Sítio ${LONGO} dos Irmãos Oliveira`;
  await sql('insert into fornecedores (nome) values ($1)', [deQuem]);
  await sql("insert into fornecedores (nome) select 'Lavoura ' || i from generate_series(1, 40) i");
  for (let i = 0; i < 100; i += 1) {
    const nome = `Legume ${String(i).padStart(3, '0')} ${i % 5 ? '' : `${LONGO} da serra`}`.trim();
    await criarProduto(nome, 'Caixa', null, i % 3 ? null : 'com 12 bandejas de 500 g');
    await gravar(rui, { produto: nome, quantidade: 99999, fornecedor: i % 2 ? 'João' : deQuem });
  }
  const { page } = await celular(browser, rui);
  await abrir(page);
  await expect(principal(page).getByRole('listitem')).toHaveCount(100);
  await conferir(page, '100 linhas');
  await principal(page).getByRole('link').first().tap();
  await estaNaTela(page, 'funcionario', LANCAR);
  await escolherFornecedor(page, deQuem);
  await conferir(page, 'lançar com nomes longos');
  await page.screenshot({ path: test.info().outputPath('nomes-longos.png'), fullPage: true });
  await lancarTudo(page, 'funcionario', { nome: `Legume 000 ${LONGO} da serra, Caixa (com 12 bandejas de 500 g)`, quantidade: '1', fornecedor: deQuem });
  await conferir(page, 'aviso com nomes longos');
});

test('cliente não abre a Coleta, Lançar nem Anular, e nada delas é consultado; sem login, vai para Entrar', async ({ browser }) => {
  const { page, context } = await celular(browser, await novaPessoa('Iara'));
  for (const caminho of [COLETA[1], LANCAR[1], '/equipe/coleta/anular/?lancamento=x']) {
    await page.goto(servidor.url + caminho);
    await estaNaTela(page, 'cliente', ['Início', '/cliente/inicio/']);
  }
  expect(servidor.pedidos.filter((p) => p.url.startsWith('/api/coleta'))).toEqual([]);
  expect(await guardada(page)).toBeNull();
  await context.clearCookies();
  await page.goto(servidor.url + LANCAR[1]);
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
});
