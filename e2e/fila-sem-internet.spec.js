// Etapa 1.10c: lançar a coleta sem internet. Servidor, banco, service worker e fila do aparelho de verdade, em 360 px.
const { test, expect } = require('@playwright/test');
const { esperarApp, conferirTamanhos, faixa, semIds } = require('./helpers');
const { voltarParaFrente, entrar, sair, abrirConta, botaoSair } = require('./contas');
const { LONGO, principal, campo, conferir } = require('./loja');
const { estaNaTela, item, titulo, anotarQuadros } = require('./telas');
const {
  COLETA, LANCAR, ENVIOS, CAIXA, abrirColetas, linhas, lancados, irLancar, lancar, escolherProduto, escreverProduto, escolherFornecedor, naFila, esperarFila,
} = require('./coletas');

let tudo;
let contas, servidor, sql, criarProduto, novaPessoa, rui, ana, celular, gravadas, diaDaqui, abrir;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, criarProduto, novaPessoa, rui, celular, gravadas, diaDaqui, abrir } = tudo);
  ana = await contas.convidar('Ana', 'funcionario');
  await contas.criarPelaApi(servidor.url, ana);
});
test.beforeEach(() => tudo.preparar());
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const HOJE = ['Hoje', '/equipe/hoje/'];
const esperando = (page) => page.getByRole('region', { name: /^Aguardando envio/ }).getByRole('listitem');
const horas = () => sql('select quantidade::float as qtd, motivo_anulacao as motivo, extract(epoch from lancado_em)::float as lancado, extract(epoch from recebido_em)::float as recebido from coletas order by recebido_em, id');
const lancamentos = () => servidor.pedidos.filter(({ metodo, url }) => metodo === 'POST' && url === '/api/coleta/lancamentos').length;
// Responde aos lançamentos no lugar do servidor.
function responder(status, texto) {
  servidor.antes = (req, res) => {
    if (req.method !== 'POST' || !req.url.startsWith('/api/coleta/')) return false;
    res.writeHead(status, { 'Content-Type': texto.startsWith('<') ? 'text/html' : 'application/json' }).end(texto);
    return true;
  };
}
const DEFEITO = [503, JSON.stringify({ success: false, error: { code: 'SISTEMA_OCUPADO', message: 'Tente de novo.' } })];
// Abre Coleta uma vez com internet: guarda a lista, as opções e as telas.
async function preparado(browser, pessoa, papel = 'funcionario') {
  const { page, context } = await celular(browser, pessoa);
  await abrir(page, papel);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('opcoes-da-coleta'))).not.toBeNull();
  await esperarApp(page);
  return { page, context };
}
// A pergunta aberta cabe na tela, com letra normal e a 200%.
async function conferirPergunta(page) {
  for (const letra of ['', '200%']) {
    await page.evaluate((t) => (document.documentElement.style.fontSize = t), letra);
    await expect(() => conferirTamanhos(page, { semRolar: false })).toPass({ timeout: 5000 });
    const { top, bottom, left, right } = await page.getByRole('dialog').evaluate((el) => el.getBoundingClientRect().toJSON());
    expect([top >= 0, bottom <= 740, left >= 0, right <= 360]).toEqual([true, true, true, true]);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
}
async function lancarUm(page, quantidade, { papel = 'funcionario', produto = CAIXA, fornecedor = 'João' } = {}) {
  await page.goto(servidor.url + LANCAR[1]);
  // Os avisos entram em cima e empurram a lista: um toque no meio disso cairia fora do produto.
  if (!(await page.evaluate(() => navigator.onLine))) {
    await expect(faixa(page)).toBeVisible();
    await expect(principal(page)).toContainText('Sem internet. Pode lançar');
  }
  await escolherProduto(page, produto);
  await campo(page, produto).fill(quantidade);
  await escolherFornecedor(page, fornecedor);
  await lancar(page).tap();
  await estaNaTela(page, papel, COLETA);
}

test('modo avião com o app aberto do zero: três lançamentos ficam guardados, e vão sozinhos, na ordem e com a hora do toque', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await preparado(browser, rui);
  await context.setOffline(true);
  await page.goto(servidor.url + COLETA[1]);
  await irLancar(page).tap();
  await expect(principal(page)).toContainText('Sem internet. Pode lançar: fica guardado no aparelho e vai depois.');
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('6');
  await escolherFornecedor(page, 'João');
  await conferir(page, 'lançar sem internet');
  // Toque duplo.
  await lancar(page).evaluate((el) => [el.click(), el.click()]);
  await estaNaTela(page, 'funcionario', COLETA);
  await expect(page.getByText('Lançado: 6 Caixa de Tomate italiano, de João.')).toBeVisible();
  await irLancar(page).tap();
  await escolherProduto(page, 'Tomate italiano, Kg');
  await campo(page, 'Tomate italiano, Kg').fill('0,3');
  await escolherFornecedor(page, 'Maria');
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  await irLancar(page).tap();
  await escreverProduto(page, 'Jiló', 'Caixa');
  await campo(page, 'Jiló, Caixa').fill('2');
  await escolherFornecedor(page, 'Maria');
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  await expect(page.getByText('3 aguardando envio')).toBeVisible();
  await expect(principal(page)).toContainText('Entram na soma e saem de A buscar quando chegarem.');
  await expect(principal(page)).toContainText('Nada lançado neste dia.');
  await expect(faixa(page)).toBeVisible();
  await conferir(page, 'coleta com as duas faixas');
  await page.screenshot({ path: test.info().outputPath('coleta-com-fila.png'), fullPage: true });
  const lancadoAte = Date.now() / 1000;

  // Fecha e abre, ainda sem internet, na tela Envios.
  await page.goto(servidor.url + ENVIOS[1]);
  await estaNaTela(page, 'funcionario', ENVIOS);
  await expect(esperando(page)).toHaveText([/^6 Caixa de Tomate italiano, de João/, /^0,3 Kg de Tomate italiano, de Maria/, /^2 Caixa de Jiló, de Maria/]);
  await expect(principal(page)).toContainText('Sem conexão. Está tudo guardado neste aparelho.');
  // A faixa da fila não se repete aqui.
  await expect(page.getByRole('link', { name: 'Ver envios' })).toHaveCount(0);
  await conferir(page, 'envios sem internet');
  await page.screenshot({ path: test.info().outputPath('envios.png'), fullPage: true });
  await page.goto(servidor.url + COLETA[1]);
  await page.getByRole('link', { name: 'Ver envios' }).tap();
  await estaNaTela(page, 'funcionario', ENVIOS);
  await page.waitForTimeout(3000);
  expect(await gravadas()).toEqual([]);

  await context.setOffline(false);
  await expect(principal(page)).toContainText('Tudo enviado.');
  expect((await gravadas()).map(({ nome, de, qtd, por }) => [nome, de, qtd, por])).toEqual([['Tomate italiano', 'João', 6, 'Rui'], ['Tomate italiano', 'Maria', 0.3, 'Rui'], ['Jiló', 'Maria', 2, 'Rui']]);
  for (const { lancado, recebido } of await horas()) {
    expect(lancado).toBeLessThan(lancadoAte + 2);
    expect(recebido - lancado).toBeGreaterThan(3);
  }
  await item(page, 'Coleta').tap();
  await expect.poll(() => linhas(page)).toEqual(['Jiló, Caixa 2, de Maria', `${CAIXA} 6, de João`, 'Tomate italiano, Kg 0,3, de Maria']);
  await conferir(page, 'envios e coleta de volta');
});

