// Fatia 1.5, critérios 14, 15, 17 e 18: "Preços do dia" e "Preço do item" no celular do admin, e o efeito no do cliente, com banco de verdade.
// O banco é só deste arquivo. A lista mostra os produtos de todos os testes: cada um cria os seus, só mexe neles e, no fim, eles são desativados.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, conferirTamanhos, esperarApp, semIds } = require('./helpers');
const { estaFora, voltarParaFrente } = require('./contas');
const { CATALOGO, REVISAR, PEDIDO, LONGO, principal, alerta, mais, campo, enviar, revisar, conferir, abrirLoja } = require('./loja');
const { estaNaTela, item } = require('./telas');

const PRECOS = ['Preços do dia', '/equipe/mais/precos/'];
const DO_ITEM = ['Preço do item', '/equipe/mais/precos/item/'];
const HOJE = ['Hoje', '/equipe/hoje/'];
const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const AGUARDANDO = ['Itens aguardando', '/equipe/pedidos/aguardando/'];
const INICIO = ['Início', '/cliente/inicio/'];
const ALTERAR = ['Alterar pedido', '/cliente/pedidos/alterar/'];
const DICA = 'O preço vale até você trocar. Trocar não muda item que já tem preço.';

let loja;
let contas, servidor, sql, criarProduto, precificar, novaPessoa, abrir;
let segundoAdmin;
const unidades = {};
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, criarProduto, precificar, novaPessoa, abrir } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  segundoAdmin = await contas.convidar('Segundo admin', 'admin');
  await contas.criarPelaApi(servidor.url, segundoAdmin);
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
});
const outros = [];
test.afterEach(async ({ context }) => {
  await Promise.all([context, ...outros.splice(0)].map((c) => c.close()));
  servidor.antes = null;
  // Nada fica esperando preço nem à venda para o próximo teste.
  await sql("update pedidos set status = 'cancelado'");
  await sql("update produtos set ativo = false where nome not in ('Tomate italiano', 'Rúcula')");
});
test.afterAll(() => loja?.fechar());

async function outroCelular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
const mandar = (context, metodo, caminho, data) => context.request[metodo](`${servidor.url}/api${caminho}`, { headers: { Origin: servidor.url }, data });

// Pedido pronto, sem passar pela tela, com o cookie de quem entrou. A quarta data: o horário limite não chega no meio do teste.
async function pedirPelaApi(context, { itens = [], digitados = [] }) {
  const { data: { datas, enderecos } } = await (await context.request.get(`${servidor.url}/api/opcoes-de-entrega`)).json();
  const itensDigitados = digitados.map((dados) => ({ unidadeId: unidades.Caixa, quantidade: 2, ...dados }));
  const res = await mandar(context, 'post', '/pedidos', { id: randomUUID(), dataEntrega: datas[3].data, enderecoId: enderecos[0].id, itens, itensDigitados });
  expect(res.status()).toBe(201);
  return (await res.json()).data.pedido;
}
// Um item aceito "só desta vez", sem preço. Devolve o pedido e o id do item.
let avulsos = 0;
async function avulso(doAdmin, dados = { nome: 'gilo' }) {
  const context = (await outroCelular(doAdmin.browser(), await novaPessoa(`Avulso ${(avulsos += 1)}`))).context;
  const pedido = await pedirPelaApi(context, { digitados: [dados] });
  const [{ id }] = pedido.itens;
  expect((await mandar(doAdmin, 'post', `/itens-aguardando/${id}/aceitar`, { versao: 1 })).status()).toBe(200);
  return { pedido, id };
}
async function lancarPelaApi(doAdmin, precos) {
  const res = await mandar(doAdmin, 'post', '/precos', { precos });
  expect([res.status(), (await res.json()).error]).toEqual([200, undefined]);
}
const daApi = async (context, { id }) => (await (await context.request.get(`${servidor.url}/api/pedidos/${id}`)).json()).data.pedido;
const precosDe = async (vinculo) => (await sql('select valor from precos where produto_unidade_id = $1 and cliente_id is null order by valido_desde', [vinculo])).map((p) => p.valor);
const resumoDe = ({ clienteId }) => sql('select total, pendencias::int from notas_resumo where cliente_id = $1', [clienteId]);
const posts = (fim) => servidor.pedidos.filter((p) => p.metodo === 'POST' && p.url.endsWith(fim)).length;
// As próximas respostas a esse endereço se perdem, com o servidor já tendo gravado.
function perderResposta(metodo, trecho) {
  servidor.antes = (req, res) => {
    if (req.method === metodo && req.url.startsWith(trecho)) res.end = () => res.destroy();
    return false;
  };
}

