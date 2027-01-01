// Etapa 1.10b: lançar, conferir e anular a coleta por fornecedor no celular, com banco de verdade.
const { test, expect } = require('@playwright/test');
const { TEXTOS, esperarApp, faixa } = require('./helpers');
const { voltarParaFrente, entrar, sair } = require('./contas');
const { principal, campo, conferir } = require('./loja');
const { estaNaTela, item, titulo } = require('./telas');
const { COLETA, LANCAR, ANULAR, CAIXA, abrirColetas, diaEMes, tituloDo, linhas, lancados, irLancar, lancar, escolherProduto, escreverProduto, escolherFornecedor, lancarTudo } = require('./coletas');

let tudo;
let contas, servidor, sql, novaPessoa, rui, celular, gravar, gravadas, diaDaqui, abrir;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, novaPessoa, rui, celular, gravar, gravadas, diaDaqui, abrir } = tudo);
});
test.beforeEach(() => tudo.preparar());
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

test('duas pessoas lançam o mesmo produto de dois fornecedores, e a coleta mostra a soma e de quem', async ({ browser }) => {
  test.setTimeout(90_000);
  const [{ page }, { page: doAdmin }] = [await celular(browser, rui), await celular(browser, contas.admin)];
  await abrir(page);
  await expect(principal(page)).toContainText('Nada lançado neste dia.');
  await conferir(page, 'coleta vazia');
  await irLancar(page).tap();
  await estaNaTela(page, 'funcionario', LANCAR);
  await conferir(page, 'escolher o produto');
  await escolherProduto(page, CAIXA);
  await expect(campo(page, CAIXA)).toHaveValue('');
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(principal(page)).toContainText('Não achou? Peça ao dono para cadastrar.');
  await lancar(page).tap();
  await expect(principal(page)).toContainText('Diga quanto.');
  await expect(principal(page)).toContainText('Escolha o fornecedor.');
  await expect(campo(page, CAIXA)).toBeFocused();
  await conferir(page, 'lançar com erros');
  await lancarTudo(page, 'funcionario', { nome: CAIXA, quantidade: '6', fornecedor: 'João' });
  await expect(page.getByText('Lançado: 6 Caixa de Tomate italiano, de João.')).toBeVisible();
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 6, de João`]);

  await abrir(doAdmin, 'admin');
  await doAdmin.getByRole('link', { name: /^Tomate italiano/ }).tap();
  await estaNaTela(doAdmin, 'admin', LANCAR);
  await expect(lancados(doAdmin)).toHaveText(/^6 de João, \d\d:\d\d, RuiCorrigirAnular$/);
  await expect(doAdmin.getByRole('link', { name: 'Cadastrar fornecedor' })).toBeVisible();
  await lancarTudo(doAdmin, 'admin', { nome: CAIXA, quantidade: '4', fornecedor: 'Maria' });
  // Kg não se soma com Caixa, e o que não está no catálogo é escrito.
  for (const quantidade of ['0,1', '0,2']) {
    await irLancar(doAdmin).tap();
    await escolherProduto(doAdmin, 'Tomate italiano, Kg');
    await lancarTudo(doAdmin, 'admin', { nome: 'Tomate italiano, Kg', quantidade, fornecedor: 'Seu Zé' });
  }
  for (const nome of ['Jiló', 'jilo']) {
    await irLancar(doAdmin).tap();
    await escreverProduto(doAdmin, nome, 'Caixa');
    await conferir(doAdmin, 'produto escrito');
    await lancarTudo(doAdmin, 'admin', { nome: `${nome}, Caixa`, quantidade: '2', fornecedor: 'Maria' });
  }
  await voltarParaFrente(page);
  for (const quem of [page, doAdmin]) {
    await expect.poll(async () => (await linhas(quem)).map((l) => l.toLowerCase().replace('jilo', 'jiló'))).toEqual(['jiló, caixa 4, de maria', 'tomate italiano, caixa (20 kg) 10, de joão e maria', 'tomate italiano, kg 0,3, de seu zé']);
    await expect(principal(quem)).not.toContainText(/pedido|falta|sobra|entrega/i);
  }
  await conferir(page, 'coleta do funcionário');
  await conferir(doAdmin, 'coleta do admin');
  await doAdmin.screenshot({ path: test.info().outputPath('coleta.png'), fullPage: true });
  expect((await gravadas()).map(({ de, qtd, por }) => [de, qtd, por])).toEqual([['João', 6, 'Rui'], ['Maria', 4, 'Tio do Teste'], ['Seu Zé', 0.1, 'Tio do Teste'], ['Seu Zé', 0.2, 'Tio do Teste'], ['Maria', 2, 'Tio do Teste'], ['Maria', 2, 'Tio do Teste']]);

  // Os usados hoje são botões, o mais novo primeiro, e nenhum vem escolhido. Repetir avisa, sem impedir.
  await doAdmin.getByRole('link', { name: /^Tomate italiano, Caixa/ }).tap();
  await expect(doAdmin.getByRole('radio')).toHaveCount(2);
  expect(await doAdmin.getByRole('radio').evaluateAll((els) => els.map((el) => [el.closest('label').innerText.trim(), el.checked]))).toEqual([['Maria', false], ['Seu Zé', false]]);
  await escolherFornecedor(doAdmin, 'Maria');
  await expect(principal(doAdmin)).toContainText('Hoje já tem 4 de Maria neste produto. Se for mais uma viagem, pode lançar.');
  await conferir(doAdmin, 'lançar repetido');
  await doAdmin.screenshot({ path: test.info().outputPath('lancar.png'), fullPage: true });
  await lancarTudo(doAdmin, 'admin', { nome: CAIXA, quantidade: '1', fornecedor: 'Maria' });
  await expect.poll(async () => (await linhas(doAdmin))[1]).toBe(`${CAIXA} 11, de João e Maria`);
});

test('anular: só o próprio, com motivo, e deixa de contar; o admin anula o de todos e vê quem lançou', async ({ browser }) => {
  await gravar(rui, { quantidade: 6 });
  await gravar(contas.admin, { quantidade: 4, fornecedor: 'Maria' });
  const { page } = await celular(browser, rui);
  await abrir(page);
  await page.getByRole('link', { name: /^Tomate italiano/ }).tap();
  await expect(lancados(page)).toHaveCount(2);
  expect((await lancados(page).allTextContents()).sort()).toEqual([expect.stringMatching(/^4 de Maria, \d\d:\d\d, Outra pessoa$/), expect.stringMatching(/^6 de João, \d\d:\d\d, vocêCorrigirAnular$/)]);
  await principal(page).getByRole('link', { name: /^Anular 6 de João/ }).tap();
  await estaNaTela(page, 'funcionario', ANULAR);
  await page.getByRole('button', { name: 'Anular lançamento' }).tap();
  await expect(principal(page)).toContainText('Escolha o motivo.');
  await page.getByRole('radio', { name: 'Outro motivo' }).check();
  await conferir(page, 'anular');
  await page.getByLabel('Escreva o motivo').fill('Voltou para a lavoura');
  await page.screenshot({ path: test.info().outputPath('anular.png'), fullPage: true });
  await page.getByRole('button', { name: 'Anular lançamento' }).tap();
  await estaNaTela(page, 'funcionario', LANCAR);
  await expect(page.getByText('Lançamento anulado.')).toBeVisible();
  await expect(lancados(page).filter({ hasText: 'João' })).toContainText('Anulado: Voltou para a lavoura');
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 4, de Maria`]);

  const { page: doAdmin } = await celular(browser, contas.admin);
  await abrir(doAdmin, 'admin');
  await doAdmin.getByRole('link', { name: /^Tomate italiano/ }).tap();
  await principal(doAdmin).getByRole('link', { name: /^Anular 4 de Maria/ }).tap();
  await doAdmin.getByRole('radio', { name: 'Quantidade errada' }).check();
  await doAdmin.getByRole('button', { name: 'Anular lançamento' }).tap();
  await estaNaTela(doAdmin, 'admin', LANCAR);
  await doAdmin.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await expect(principal(doAdmin)).toContainText('Nada lançado neste dia.');
  await expect(doAdmin.getByRole('region', { name: 'Anulados (1)' })).toContainText(CAIXA);
  await conferir(doAdmin, 'só anulados');
  expect((await gravadas()).map(({ qtd, motivo }) => [qtd, motivo]).sort()).toEqual([[4, 'Quantidade errada'], [6, 'Voltou para a lavoura']]);
});