test('servidor fora com o celular dizendo que há internet: vai sozinho em até 20 segundos depois que ele volta', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page } = await preparado(browser, rui);
  await servidor.desligar();
  await lancarUm(page, '6');
  await expect(page.getByText('1 aguardando envio')).toBeVisible();
  await servidor.religar();
  await expect.poll(async () => (await gravadas()).length, { timeout: 25_000 }).toBe(1);
  await esperarFila(page);
  await expect(page.getByText(/aguardando envio/)).toHaveCount(0);
});

test('resposta perdida e defeitos do servidor: tudo espera, e a resposta que volta não duplica', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page } = await preparado(browser, rui);
  servidor.antes = (req, res) => {
    if (req.method === 'POST') res.end = () => res.destroy();
    return false;
  };
  await lancarUm(page, '6');
  await expect.poll(async () => (await gravadas()).length).toBe(1);
  for (const [status, texto] of [[500, '{"success":false,"error":{"code":"ERRO","message":"x"}}'], DEFEITO, [200, '<html>Entre no Wi-Fi</html>'], [404, '<html>Entre no Wi-Fi</html>']]) {
    responder(status, texto);
    const antes = lancamentos();
    await voltarParaFrente(page);
    await expect.poll(lancamentos).toBeGreaterThan(antes);
    await expect.poll(async () => (await naFila(page)).map(({ situacao }) => situacao)).toEqual(['aguardando']);
  }
  servidor.antes = null;
  await voltarParaFrente(page);
  await esperarFila(page);
  expect((await gravadas()).map(({ qtd }) => qtd)).toEqual([6]);
});