const botao = (page, name) => page.getByRole('button', { name, exact: true });
const salvarPrecos = (page) => botao(page, 'Salvar preços');
const pergunta = (page) => page.getByRole('dialog');
const confirmar = (page) => pergunta(page).getByRole('button', { name: 'Salvar', exact: true });
const preco = (page, nome) => page.getByLabel(`Preço em R$ de ${nome}`, { exact: true });
const linhaDoPreco = (page, nome) => principal(page).getByRole('listitem').filter({ has: preco(page, nome) });
const doItem = (page) => page.getByLabel(/^Preço de 1 /);
const buscar = (page) => page.getByLabel('Buscar produto');
const cartaoDe = (page, texto) => principal(page).getByRole('link').filter({ hasText: texto });
const linha = (page, nome) => principal(page).getByRole('listitem').filter({ hasText: nome });
const duasVezes = (alvo) => alvo.evaluate((b) => [b.click(), b.click()]);
async function abrirPrecos(browser, pessoa = contas.admin) {
  const celular = await outroCelular(browser, pessoa);
  await celular.page.goto(servidor.url + PRECOS[1]);
  await estaNaTela(celular.page, 'admin', PRECOS);
  await expect(salvarPrecos(celular.page)).toBeVisible();
  return celular;
}
// Visto por inteiro, sem o cabeçalho, o botão ou o menu por cima.
const aVista = (alvo) =>
  expect.poll(() => alvo.evaluate((el) => {
    const { top, bottom, left, width } = el.getBoundingClientRect();
    return [top + 2, bottom - 2].every((y) => el.contains(document.elementFromPoint(left + width / 2, y)));
  })).toBe(true);