test('dia: o funcionário vê e anula o de ontem, e anteontem só o admin; o novo lançamento entra em hoje', async ({ browser }) => {
  await gravar(rui, { quantidade: 3, dias: -1 });
  await gravar(rui, { quantidade: 5, dias: -2, fornecedor: 'Maria' });
  const [hoje, ontem, anteontem] = [await diaDaqui(0), await diaDaqui(-1), await diaDaqui(-2)];
  const { page } = await celular(browser, rui);
  await abrir(page);
  await expect(page.getByLabel('Dia da coleta').getByRole('option')).toHaveText([/^Hoje, /, /^Ontem, /]);
  await page.getByLabel('Dia da coleta').selectOption(ontem);
  await expect(tituloDo(page, ontem)).toBeVisible();
  await page.getByRole('link', { name: /^Tomate italiano/ }).tap();
  await expect(principal(page)).toContainText(new RegExp(`O que você lançar agora entra em hoje, .+${diaEMes(hoje)}\\.`));
  await expect(lancados(page)).toHaveText(/^3 de João, 12:00, vocêCorrigirAnular$/);
  await conferir(page, 'lançar vendo ontem');
  await principal(page).getByRole('link', { name: /^Anular 3/ }).tap();
  await page.getByRole('radio', { name: 'Produto errado' }).check();
  await page.getByRole('button', { name: 'Anular lançamento' }).tap();
  await expect(lancados(page)).toContainText('Anulado: Produto errado');
  await lancarTudo(page, 'funcionario', { nome: CAIXA, quantidade: '2', fornecedor: 'João' });
  await expect(tituloDo(page, hoje)).toBeVisible();
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 2, de João`]);

  const { page: doAdmin } = await celular(browser, contas.admin);
  await abrir(doAdmin, 'admin');
  await doAdmin.getByLabel('Dia da coleta').fill(anteontem);
  await expect(tituloDo(doAdmin, anteontem)).toBeVisible();
  await expect.poll(() => linhas(doAdmin)).toEqual([`${CAIXA} 5, de Maria`]);
  await conferir(doAdmin, 'anteontem do admin');
  // A escolha continua ao ir a outra tela e voltar.
  await item(doAdmin, 'Pedidos').tap();
  await item(doAdmin, 'Coleta').tap();
  await expect(tituloDo(doAdmin, anteontem)).toBeVisible();
  await doAdmin.getByRole('button', { name: 'Voltar para hoje' }).tap();
  await expect(tituloDo(doAdmin, hoje)).toBeVisible();
});

test('sem internet: a última lista abre, e a linha leva a Lançar, sem Anular; com a rede de volta, Anular volta; sair e trocar de pessoa a apagam', async ({ browser }) => {
  const caio = await novaPessoa('Caio');
  await gravar(rui, { quantidade: 10 });
  const { page, context } = await celular(browser, rui);
  await abrir(page);
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 10, de João`]);
  await esperarApp(page);
  const guardada = () => page.evaluate(() => localStorage.getItem('coleta'));
  await expect.poll(guardada).toContain('"coletado":10');

  await context.setOffline(true);
  await page.goto(servidor.url + COLETA[1]);
  await estaNaTela(page, 'funcionario', COLETA);
  await expect(principal(page)).toContainText(/Sem internet\. Lista vista em \d\d\/\d\d, \d\d:\d\d\. Pode ter mudado\./);
  await expect(principal(page)).not.toContainText('é preciso internet');
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 10, de João`]);
  await expect(faixa(page)).toContainText(TEXTOS.semInternet);
  await conferir(page, 'coleta sem internet');
  await page.getByRole('link', { name: /^Tomate italiano/ }).tap();
  await estaNaTela(page, 'funcionario', LANCAR);
  await expect(principal(page)).toContainText('Sem internet. Pode lançar: fica guardado no aparelho e vai depois.');
  await expect(lancados(page)).toHaveText(/^10 de João, \d\d:\d\d, você$/);
  await conferir(page, 'lançar sem internet');
  // A de ontem não aparece como se fosse a de hoje.
  const boa = await guardada();
  await page.evaluate(([texto, ontem]) => localStorage.setItem('coleta', JSON.stringify({ ...JSON.parse(texto), valor: { ...JSON.parse(texto).valor, data: ontem } })), [boa, await diaDaqui(-1)]);
  await page.goto(servidor.url + COLETA[1]);
  await expect(principal(page)).toContainText('Sem conexão com o sistema.');
  await expect(principal(page).getByRole('listitem')).toHaveCount(0);
  await context.setOffline(false);
  await expect(page.getByRole('link', { name: /^Tomate italiano/ })).toBeVisible();
  await expect(principal(page)).not.toContainText('Sem internet');
  await page.getByRole('link', { name: /^Tomate italiano/ }).tap();
  await expect(lancados(page)).toContainText('Anular');

  await sair(page, rui);
  expect(await guardada()).toBeNull();
  // A sessão acaba sozinha, e outra pessoa entra no mesmo aparelho.
  await entrar(page, rui.telefone);
  await estaNaTela(page, 'funcionario', ['Hoje', '/equipe/hoje/']);
  await abrir(page);
  await expect.poll(guardada).toContain('Tomate');
  await context.clearCookies();
  await voltarParaFrente(page);
  await expect(titulo(page)).toHaveText('Entrar');
  await entrar(page, caio.telefone);
  await estaNaTela(page, 'cliente', ['Início', '/cliente/inicio/']);
  expect(await guardada()).toBeNull();
});

test('fornecedor desativado com a tela aberta é aceito, e some das opções seguintes', async ({ browser }) => {
  await sql("insert into fornecedores (nome) values ('Dona Rosa')");
  const { page } = await celular(browser, rui);
  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, CAIXA);
  await escolherFornecedor(page, 'Dona Rosa');
  await sql("update fornecedores set ativo = false where nome = 'Dona Rosa'");
  await lancarTudo(page, 'funcionario', { nome: CAIXA, quantidade: '1', fornecedor: 'Dona Rosa' });
  expect((await gravadas()).map(({ de }) => de)).toEqual(['Dona Rosa']);
  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, CAIXA);
  await expect(page.getByRole('button', { name: 'João', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'De quem' })).not.toContainText('Dona Rosa');
});