test('recusado: mostra o motivo, a faixa muda, tenta de novo e sai com "Tirar da lista"', async ({ browser }) => {
  test.setTimeout(90_000);
  const longo = `Sítio ${LONGO} dos Irmãos Oliveira`;
  await sql('insert into fornecedores (nome) values ($1) on conflict do nothing', [longo]);
  await criarProduto(`Abóbora ${LONGO}`, 'Caixa', null, 'com 12 bandejas de 500 g');
  const { page } = await preparado(browser, rui);
  responder(404, JSON.stringify({ success: false, error: { code: 'ITEM_NAO_ENCONTRADO', message: 'Este produto não existe mais no cadastro.', field: 'produtoUnidadeId' } }));
  await lancarUm(page, '99999', { produto: `Abóbora ${LONGO}, Caixa (com 12 bandejas de 500 g)`, fornecedor: longo });
  await expect(page.getByText('1 não foi aceito')).toBeVisible();
  responder(...DEFEITO);
  await lancarUm(page, '6');
  await expect(page.getByText('1 aguardando envio, 1 não foi aceito')).toBeVisible();
  await conferir(page, 'faixa com recusado');
  await page.screenshot({ path: test.info().outputPath('faixa-recusado.png') });
  await page.getByRole('link', { name: 'Ver envios' }).tap();
  await estaNaTela(page, 'funcionario', ENVIOS);
  const recusados = page.getByRole('region', { name: 'Não foram aceitos (1)' });
  await expect(recusados).toContainText('Este produto não existe mais no cadastro.');
  await expect(principal(page)).toContainText('O sistema está fora do ar. Está tudo guardado neste aparelho.');
  await conferir(page, 'envios com recusado');
  await page.screenshot({ path: test.info().outputPath('envios-recusado.png'), fullPage: true });
  const tirar = recusados.getByRole('button', { name: /^Tirar da lista/ });
  await tirar.tap();
  const pergunta = page.getByRole('dialog', { name: 'Tirar da lista?' });
  await conferirPergunta(page);
  await pergunta.getByRole('button', { name: 'Tirar da lista' }).tap();
  await expect(recusados).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Aguardando envio (1)' })).toBeFocused();
  servidor.antes = null;
  await page.getByRole('button', { name: 'Tentar de novo' }).tap();
  await expect(principal(page)).toContainText('Tudo enviado.');
  expect((await gravadas()).map(({ qtd }) => qtd)).toEqual([6]);
});