// A pergunta aberta, com a letra normal e a 200%: cabe na largura, e os dois botões podem ser alcançados e tocados.
async function conferirPergunta(page, onde) {
  await conferirTamanhos(page, { semRolar: false });
  for (const letra of ['', '200%']) {
    await page.evaluate((tamanho) => (document.documentElement.style.fontSize = tamanho), letra);
    const medida = await pergunta(page).evaluate((d) => ({ sobra: d.scrollWidth - d.clientWidth, pagina: document.documentElement.scrollWidth, topo: d.getBoundingClientRect().top, fim: d.getBoundingClientRect().bottom }));
    expect([onde, letra, medida]).toEqual([onde, letra, { sobra: 0, pagina: 360, topo: expect.any(Number), fim: 740 }]);
    expect(medida.topo).toBeGreaterThanOrEqual(0);
    for (const nome of ['Salvar', 'Voltar']) {
      const alvo = pergunta(page).getByRole('button', { name: nome, exact: true });
      await alvo.scrollIntoViewIfNeeded();
      expect((await alvo.boundingBox()).height).toBeGreaterThanOrEqual(48);
      await aVista(alvo);
    }
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
}

test('18: o cliente pede sem preço e à mão; o admin aceita só desta vez, lança os preços e põe o do avulso; o cliente vê os valores; toque duplo grava uma vez', async ({ page, context, browser }) => {
  const couve = await criarProduto('Couve manteiga', 'Molho', null);
  const abobrinha = await criarProduto('Abobrinha', 'Kg', null);
  const ana = await novaPessoa('Ana');
  await abrir(page, context, ana);
  await mais(page, 'Couve manteiga, Molho').tap();
  await mais(page, 'Couve manteiga, Molho').tap();
  await campo(page, 'Abobrinha, Kg').fill('1,005');
  await page.getByRole('link', { name: 'Não encontrei o produto' }).tap();
  await page.getByLabel('Nome do produto').fill('gilo');
  await page.getByLabel('Unidade').selectOption('Caixa');
  await campo(page, 'gilo').fill('2');
  await page.getByLabel('Observação (opcional)').fill('bem verde');
  await botao(page, 'Colocar no pedido').tap();
  await estaNaTela(page, 'cliente', CATALOGO);
  await revisar(page);
  // Nos três itens e no total.
  await expect(principal(page).getByText('Preço a confirmar', { exact: true })).toHaveCount(4);
  // A quarta data: o horário limite não chega no meio do teste.
  await page.getByLabel('Data da entrega').selectOption({ index: 3 });
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  const id = new URL(page.url()).searchParams.get('id');
  expect(await resumoDe(ana)).toEqual([{ total: '0', pendencias: 3 }]);

  const { page: admin } = await outroCelular(browser, contas.admin);
  await admin.goto(servidor.url + AGUARDANDO[1]);
  await cartaoDe(admin, 'gilo').tap();
  await admin.getByRole('radio', { name: 'Aceitar só desta vez' }).check();
  await botao(admin, 'Salvar').tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  await item(admin, 'Mais').tap();
  await admin.getByRole('link', { name: 'Preços do dia' }).tap();
  await estaNaTela(admin, 'admin', PRECOS);
  await expect(principal(admin).getByRole('heading', { level: 2 })).toHaveText(['Só desta vez (1)', 'Itens esperando preço (2)', 'Outros produtos']);
  await expect(cartaoDe(admin, 'gilo')).toHaveText(/^gilo, 2 CaixaLoja de AnaEntrega .+, \d\d\/\d\d$/);
  await expect(principal(admin)).toContainText(DICA);
  await expect(linhaDoPreco(admin, 'Abobrinha, Kg')).toHaveText('Abobrinha, Kg1 item sem preçoPreço em R$Sem preço');
  await conferir(admin, 'preços do dia');
  await preco(admin, 'Couve manteiga, Molho').fill('2,5');
  await preco(admin, 'Abobrinha, Kg').fill('1');
  await salvarPrecos(admin).tap();
  await expect(admin.getByRole('dialog', { name: 'Salvar 2 preços?' })).toHaveAccessibleDescription('2 itens sem preço vão receber o valor. Item que já tem preço não muda.');
  await conferirPergunta(admin, 'salvar 2 preços');
  expect(posts('/api/precos')).toBe(0);
  await duasVezes(confirmar(admin));
  await expect(admin.getByText('2 preços salvos. 2 itens receberam preço.')).toBeVisible();
  await expect(pergunta(admin)).toHaveCount(0);
  await expect(principal(admin).getByRole('heading', { level: 2 })).toHaveText(['Só desta vez (1)', 'Outros produtos']);
  await expect(linhaDoPreco(admin, 'Couve manteiga, Molho')).toHaveText(/^Couve manteiga, MolhoPreço em R\$Desde \d\d\/\d\d, \d\d:\d\d$/);
  await conferir(admin, 'preços salvos');
  expect(posts('/api/precos')).toBe(1);
  expect([await precosDe(couve), await precosDe(abobrinha)]).toEqual([['2.50'], ['1.00']]);
  expect(await resumoDe(ana)).toEqual([{ total: '6.01', pendencias: 1 }]);

  await cartaoDe(admin, 'gilo').tap();
  await estaNaTela(admin, 'admin', DO_ITEM);
  for (const texto of ['gilo', '2 Caixa', 'Observação: bem verde', 'Loja de Ana']) await expect(principal(admin)).toContainText(texto);
  await doItem(admin).fill('75,00');
  await expect(principal(admin)).toContainText('Total R$ 150,00');
  await conferir(admin, 'preço do item');
  await duasVezes(botao(admin, 'Salvar'));
  await estaNaTela(admin, 'admin', PRECOS);
  await expect(admin.getByText('Preço salvo.')).toBeVisible();
  await expect(admin.getByText(/Só desta vez/)).toHaveCount(0);
  expect(servidor.pedidos.filter((p) => p.metodo === 'POST' && p.url.startsWith('/api/precos/itens/'))).toHaveLength(1);
  // Uma versão por aceitar e uma por pôr o preço. O lançamento não altera o pedido.
  expect(await sql('select count(*)::int as n from pedido_versoes where pedido_id = $1', [id])).toEqual([{ n: 2 }]);

  await voltarParaFrente(page);
  await expect(linha(page, 'Couve manteiga')).toHaveText('Couve manteigaMolho: 2 × R$ 2,50R$ 5,00');
  await expect(linha(page, 'Abobrinha')).toHaveText('AbobrinhaKg: 1,005 × R$ 1,00R$ 1,01');
  await expect(linha(page, 'gilo')).toContainText('R$ 150,00');
  // A tela, a API e o banco dizem o mesmo.
  await expect(principal(page)).toContainText('Total R$ 156,01');
  await expect(principal(page)).not.toContainText('a confirmar');
  await conferir(page, 'pedido com preços');
  expect(await daApi(context, { id })).toMatchObject({ totalCentavos: 15601, itensSemPreco: 0 });
  expect(await resumoDe(ana)).toEqual([{ total: '156.01', pendencias: 0 }]);
  for (const menu of ['Pedidos', 'Início']) {
    await item(page, menu).tap();
    await expect(principal(page)).toContainText(/Total R\$\s156,01/);
    await expect(principal(page)).not.toContainText('a confirmar');
  }
});

test('14: com a revisão aberta, o preço que nasceu e o que mudou avisam uma vez, e o próprio não; o catálogo e "Repetir" usam o novo', async ({ page, context, browser }) => {
  const [berinjela, quiabo, pepino] = [await criarProduto('Berinjela', 'Caixa', null), await criarProduto('Quiabo', 'Kg', '8.00'), await criarProduto('Pepino', 'Caixa', '40.00')];
  const bia = await novaPessoa('Bia');
  await precificar(pepino, '30.00', bia.clienteId);
  await abrir(page, context, bia);
  for (const nome of ['Berinjela, Caixa', 'Quiabo, Kg', 'Pepino, Caixa']) {
    await mais(page, nome).tap();
    await expect(campo(page, nome)).toHaveValue('1');
  }
  await revisar(page);
  await expect(principal(page)).toContainText('Total até agora R$ 38,00');
  await page.getByLabel('Data da entrega').selectOption({ index: 3 });
  const { context: doAdmin } = await outroCelular(browser, contas.admin);
  await lancarPelaApi(doAdmin, [
    { produtoUnidadeId: berinjela, valorCentavos: 5000 }, { produtoUnidadeId: quiabo, valorCentavos: 900, vistoCentavos: 800 }, { produtoUnidadeId: pepino, valorCentavos: 4500, vistoCentavos: 4000 },
  ]);
  await enviar(page).tap();
  await expect(alerta(page)).toHaveText('O preço mudou: Berinjela e Quiabo. Confira o valor e envie de novo.');
  await expect(linha(page, 'Berinjela')).toContainText('Preço novo: R$ 50,00');
  await expect(linha(page, 'Quiabo')).toContainText('Preço novo: R$ 9,00');
  await expect(linha(page, 'Pepino')).not.toContainText('Preço novo');
  await expect(principal(page)).toContainText('Total R$ 89,00');
  await conferir(page, 'preço mudou');
  expect(await loja.notasDe(bia)).toEqual([]);
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(principal(page)).toContainText('Total R$ 89,00');
  expect(await resumoDe(bia)).toEqual([{ total: '89.00', pendencias: 0 }]);

  await lancarPelaApi(doAdmin, [{ produtoUnidadeId: berinjela, valorCentavos: 5500, vistoCentavos: 5000 }]);
  await page.goto(servidor.url + INICIO[1]);
  await botao(page, 'Repetir último pedido').tap();
  await estaNaTela(page, 'cliente', REVISAR);
  await expect(principal(page)).toContainText('Total R$ 94,00');
  await page.getByLabel('Data da entrega').selectOption({ index: 3 });
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(principal(page)).toContainText('Total R$ 94,00');
  // O pedido anterior não mudou.
  expect(await sql('select preco_unitario from pedido_itens where produto_unidade_id = $1 order by 1', [berinjela])).toEqual([{ preco_unitario: '50.00' }, { preco_unitario: '55.00' }]);
  // Outro cliente vê o geral, e nunca o próprio da Bia.
  const { page: doCaio, context: celularDoCaio } = await outroCelular(browser, await novaPessoa('Caio'));
  await doCaio.goto(servidor.url + CATALOGO[1]);
  await expect(principal(doCaio)).toContainText('R$ 45,00');
  expect(semIds(await (await celularDoCaio.request.get(`${servidor.url}/api/catalogo`)).text())).not.toContain('3000');
});

test('15 e RN14: com "Alterar pedido" aberto, o lançamento não derruba a tela, e cada cliente recebe o seu preço', async ({ page, context, browser }) => {
  const vagem = await criarProduto('Vagem', 'Kg', null);
  const [duda, enzo] = [await novaPessoa('Duda'), await novaPessoa('Enzo')];
  await contas.entrarPelaApi(context, servidor.url, duda);
  const deDuda = await pedirPelaApi(context, { itens: [{ produtoUnidadeId: vagem, quantidade: 1 }] });
  const { context: doEnzo, page: telaDoEnzo } = await outroCelular(browser, enzo);
  const deEnzo = await pedirPelaApi(doEnzo, { itens: [{ produtoUnidadeId: vagem, quantidade: 1 }] });
  await precificar(vagem, '7.00', duda.clienteId);
  await page.goto(`${servidor.url}${ALTERAR[1]}?pedido=${deDuda.id}`);
  await campo(page, 'Vagem, Kg').fill('2,5');

  const { page: admin } = await abrirPrecos(browser);
  await expect(linhaDoPreco(admin, 'Vagem, Kg')).toHaveText('Vagem, Kg2 itens sem preçoPreço em R$Sem preço');
  await expect(preco(admin, 'Vagem, Kg')).toHaveValue('');
  await preco(admin, 'Vagem, Kg').fill('9');
  await salvarPrecos(admin).tap();
  await confirmar(admin).tap();
  await expect(admin.getByText('1 preço salvo. 2 itens receberam preço.')).toBeVisible();

  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(linha(page, 'Vagem')).toHaveText('VagemKg: 2,5 × R$ 7,00R$ 17,50');
  await telaDoEnzo.goto(`${servidor.url}${PEDIDO[1]}?id=${deEnzo.id}`);
  await expect(linha(telaDoEnzo, 'Vagem')).toHaveText('VagemKg: 1 × R$ 9,00R$ 9,00');
  expect([await resumoDe(duda), await resumoDe(enzo)]).toEqual([[{ total: '17.50', pendencias: 0 }], [{ total: '9.00', pendencias: 0 }]]);
  expect(await sql('select valor from precos where produto_unidade_id = $1 and cliente_id = $2', [vagem, duda.clienteId])).toEqual([{ valor: '7.00' }]);
});

test('17: busca, formatos, zero e campo errado; o primeiro toque em "Salvar preços" vale, e o errado escondido pela busca reaparece', async ({ browser }) => {
  const [maxixe, chuchu] = [await criarProduto('Maxixe', 'Caixa', '20.00', '15 kg'), await criarProduto('Chuchu', 'Caixa', null)];
  await sql("update produtos set categoria = 'Legumes' where nome = 'Maxixe'");
  const MAXIXE = 'Maxixe, Caixa (15 kg)';
  const CHUCHU = 'Chuchu, Caixa';
  const { page } = await abrirPrecos(browser);
  await buscar(page).fill('LEGUMES');
  await expect(page.getByLabel(/^Preço em R\$ de/)).toHaveCount(1);
  await expect(preco(page, MAXIXE)).toHaveValue('20,00');
  await buscar(page).fill('xuxu');
  await expect(principal(page)).toContainText('Nenhum produto encontrado para “xuxu”.');
  await conferir(page, 'busca vazia');
  await buscar(page).fill('');
  await salvarPrecos(page).tap();
  await expect(page.getByText('Nenhum preço para salvar.')).toBeFocused();
  await aVista(page.getByText('Nenhum preço para salvar.'));

  // O toque sai do campo e chega ao botão, com o aviso surgindo no meio.
  await preco(page, CHUCHU).tap();
  await page.keyboard.type('1.500');
  await salvarPrecos(page).tap();
  await expect(preco(page, CHUCHU)).toBeFocused();
  await expect(linhaDoPreco(page, CHUCHU)).toContainText('Use só números e vírgula, como 75,50.');
  await expect(pergunta(page)).toHaveCount(0);
  await aVista(preco(page, CHUCHU));
  await conferir(page, 'campo errado');
  // O primeiro toque em outro campo também vale.
  await preco(page, CHUCHU).tap();
  await preco(page, MAXIXE).tap();
  await expect(preco(page, MAXIXE)).toBeFocused();
  await buscar(page).fill('maxixe');
  await expect(preco(page, CHUCHU)).toHaveCount(0);
  await salvarPrecos(page).tap();
  await expect(preco(page, CHUCHU)).toBeFocused();
  await expect(preco(page, CHUCHU)).toHaveValue('1.500');
  await expect(buscar(page)).toHaveValue('');
  await aVista(preco(page, CHUCHU));
  for (const [texto, erro] of [['100000', 'Use um valor até R$ 99.999,99.'], ['7,5,0', 'Use só números e vírgula, como 75,50.']]) {
    await preco(page, CHUCHU).fill(texto);
    await salvarPrecos(page).tap();
    await expect(linhaDoPreco(page, CHUCHU)).toContainText(erro);
  }
  // Onde já havia preço, vazio é erro. Onde não havia, não.
  await preco(page, CHUCHU).fill('');
  await preco(page, MAXIXE).fill('');
  await salvarPrecos(page).tap();
  await expect(preco(page, MAXIXE)).toBeFocused();
  await expect(linhaDoPreco(page, MAXIXE)).toContainText('Digite o preço.');
  expect(await precosDe(chuchu)).toEqual([]);

  for (const [texto, mostrado] of [['75', '75,00'], ['75,5', '75,50'], ['75.50', '75,50'], ['1.234,50', '1.234,50']]) {
    await preco(page, CHUCHU).fill(texto);
    await preco(page, CHUCHU).blur();
    await expect(preco(page, CHUCHU)).toHaveValue(mostrado);
  }
  // Depois de corrigir, o primeiro toque abre a pergunta.
  await preco(page, MAXIXE).tap();
  await page.keyboard.type('0');
  await salvarPrecos(page).tap();
  await expect(page.getByRole('dialog', { name: 'Salvar 2 preços?' })).toHaveAccessibleDescription(`Item que já tem preço não muda. R$ 0,00 em ${MAXIXE}.`);
  // Enter logo depois não confirma: o foco está em "Voltar".
  const antes = posts('/api/precos');
  await page.keyboard.press('Enter');
  await expect(pergunta(page)).toBeHidden();
  expect(posts('/api/precos')).toBe(antes);
  await salvarPrecos(page).tap();
  await confirmar(page).tap();
  await expect(page.getByText('2 preços salvos.')).toBeVisible();
  expect([await precosDe(maxixe), await precosDe(chuchu)]).toEqual([['20.00', '0.00'], ['1234.50']]);
  await page.reload();
  await expect(preco(page, MAXIXE)).toHaveValue('0,00');
  await expect(preco(page, CHUCHU)).toHaveValue('1.234,50');
});

test('dois admins: o segundo é avisado na linha, nada do envio dele é gravado, o digitado fica, e salvar de novo grava; valor igual não é conflito', async ({ browser }) => {
  const [alho, cebola] = [await criarProduto('Alho', 'Caixa', '75.00'), await criarProduto('Cebola', 'Saco', null)];
  const { page: um } = await abrirPrecos(browser);
  const { page: dois } = await abrirPrecos(browser, segundoAdmin);
  await preco(um, 'Alho, Caixa').fill('90');
  await preco(um, 'Cebola, Saco').fill('30');
  await preco(dois, 'Alho, Caixa').fill('80');
  await salvarPrecos(dois).tap();
  await confirmar(dois).tap();
  await expect(dois.getByText('1 preço salvo.')).toBeVisible();

  await buscar(um).fill('cebola');
  await salvarPrecos(um).tap();
  await confirmar(um).tap();
  await expect(pergunta(um)).toHaveCount(0);
  await expect(linhaDoPreco(um, 'Alho, Caixa').getByRole('alert')).toHaveText('Outra pessoa mudou o preço: Alho. Confira e salve de novo.');
  await expect(linhaDoPreco(um, 'Alho, Caixa')).toContainText('Preço de agora: R$ 80,00');
  await expect(preco(um, 'Alho, Caixa')).toBeFocused();
  await aVista(preco(um, 'Alho, Caixa'));
  await expect(preco(um, 'Alho, Caixa')).toHaveValue('90,00');
  await expect(preco(um, 'Cebola, Saco')).toHaveValue('30,00');
  await conferir(um, 'preço já mudou');
  expect([await precosDe(alho), await precosDe(cebola)]).toEqual([['75.00', '80.00'], []]);
  await salvarPrecos(um).tap();
  await confirmar(um).tap();
  await expect(um.getByText('2 preços salvos.')).toBeVisible();
  await expect(um.getByText(/Preço de agora|Outra pessoa mudou/)).toHaveCount(0);
  expect([await precosDe(alho), await precosDe(cebola)]).toEqual([['75.00', '80.00', '90.00'], ['30.00']]);
  expect(await sql('select f.nome from precos p join perfis f on f.id = p.definido_por where p.produto_unidade_id = $1 order by p.valido_desde offset 1', [alho])).toEqual([{ nome: 'Segundo admin' }, { nome: 'Tio do Teste' }]);

  // A tela do outro ainda mostra 80. O mesmo valor que já vale não é conflito nem linha nova.
  await preco(dois, 'Alho, Caixa').fill('90');
  await salvarPrecos(dois).tap();
  await confirmar(dois).tap();
  await expect(dois.getByText('Os preços já estavam salvos.')).toBeVisible();
  expect(await precosDe(alho)).toHaveLength(3);
});

test('17: o digitado e a busca continuam ao ir a "Preço do item" e voltar, com a lista chegando de novo e com o lançamento de outra pessoa', async ({ browser }) => {
  const [inhame, cara] = [await criarProduto('Inhame', 'Caixa', '50.00'), await criarProduto('Cará', 'Caixa', null)];
  const { page, context } = await abrirPrecos(browser);
  await avulso(context, { nome: 'fruta do conde', observacao: 'madura' });
  await page.reload();
  await expect(cartaoDe(page, 'fruta do conde')).toBeVisible();
  await preco(page, 'Inhame, Caixa').fill('55');
  await preco(page, 'Cará, Caixa').fill('1.500');
  await cartaoDe(page, 'fruta do conde').tap();
  await estaNaTela(page, 'admin', DO_ITEM);
  // Vazio, o primeiro toque avisa. Corrigido, o primeiro toque salva.
  await botao(page, 'Salvar').tap();
  await expect(doItem(page)).toBeFocused();
  await expect(principal(page)).toContainText('Digite o preço.');
  await page.keyboard.type('1.500');
  await botao(page, 'Salvar').tap();
  await expect(principal(page)).toContainText('Use só números e vírgula, como 75,50.');
  await conferir(page, 'preço do item com erro');
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'admin', PRECOS);
  await expect(preco(page, 'Inhame, Caixa')).toHaveValue('55,00');
  await expect(preco(page, 'Cará, Caixa')).toHaveValue('1.500');
  await expect(linhaDoPreco(page, 'Cará, Caixa')).toContainText('Use só números e vírgula, como 75,50.');
  await buscar(page).fill('fruta');
  await cartaoDe(page, 'fruta do conde').tap();
  await doItem(page).fill('1.234,50');
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'admin', PRECOS);
  await expect(page.getByText('Preço salvo.')).toBeVisible();
  await expect(buscar(page)).toHaveValue('fruta');
  await buscar(page).fill('');
  await expect(preco(page, 'Inhame, Caixa')).toHaveValue('55,00');

  // A lista chega de novo com o campo em uso: o cursor e o texto ficam. O preço que outra pessoa mudou é mostrado, e o do campo não troca.
  const { context: doOutro } = await outroCelular(browser, segundoAdmin);
  await lancarPelaApi(doOutro, [{ produtoUnidadeId: inhame, valorCentavos: 6000, vistoCentavos: 5000 }]);
  await preco(page, 'Cará, Caixa').fill('15');
  await voltarParaFrente(page);
  await expect(linhaDoPreco(page, 'Inhame, Caixa')).toContainText('Preço de agora: R$ 60,00');
  await expect(preco(page, 'Inhame, Caixa')).toHaveValue('55,00');
  await expect(preco(page, 'Cará, Caixa')).toBeFocused();
  await page.keyboard.type(',5');
  await expect(preco(page, 'Cará, Caixa')).toHaveValue('15,5');
  await item(page, 'Pedidos').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await page.goBack();
  await expect(preco(page, 'Cará, Caixa')).toHaveValue('15,50');
  await expect(preco(page, 'Inhame, Caixa')).toHaveValue('55,00');
  expect([await precosDe(inhame), await precosDe(cara)]).toEqual([['50.00', '60.00'], []]);
});