for (const semTrava of [false, true]) {
  test(`duas abas com cinco itens${semTrava ? ', sem navigator.locks' : ''}: cinco linhas`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { page, context } = await preparado(browser, rui);
    if (semTrava) await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'locks', { value: undefined }));
    responder(...DEFEITO);
    for (const quantidade of ['1', '2', '3', '4', '5']) await lancarUm(page, quantidade);
    const outra = await context.newPage();
    await outra.goto(servidor.url + ENVIOS[1]);
    await expect(esperando(outra)).toHaveCount(5);
    servidor.antes = null;
    await Promise.all([voltarParaFrente(page), voltarParaFrente(outra), outra.getByRole('button', { name: 'Tentar de novo' }).evaluate((el) => el.click())]);
    // Vale nas duas: a fila é uma só.
    await expect(principal(outra)).toContainText('Tudo enviado.');
    await esperarFila(page);
    const gravados = (await gravadas()).map(({ qtd }) => qtd);
    // Um envio que já tinha saído ainda recebe o defeito, e esse item vai depois dos outros.
    expect(gravados.sort()).toEqual([1, 2, 3, 4, 5]);
    await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 15, de João`]);
  });
}

test('a outra aba travada não segura a fila: envia em até 20 segundos', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await preparado(browser, rui);
  const travada = await context.newPage();
  await travada.goto(servidor.url + ENVIOS[1]);
  await estaNaTela(travada, 'funcionario', ENVIOS);
  await travada.evaluate(() => void navigator.locks.request('fila', () => new Promise(() => {})));
  await lancarUm(page, '6');
  await expect.poll(async () => (await gravadas()).length, { timeout: 30_000 }).toBe(1);
});

test('o mesmo lançamento nunca aparece duas vezes nem some, em nenhum quadro, com as respostas fora de ordem', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await celular(browser, rui);
  const vistos = await anotarQuadros(context);
  await abrir(page);
  const presas = [];
  servidor.antes = (req, res) => {
    if (req.url !== '/api/coleta' && req.method !== 'POST') return false;
    const atrasar = req.method === 'POST' ? 1500 : 400 * (3 - (presas.length % 3));
    presas.push(1);
    setTimeout(() => servidor.responder(req, res), atrasar);
    return true;
  };
  await irLancar(page).tap();
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('6');
  await escolherFornecedor(page, 'João');
  await lancar(page).tap();
  await expect(principal(page)).toContainText('Aguardando envio (1)');
  for (let i = 0; i < 4; i += 1) {
    await voltarParaFrente(page);
    await page.waitForTimeout(300);
  }
  await esperarFila(page);
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 6, de João`]);
  // Sem o aviso "Lançado: ...", que fica na moldura.
  const daLista = vistos.filter((t) => /^Coleta de |\nColeta de /.test(t) && t.includes('Lançado: ')).map((t) => t.replace(/Lançado: .+\./, '').replace(/\s+/g, ' '));
  const vezes = daLista.map((t) => Number(t.includes('6 Caixa de Tomate italiano, de João')) + Number(t.includes(`${CAIXA} 6, de João`)));
  expect(vezes.length).toBeGreaterThan(1);
  // O primeiro quadro pode ser de antes de o aparelho responder.
  expect([Math.max(...vezes), vezes.slice(vezes.indexOf(1)).includes(0)]).toEqual([1, false]);
});

test('relógio do celular 3 horas adiantado, e depois atrasado enquanto espera: a hora nunca fica no futuro', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await celular(browser, rui);
  const errado = (horasErradas) => page.clock.setSystemTime(Date.now() + horasErradas * 3_600_000);
  await page.clock.install();
  await errado(3);
  await abrir(page);
  await lancarUm(page, '1');
  await esperarFila(page);
  await esperarApp(page);
  await context.setOffline(true);
  await lancarUm(page, '2');
  const tocado = Date.now() / 1000;
  // Acertou o relógio com o item esperando.
  await errado(0);
  await context.setOffline(false);
  await voltarParaFrente(page);
  await esperarFila(page);
  const [certo, atrasado] = await horas();
  expect(certo.recebido - certo.lancado).toBeLessThan(5);
  expect([atrasado.qtd, atrasado.recebido - atrasado.lancado < 1, atrasado.lancado - tocado < 30]).toEqual([2, true, true]);
});

test('desfazer sem internet: há uma linha, anulada, com o motivo automático e fora da soma, também se a primeira resposta se perdeu', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await preparado(browser, rui);
  servidor.antes = (req, res) => {
    if (req.method === 'POST') res.end = () => res.destroy();
    return false;
  };
  await lancarUm(page, '6');
  await expect.poll(async () => (await gravadas()).length).toBe(1);
  await context.setOffline(true);
  servidor.antes = null;
  await lancarUm(page, '4');
  await page.goto(servidor.url + ENVIOS[1]);
  for (const qual of ['6', '4']) {
    await page.getByRole('button', { name: `Desfazer: ${qual} Caixa de Tomate italiano, de João` }).tap();
    const pergunta = page.getByRole('dialog', { name: 'Desfazer este lançamento?' });
    await expect(pergunta.getByRole('button', { name: 'Voltar' })).toBeFocused();
    if (qual === '6') await conferirPergunta(page);
    await pergunta.getByRole('button', { name: 'Desfazer' }).tap();
    await expect(pergunta).toBeHidden();
  }
  await expect(esperando(page)).toHaveText([/Desfeito\. Vai entrar como anulado\./, /Desfeito\. Vai entrar como anulado\./]);
  await expect(page.getByRole('button', { name: /^Desfazer/ })).toHaveCount(0);
  await conferir(page, 'desfeitos');
  await context.setOffline(false);
  await expect(principal(page)).toContainText('Tudo enviado.');
  expect((await gravadas()).map(({ qtd, motivo }) => [qtd, motivo])).toEqual([[6, 'Desfeito antes de ser enviado.'], [4, 'Desfeito antes de ser enviado.']]);
  await item(page, 'Coleta').tap();
  await expect(principal(page)).toContainText('Nada lançado neste dia.');
  await expect(page.getByRole('region', { name: 'Anulados (1)' })).toContainText(CAIXA);
});