test('sem internet e resposta perdida: o digitado fica, tentar de novo grava uma vez, e os itens são preenchidos uma vez', async ({ page: doCliente, context: cliente, browser }) => {
  const manga = await criarProduto('Manga', 'Caixa', '10.00');
  const uva = await criarProduto('Uva', 'Caixa', null);
  const flora = await novaPessoa('Flora');
  await contas.entrarPelaApi(cliente, servidor.url, flora);
  const pedido = await pedirPelaApi(cliente, { itens: [{ produtoUnidadeId: uva, quantidade: 2 }], digitados: [{ nome: 'gilo' }] });
  const { page, context } = await abrirPrecos(browser);
  await esperarApp(page);
  await preco(page, 'Manga, Caixa').fill('12');
  await preco(page, 'Uva, Caixa').fill('35,9');
  await context.setOffline(true);
  await salvarPrecos(page).tap();
  await confirmar(page).tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  await conferirPergunta(page, 'pergunta com erro');
  await pergunta(page).getByRole('button', { name: 'Voltar' }).tap();
  await expect(preco(page, 'Manga, Caixa')).toHaveValue('12,00');
  await expect(preco(page, 'Uva, Caixa')).toHaveValue('35,90');
  expect([await precosDe(manga), await precosDe(uva)]).toEqual([['10.00'], []]);
  await context.setOffline(false);

  perderResposta('POST', '/api/precos');
  await salvarPrecos(page).tap();
  // O erro da vez anterior não aparece ao abrir de novo.
  await expect(pergunta(page).getByRole('alert')).toHaveCount(0);
  await confirmar(page).tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await confirmar(page).tap();
  await expect(page.getByText('Os preços já estavam salvos.')).toBeVisible();
  await expect(preco(page, 'Manga, Caixa')).toHaveValue('12,00');
  expect([await precosDe(manga), await precosDe(uva)]).toEqual([['10.00', '12.00'], ['35.90']]);
  expect(await daApi(cliente, pedido)).toMatchObject({ totalCentavos: 7180, versao: 1 });

  // O mesmo em "Preço do item".
  const { id } = pedido.itens.find((i) => i.nomeDigitado);
  expect((await mandar(context, 'post', `/itens-aguardando/${id}/aceitar`, { versao: 1 })).status()).toBe(200);
  await page.goto(`${servidor.url}${DO_ITEM[1]}?id=${id}`);
  await doItem(page).fill('20');
  await context.setOffline(true);
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(doItem(page)).toHaveValue('20,00');
  await conferir(page, 'preço do item sem internet');
  await context.setOffline(false);
  perderResposta('POST', '/api/precos/itens/');
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText('Este item já tem preço.');
  expect(await daApi(cliente, pedido)).toMatchObject({ totalCentavos: 11180, itensSemPreco: 0, versao: 3 });
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'admin', PRECOS);
  await expect(page.getByText(/Só desta vez/)).toHaveCount(0);

  // Aberta sem internet, avisa e oferece tentar de novo. O item que já saiu tem a saída.
  await context.setOffline(true);
  await page.goto(servidor.url + PRECOS[1]);
  await expect(principal(page)).toHaveText(`${TEXTOS.semInternet}Tentar de novo`);
  await context.setOffline(false);
  // A internet voltou: a lista vem sozinha.
  await expect(preco(page, 'Uva, Caixa')).toHaveValue('35,90');
  await page.goto(`${servidor.url}${DO_ITEM[1]}?id=${id}`);
  await expect(principal(page)).toHaveText('Este item já tem preço ou saiu do pedido.Ver preços do dia');
  await conferir(page, 'item que saiu');
  await page.getByRole('link', { name: 'Ver preços do dia' }).tap();
  await estaNaTela(page, 'admin', PRECOS);
  await doCliente.close();
});

test('resposta perdida e a pergunta fechada: a lista mostra o que já vale, e não há o que salvar de novo', async ({ browser }) => {
  const kiwi = await criarProduto('Kiwi', 'Caixa', '10.00');
  const { page } = await abrirPrecos(browser);
  await preco(page, 'Kiwi, Caixa').fill('12');
  perderResposta('POST', '/api/precos');
  await salvarPrecos(page).tap();
  await confirmar(page).tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await pergunta(page).getByRole('button', { name: 'Voltar' }).tap();
  await voltarParaFrente(page);
  await expect(linhaDoPreco(page, 'Kiwi, Caixa')).toContainText('Preço de agora: R$ 12,00');
  await expect(preco(page, 'Kiwi, Caixa')).toHaveValue('12,00');
  await salvarPrecos(page).tap();
  await expect(page.getByText('Nenhum preço para salvar.')).toBeVisible();
  expect(await precosDe(kiwi)).toEqual(['10.00', '12.00']);
});

test('sessão encerrada com a tela aberta: vai para Entrar, e nada é gravado, nas duas telas', async ({ browser }) => {
  const figo = await criarProduto('Figo', 'Caixa', null);
  const { page, context } = await abrirPrecos(browser);
  const { pedido, id } = await avulso(context);
  const encerrar = () => sql("delete from sessoes where perfil_id in (select id from perfis where papel = 'admin')");
  await preco(page, 'Figo, Caixa').fill('10');
  await encerrar();
  await salvarPrecos(page).tap();
  await confirmar(page).tap();
  await estaFora(page);
  expect(await precosDe(figo)).toEqual([]);

  await contas.entrarPelaApi(context, servidor.url, contas.admin);
  await page.goto(`${servidor.url}${DO_ITEM[1]}?id=${id}`);
  await doItem(page).fill('10');
  await encerrar();
  await botao(page, 'Salvar').tap();
  await estaFora(page);
  expect(await sql('select preco_unitario from pedido_itens where pedido_id = $1', [pedido.id])).toEqual([{ preco_unitario: null }]);
});