test('desfazer um de anteontem: o funcionário é avisado para pedir ao dono, e o admin anula', async ({ browser }) => {
  test.setTimeout(90_000);
  for (const [pessoa, papel] of [[rui, 'funcionario'], [contas.admin, 'admin']]) {
    const { page, context } = await celular(browser, pessoa);
    await page.clock.install({ time: Date.now() - 2 * 86_400_000 });
    await abrir(page, papel);
    await esperarApp(page);
    await context.setOffline(true);
    await lancarUm(page, papel === 'admin' ? '4' : '6', { papel });
    await page.goto(servidor.url + ENVIOS[1]);
    await page.getByRole('button', { name: /^Desfazer: / }).tap();
    await page.getByRole('dialog').getByRole('button', { name: 'Desfazer' }).tap();
    await expect(esperando(page)).toContainText('Desfeito.');
    await page.clock.setSystemTime(Date.now());
    await context.setOffline(false);
    if (papel === 'admin') await expect(principal(page)).toContainText('Tudo enviado.');
    else {
      await expect(page.getByRole('region', { name: 'Não foram aceitos (1)' })).toContainText('Este lançamento foi gravado, e o prazo para você anular já passou. Peça ao dono para anular.');
      await conferir(page, 'prazo de anular');
      await page.getByRole('button', { name: /^Tirar da lista/ }).tap();
      await expect(page.getByRole('dialog')).toContainText('Ele está gravado e ainda conta. Só sai desta lista.');
    }
  }
  expect((await gravadas()).map(({ qtd, motivo }) => [qtd, motivo])).toEqual([[6, null], [4, 'Desfeito antes de ser enviado.']]);
  const anteontem = await diaDaqui(-2);
  expect(await sql("select ((lancado_em at time zone 'America/Sao_Paulo')::date)::text as dia from coletas")).toEqual([{ dia: anteontem }, { dia: anteontem }]);
});

test('Rui sai com pendência, e Ana entra no mesmo aparelho: não vê nem envia nada dele; Rui volta, e vai no nome dele', async ({ browser }) => {
  test.setTimeout(120_000);
  const { page, context } = await preparado(browser, rui);
  responder(...DEFEITO);
  await lancarUm(page, '777');
  await lancarUm(page, '888');
  await expect(page.getByText('2 aguardando envio')).toBeVisible();
  const vistos = await anotarQuadros(context);
  await sair(page, rui, { naoEnviados: 2 });
  expect(await page.evaluate(() => localStorage.getItem('opcoes-da-coleta'))).toBeNull();
  servidor.antes = null;
  const antes = lancamentos();
  await page.waitForTimeout(500);
  vistos.length = 0;
  await entrar(page, ana.telefone);
  await estaNaTela(page, 'funcionario', HOJE);
  for (const tela of [COLETA, LANCAR, ENVIOS, HOJE]) {
    await page.goto(servidor.url + tela[1]);
    await estaNaTela(page, 'funcionario', tela);
    await page.waitForTimeout(1200);
  }
  await expect(titulo(page)).toBeVisible();
  // `sair` confere o texto inteiro de Conta: sem aviso de pendência.
  await sair(page, ana);
  expect(vistos.length).toBeGreaterThan(3);
  expect(vistos.filter((t) => /777|888|aguardando envio|ainda não foi/.test(semIds(t)))).toEqual([]);
  expect([lancamentos() - antes, (await gravadas()).length]).toEqual([0, 0]);

  await entrar(page, rui.telefone);
  await estaNaTela(page, 'funcionario', HOJE);
  await esperarFila(page);
  expect((await gravadas()).map(({ qtd, por }) => [qtd, por])).toEqual([[777, 'Rui'], [888, 'Rui']]);
});