test('18: nomes longos, muitos preços zero, em falta e desativado: tudo cabe em 360 px, também a 200% e com a pergunta aberta', async ({ browser, context: cliente }) => {
  const [{ nome: unidade }] = await sql("insert into unidades (nome) values ('Caixote de madeira reforçado') returning nome");
  const nomes = Array.from({ length: 12 }, (_, i) => `${LONGO}${LONGO} ${'ABCDEFGHIJKL'[i]}`);
  const conteudo = '30 bandejas de 500 g cada uma!';
  const vinculos = [];
  for (const nome of nomes) vinculos.push(await criarProduto(nome, unidade, null, conteudo));
  const gil = await novaPessoa('Gil');
  await sql('update clientes set nome = $2 where id = $1', [gil.clienteId, `Mercado ${LONGO}${LONGO}`]);
  await contas.entrarPelaApi(cliente, servidor.url, gil);
  const [{ id: unidadeId }] = await sql('select id from unidades where nome = $1', [unidade]);
  const pedido = await pedirPelaApi(cliente, { itens: vinculos.slice(0, 2).map((produtoUnidadeId) => ({ produtoUnidadeId, quantidade: 99999 })), digitados: [{ nome: 'W'.repeat(80), unidadeId, quantidade: 99999, observacao: 'M'.repeat(200) }] });
  await sql('update produtos set ativo = false, disponivel = false where nome = $1', [nomes[0]]);
  const { page, context } = await abrirPrecos(browser);
  const { id } = pedido.itens.find((i) => i.nomeDigitado);
  expect((await mandar(context, 'post', `/itens-aguardando/${id}/aceitar`, { versao: 1 })).status()).toBe(200);
  await page.reload();
  const rotulo = (nome) => `${nome}, ${unidade} (${conteudo})`;
  await expect(linhaDoPreco(page, rotulo(nomes[0]))).toContainText('1 item sem preçoDesativadoEm falta');
  await conferir(page, 'nomes longos');
  await preco(page, rotulo(nomes[0])).fill('x'.repeat(12));
  await salvarPrecos(page).tap();
  await expect(linhaDoPreco(page, rotulo(nomes[0]))).toContainText('Use só números e vírgula');
  await conferir(page, 'nomes longos com erro');
  for (const nome of nomes) await preco(page, rotulo(nome)).fill('0');
  await salvarPrecos(page).tap();
  await expect(page.getByRole('dialog', { name: 'Salvar 12 preços?' })).toHaveAccessibleDescription(new RegExp(`^2 itens sem preço vão receber o valor\\. .* R\\$\\s0,00 em ${LONGO}`));
  await conferirPergunta(page, 'doze zeros');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await confirmar(page).tap();
  await expect(page.getByText('12 preços salvos. 2 itens receberam preço.')).toBeVisible();
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  // O desativado sai da lista quando ninguém mais espera por ele.
  await expect(preco(page, rotulo(nomes[0]))).toHaveCount(0);

  await cartaoDe(page, 'WWW').tap();
  await estaNaTela(page, 'admin', DO_ITEM);
  await doItem(page).fill('99999,99');
  await expect(principal(page)).toContainText('Total R$ 9.999.899.000,01');
  await conferir(page, 'preço do item com nome longo');
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'admin', PRECOS);
  expect(await daApi(cliente, pedido)).toMatchObject({ totalCentavos: 999989900001, itensSemPreco: 0 });
  expect(await resumoDe(gil)).toEqual([{ total: '9999899000.01', pendencias: 0 }]);
});

test('muitos produtos: a lista abre, a busca e a digitação respondem, e salva o do começo e o do fim', async ({ browser }) => {
  await sql(`with novos as (insert into produtos (nome) select 'Lote ' || lpad(g::text, 3, '0') from generate_series(1, 300) g returning id)
    insert into produto_unidades (produto_id, unidade_id, principal) select n.id, u.id, u.nome = 'Caixa' from novos n cross join unidades u where u.nome in ('Caixa', 'Kg')`);
  const { page } = await abrirPrecos(browser);
  await expect(page.getByLabel(/^Preço em R\$ de Lote/)).toHaveCount(600);
  await preco(page, 'Lote 001, Caixa').tap();
  const antes = Date.now();
  await page.keyboard.type('123456,78');
  await expect(preco(page, 'Lote 001, Caixa')).toHaveValue('123456,78');
  const porTecla = (Date.now() - antes) / 9;
  expect(porTecla).toBeLessThan(300);
  await preco(page, 'Lote 001, Caixa').fill('10');
  await preco(page, 'Lote 300, Kg').fill('1.500');
  await buscar(page).fill('lote 15');
  // 150 a 159, 015, 115 e 215, em duas unidades.
  await expect(page.getByLabel(/^Preço em R\$ de/)).toHaveCount(26);
  await salvarPrecos(page).tap();
  await expect(preco(page, 'Lote 300, Kg')).toBeFocused();
  await aVista(preco(page, 'Lote 300, Kg'));
  await preco(page, 'Lote 300, Kg').fill('20');
  await salvarPrecos(page).tap();
  await expect(page.getByRole('dialog', { name: 'Salvar 2 preços?' })).toBeVisible();
  await confirmar(page).tap();
  await expect(page.getByText('2 preços salvos.')).toBeVisible();
  await aVista(page.getByText('2 preços salvos.'));
  expect(await sql("select p.nome, x.valor from precos x join produto_unidades v on v.id = x.produto_unidade_id join produtos p on p.id = v.produto_id where p.nome like 'Lote %' order by 1")).toEqual([{ nome: 'Lote 001', valor: '10.00' }, { nome: 'Lote 300', valor: '20.00' }]);
});