test('"Sair" sem internet falha: ainda dá para lançar ao reabrir, e chega uma vez; se a saída valeu sem resposta, as opções somem', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await preparado(browser, rui);
  const opcoes = () => page.evaluate(() => JSON.parse(localStorage.getItem('opcoes-da-coleta')));
  await context.setOffline(true);
  await abrirConta(page, rui);
  await botaoSair(page).tap();
  await expect(principal(page).getByRole('alert')).toContainText('Não foi possível sair.');
  expect((await opcoes()).saindo).toBe(true);
  await lancarUm(page, '6');
  await esperarFila(page, 1);
  await context.setOffline(false);
  await esperarFila(page);
  expect((await gravadas()).map(({ qtd, por }) => [qtd, por])).toEqual([[6, 'Rui']]);
  await expect.poll(async () => (await opcoes()).saindo).toBeUndefined();

  // A saída vale, a resposta se perde, e o app fecha.
  servidor.antes = (req, res) => {
    if (req.method === 'DELETE') res.end = () => res.destroy();
    return false;
  };
  await abrirConta(page, rui);
  await botaoSair(page).tap();
  await expect(principal(page).getByRole('alert')).toContainText('Não foi possível sair.');
  expect((await opcoes()).saindo).toBe(true);
  servidor.antes = null;
  await page.goto(servidor.url + LANCAR[1]);
  await expect(titulo(page)).toHaveText('Entrar');
  expect(await opcoes()).toBeNull();
});

test('a sessão passa a ser de Ana com a aba de Rui aberta: nada é gravado, e o item espera por Rui', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await preparado(browser, rui);
  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('6');
  await escolherFornecedor(page, 'João');
  // Só o cookie muda: a aba ainda mostra Rui.
  await contas.entrarPelaApi(context, servidor.url, ana);
  await lancar(page).tap();
  await expect.poll(lancamentos).toBeGreaterThan(0);
  await page.waitForLoadState('networkidle');
  expect([(await gravadas()).length, (await naFila(page)).map(({ situacao }) => situacao)]).toEqual([0, ['aguardando']]);
  await contas.entrarPelaApi(context, servidor.url, rui);
  await page.goto(servidor.url + COLETA[1]);
  await esperarFila(page);
  expect((await gravadas()).map(({ qtd, por }) => [qtd, por])).toEqual([[6, 'Rui']]);
});

test('sessão encerrada com item esperando: vai para Entrar e, ao entrar de novo, vai com a hora original', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page } = await preparado(browser, rui);
  responder(...DEFEITO);
  await lancarUm(page, '6');
  const tocado = Date.now() / 1000;
  await sql('delete from sessoes where perfil_id = (select id from perfis where telefone = $1)', [rui.telefone]);
  servidor.antes = null;
  await voltarParaFrente(page);
  await expect(titulo(page)).toHaveText('Entrar');
  expect([(await gravadas()).length, (await naFila(page)).length]).toEqual([0, 1]);
  await page.waitForTimeout(4000);
  await entrar(page, rui.telefone);
  await expect(item(page, 'Coleta')).toBeVisible();
  await esperarFila(page);
  const [k, ...mais] = await horas();
  expect([k.qtd, mais.length]).toEqual([6, 0]);
  expect(k.lancado).toBeLessThan(tocado + 1.5);
  expect(k.recebido - k.lancado).toBeGreaterThan(3);
});

test('IndexedDB bloqueado: com internet, lança normalmente', async ({ browser }) => {
  const { page } = await celular(browser, rui);
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('bloqueado', 'SecurityError');
    };
  });
  await lancarUm(page, '6');
  await expect(page.getByText('Lançado: 6 Caixa de Tomate italiano, de João.')).toBeVisible();
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 6, de João`]);
  await expect(lancados(page)).toHaveCount(0);
  expect(await gravadas()).toHaveLength(1);
});

test('o cliente não abre Envios, e o banco da fila não é criado', async ({ browser }) => {
  const { page } = await celular(browser, await novaPessoa('Iara'));
  await page.goto(servidor.url + ENVIOS[1]);
  await estaNaTela(page, 'cliente', ['Início', '/cliente/inicio/']);
  await page.getByRole('link', { name: 'Conta', exact: true }).tap();
  await expect(titulo(page)).toHaveText('Conta');
  await page.waitForLoadState('networkidle');
  expect(await naFila(page)).toBeNull();
});