test('16: cliente e funcionário não abrem as telas, a API recusa os dois, e sem login vai para Entrar', async ({ page, context, browser }) => {
  const coco = await criarProduto('Coco', 'Caixa', null);
  const { context: doAdmin } = await outroCelular(browser, contas.admin);
  const { id } = await avulso(doAdmin);
  const rui = await contas.convidar('Rui', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
  const casos = [[await novaPessoa('Helena'), 'cliente', INICIO], [rui, 'funcionario', HOJE]];
  for (const [pessoa, papel, inicial] of casos) {
    const { page: dele, context: celular } = await outroCelular(browser, pessoa);
    const antes = servidor.pedidos.length;
    for (const caminho of [PRECOS[1], `${DO_ITEM[1]}?id=${id}`]) {
      await dele.goto(servidor.url + caminho);
      await estaNaTela(dele, papel, inicial);
    }
    expect(servidor.pedidos.slice(antes).filter((p) => p.url.startsWith('/api/precos'))).toEqual([]);
    const res = [await celular.request.get(`${servidor.url}/api/precos`), await mandar(celular, 'post', '/precos', { precos: [{ produtoUnidadeId: coco, valorCentavos: 1 }] }), await mandar(celular, 'post', `/precos/itens/${id}`, { valorCentavos: 1 })];
    expect(res.map((r) => r.status())).toEqual([403, 403, 403]);
  }
  expect((await context.request.get(`${servidor.url}/api/precos`)).status()).toBe(401);
  await page.goto(servidor.url + PRECOS[1]);
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === '/entrar/');
  expect(await precosDe(coco)).toEqual([]);
  expect(await sql('select preco_unitario from pedido_itens where id = $1', [id])).toEqual([{ preco_unitario: null }]);
});
