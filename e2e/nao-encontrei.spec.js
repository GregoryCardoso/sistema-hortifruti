// Fatia 1.4, critérios 7 a 17: "Não encontrei o produto" no celular do cliente e "Resolver item" no do admin, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, esperarApp } = require('./helpers');
const { criarSenha, estaDentro, sair, voltarParaFrente } = require('./contas');
const { CATALOGO, REVISAR, PEDIDO, LONGO, principal, alerta, mais, campo, irRevisar, enviar, rascunho, montar, revisar, conferir, abrirLoja } = require('./loja');
const { estaNaTela, item } = require('./telas');

const ESCREVER = ['Não encontrei o produto', '/cliente/catalogo/escrever/'];
const ALTERAR = ['Alterar pedido', '/cliente/pedidos/alterar/'];
const HOJE = ['Hoje', '/equipe/hoje/'];
const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const AGUARDANDO = ['Itens aguardando', '/equipe/pedidos/aguardando/'];
const RESOLVER = ['Resolver item', '/equipe/hoje/item/'];
const CAIXA = 'Tomate italiano, Caixa';
const MUDOU = 'Este pedido mudou depois que você abriu. Veja como ficou antes de salvar.';
const SAIU = 'Este item já foi resolvido ou saiu do pedido.Ver itens aguardando';
const OPCOES = { ligar: 'Ligar a um produto do catálogo', cadastrar: 'Cadastrar no catálogo', aceitar: 'Aceitar só desta vez', recusar: 'Recusar' };

let loja;
let contas, servidor, sql, criarProduto, novaPessoa, abrir;
const unidades = {};
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, criarProduto, novaPessoa, abrir } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  await criarProduto('Jiló', 'Caixa', '40.00', '15 kg');
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
});
const outros = [];
test.afterEach(async ({ context }) => {
  await Promise.all([context, ...outros.splice(0)].map((c) => c.close()));
  servidor.antes = null;
  // Nada fica aguardando para o próximo teste.
  await sql("update pedidos set status = 'cancelado'");
  await sql('update produtos set disponivel = true');
  await sql('update unidades set ativo = true');
});
test.afterAll(() => loja?.fechar());

async function outroCelular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
const celularDoAdmin = (browser) => outroCelular(browser, contas.admin);

const mandar = (context, metodo, caminho, data) => context.request[metodo](`${servidor.url}/api${caminho}`, { headers: { Origin: servidor.url }, data });
const escrito = (dados) => ({ nome: 'gilo', unidadeId: unidades.Caixa, quantidade: 2, ...dados });
// Pedido pronto, sem passar pela tela, com o cookie de quem entrou. A quarta data: o horário limite não chega no meio do teste.
async function pedirPelaApi(context, itensDigitados = [escrito()], { tomates = 0, observacao } = {}) {
  const { data: { datas, enderecos } } = await (await context.request.get(`${servidor.url}/api/opcoes-de-entrega`)).json();
  const itens = tomates ? [{ produtoUnidadeId: await loja.vinculo('Tomate italiano', 'Caixa'), quantidade: tomates, precoCentavos: 7500 }] : [];
  const res = await mandar(context, 'post', '/pedidos', { id: randomUUID(), dataEntrega: datas[3].data, enderecoId: enderecos[0].id, itens, itensDigitados, ...(observacao && { observacao }) });
  expect(res.status()).toBe(201);
  return (await res.json()).data.pedido;
}
const daApi = async (context, { id }) => (await (await context.request.get(`${servidor.url}/api/pedidos/${id}`)).json()).data.pedido;
const idDoItem = (pedido, nome) => pedido.itens.find((i) => i.nomeDigitado === nome).id;
const doItem = async (id) => (await sql('select situacao, nome, qtd_entregue::float as qtd, preco_unitario as preco from pedido_itens where id = $1', [id]))[0];
const versoesDe = async ({ id }) => (await sql('select count(*)::int as n from pedido_versoes where pedido_id = $1', [id]))[0].n;
const posts = (fim) => servidor.pedidos.filter((p) => p.metodo === 'POST' && p.url.endsWith(fim)).length;
// As próximas respostas a esse endereço se perdem, com o servidor já tendo gravado.
function perderResposta(metodo, trecho) {
  servidor.antes = (req, res) => {
    if (req.method === metodo && req.url.startsWith(trecho)) res.end = () => res.destroy();
    return false;
  };
}

const botao = (page, name) => page.getByRole('button', { name, exact: true });
const salvar = (page) => botao(page, 'Salvar');
const colocar = (page) => botao(page, 'Colocar no pedido');
const opcao = (page, forma) => page.getByRole('radio', { name: OPCOES[forma], exact: true });
const naoEncontrei = (page) => page.getByRole('link', { name: 'Não encontrei o produto' });
const cartaoDe = (page, texto) => principal(page).getByRole('link').filter({ hasText: texto });
const linha = (page, nome) => principal(page).getByRole('listitem').filter({ hasText: nome });
const duasVezes = (alvo) => alvo.evaluate((b) => [b.click(), b.click()]);

async function irEscrever(page) {
  await naoEncontrei(page).tap();
  await estaNaTela(page, 'cliente', ESCREVER);
  await expect(colocar(page)).toBeVisible();
}
async function escreverNaTela(page, { nome, unidade = 'Caixa', quantidade, observacao }) {
  await irEscrever(page);
  await page.getByLabel('Nome do produto').fill(nome);
  await page.getByLabel('Unidade').selectOption(unidade);
  if (quantidade) await campo(page, nome).fill(quantidade);
  if (observacao) await page.getByLabel('Observação (opcional)').fill(observacao);
  await colocar(page).tap();
  await estaNaTela(page, 'cliente', CATALOGO);
  await expect(page.getByText(`${nome} entrou no pedido.`)).toBeVisible();
}
async function abrirItem(page, id) {
  await page.goto(`${servidor.url}${RESOLVER[1]}?id=${id}`);
  await estaNaTela(page, 'admin', RESOLVER);
  await expect(salvar(page)).toBeVisible();
}
async function verPedido(page, { id }) {
  await page.goto(`${servidor.url}${PEDIDO[1]}?id=${id}`);
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(principal(page)).toContainText('Controle interno');
}
async function preencher(page, forma, valor) {
  await opcao(page, forma).check();
  if (forma === 'ligar') await page.getByLabel('Produto', { exact: true }).selectOption(valor);
  if (forma === 'cadastrar') await page.getByLabel('Nome do produto').fill(valor);
  if (forma === 'recusar') await page.getByLabel('Motivo').fill(valor);
}

test('17: buscar, não achar, escrever, enviar; o admin resolve das quatro formas; o cliente vê cada resultado; toque duplo grava uma vez', async ({ page, context, browser }) => {
  const ana = await novaPessoa('Ana');
  await abrir(page, context, ana);
  await mais(page, CAIXA).tap();
  await page.getByLabel('Buscar produto').fill('gilo');
  await expect(principal(page)).toContainText('Nenhum produto encontrado');
  await conferir(page, 'busca vazia');
  await irEscrever(page);
  await expect(page.getByLabel('Nome do produto')).toHaveValue('gilo');
  await expect(principal(page)).toContainText('Vamos conferir se temos. A resposta aparece no seu pedido.');
  await conferir(page, 'escrever');
  await page.getByLabel('Unidade').selectOption('Caixa');
  await mais(page, 'gilo').tap();
  await page.getByLabel('Observação (opcional)').fill('bem verde');
  await duasVezes(colocar(page));
  await estaNaTela(page, 'cliente', CATALOGO);
  await expect(page.getByText('gilo entrou no pedido.')).toBeVisible();
  await expect(page.getByLabel('Buscar produto')).toHaveValue('');
  await expect(irRevisar(page)).toHaveText('Revisar pedido (2 itens)');
  await escreverNaTela(page, { nome: 'Caqui rama forte', unidade: 'Kg', quantidade: '2,5' });
  await escreverNaTela(page, { nome: 'Taioba', unidade: 'Molho' });
  await escreverNaTela(page, { nome: 'Pitaya', observacao: 'só se for boa' });
  expect(posts('/api/pedidos')).toBe(0);
  await revisar(page);
  await expect(principal(page)).toContainText('Total até agora R$ 75,00');
  await expect(principal(page)).toContainText('4 itens com preço a confirmar');
  await conferir(page, 'revisar com escritos');
  await page.getByLabel('Data da entrega').selectOption({ index: 3 });
  await duasVezes(enviar(page));
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(principal(page).getByText('Aguardando confirmação')).toHaveCount(4);
  await conferir(page, 'pedido aguardando');
  expect(posts('/api/pedidos')).toBe(1);
  expect(await sql('select count(distinct p.id)::int as pedidos, count(i.id)::int as itens from notas n join pedidos p on p.nota_id = n.id join pedido_itens i on i.pedido_id = p.id where n.cliente_id = $1', [ana.clienteId])).toEqual([{ pedidos: 1, itens: 5 }]);
  const id = new URL(page.url()).searchParams.get('id');

  const { page: admin } = await celularDoAdmin(browser);
  await admin.goto(servidor.url);
  await estaNaTela(admin, 'admin', PEDIDOS);
  await expect(principal(admin).getByText('Aguardando', { exact: true })).toHaveCount(4);
  await conferir(admin, 'pedidos com itens aguardando');
  await admin.getByRole('link', { name: '4 itens aguardando', exact: true }).tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  await expect(principal(admin).getByRole('listitem')).toHaveCount(4);
  await expect(cartaoDe(admin, 'gilo')).toHaveText(/^gilo, 2 CaixaLoja de AnaEntrega .+, \d\d\/\d\dObservação: bem verde$/);
  await expect(cartaoDe(admin, 'Caqui')).toHaveText(/^Caqui rama forte, 2,5 Kg/);
  await conferir(admin, 'itens aguardando');
  const casos = [
    ['gilo', 'ligar', 'Jiló'], ['Caqui rama forte', 'cadastrar', 'Caqui'], ['Taioba', 'aceitar'], ['Pitaya', 'recusar', 'Não achamos esta semana'],
  ];
  for (const [i, [nome, forma, valor]] of casos.entries()) {
    await cartaoDe(admin, nome).tap();
    await estaNaTela(admin, 'admin', RESOLVER);
    await expect(admin.getByRole('radio', { checked: true })).toHaveCount(0);
    if (i === 0) for (const texto of ['gilo', '2 Caixa', 'Observação: bem verde', 'Loja de Ana', 'Rua das Flores, 10']) await expect(principal(admin)).toContainText(texto);
    if (forma === 'cadastrar') {
      await opcao(admin, forma).check();
      await expect(admin.getByLabel('Nome do produto')).toHaveValue(nome);
    }
    await preencher(admin, forma, valor);
    await conferir(admin, `resolver, ${forma}`);
    await duasVezes(salvar(admin));
    await estaNaTela(admin, 'admin', AGUARDANDO);
    await expect(admin.getByText('Item resolvido.')).toBeVisible();
    await expect(cartaoDe(admin, nome)).toHaveCount(0);
    await expect(principal(admin).getByRole('listitem')).toHaveCount(3 - i);
    expect(posts(`/${forma}`)).toBe(1);
  }
  await expect(principal(admin)).toContainText('Nenhum item aguardando.');
  await conferir(admin, 'itens aguardando, vazio');
  expect(await versoesDe({ id })).toBe(4);
  await admin.goto(`${servidor.url}/equipe/mais/produtos/`);
  await expect(principal(admin)).toContainText('Caqui');

  await voltarParaFrente(page);
  await expect(linha(page, 'Jiló')).toHaveText('JilóVocê escreveu: giloCaixa (15 kg): 2 × R$ 40,00Observação: bem verdeR$ 80,00');
  await expect(linha(page, 'Caqui')).toHaveText('CaquiVocê escreveu: Caqui rama forteKg: 2,5Preço a confirmar');
  await expect(linha(page, 'Taioba')).toHaveText('TaiobaMolho: 1Preço a confirmar');
  await expect(linha(page, 'Pitaya')).toHaveText('PitayaCaixa: 1Observação: só se for boaNão atendidoMotivo: Não achamos esta semana');
  await expect(principal(page).getByText('Aguardando confirmação')).toHaveCount(0);
  // 16: a tela, a API e o banco dizem o mesmo.
  await expect(principal(page)).toContainText('Total até agora R$ 155,00');
  await expect(principal(page)).toContainText('2 itens com preço a confirmar');
  await conferir(page, 'pedido resolvido');
  expect(await daApi(context, { id })).toMatchObject({ totalCentavos: 15500, itensSemPreco: 2, quantosItens: 4 });
  expect(await sql('select total, pendencias::int from notas_resumo where cliente_id = $1', [ana.clienteId])).toEqual([{ total: '155.00', pendencias: 2 }]);
  await item(page, 'Pedidos').tap();
  await expect(principal(page)).toContainText(/4 itens\s*Total até agora R\$\s155,00\s*2 itens com preço a confirmar/);
  await item(page, 'Início').tap();
  await expect(principal(page)).toContainText(/Total até agora R\$\s155,00\s*2 itens com preço a confirmar/);
  await item(page, 'Catálogo').tap();
  await expect(principal(page).getByRole('heading', { name: 'Caqui', exact: true })).toBeVisible();
});

test('17: o primeiro toque no botão vale, mesmo com um campo errado, em "Não encontrei o produto" e em cada opção de "Resolver item"', async ({ page, context, browser }) => {
  await abrir(page, context, await novaPessoa('Bia'));
  await irEscrever(page);
  await colocar(page).tap();
  await expect(page.getByLabel('Nome do produto')).toBeFocused();
  await expect(principal(page)).toContainText('Escreva o nome do produto.');
  await expect(principal(page)).toContainText('Escolha a unidade.');
  await conferir(page, 'escrever com erros');
  await page.getByLabel('Nome do produto').fill('gilo');
  await colocar(page).tap();
  await expect(page.getByLabel('Unidade')).toBeFocused();
  await page.getByLabel('Unidade').selectOption('Caixa');
  await campo(page, 'gilo').fill('1,5');
  await colocar(page).tap();
  await expect(campo(page, 'gilo')).toBeFocused();
  await expect(principal(page)).toContainText('Use um número inteiro, como 2.');
  await conferir(page, 'escrever com quantidade errada');
  expect(await rascunho(page)).toBeNull();
  // O mesmo 1,5 serve em Kg, e o toque seguinte já coloca.
  await page.getByLabel('Unidade').selectOption('Kg');
  await colocar(page).tap();
  await estaNaTela(page, 'cliente', CATALOGO);
  expect((await rascunho(page)).valor.digitados).toMatchObject([{ nome: 'gilo', unidade: 'Kg', quantidade: 1.5 }]);

  const pedido = await pedirPelaApi(context);
  const { page: admin } = await celularDoAdmin(browser);
  const id = idDoItem(pedido, 'gilo');
  await abrirItem(admin, id);
  await salvar(admin).tap();
  await expect(principal(admin)).toContainText('Escolha o que fazer.');
  await conferir(admin, 'resolver sem escolher');
  await opcao(admin, 'recusar').check();
  await expect(principal(admin)).not.toContainText('Escolha o que fazer.');
  await admin.getByLabel('Motivo').fill('  ');
  await salvar(admin).tap();
  await expect(admin.getByLabel('Motivo')).toBeFocused();
  await expect(principal(admin)).toContainText('Preencha este campo.');
  await conferir(admin, 'motivo vazio');
  await opcao(admin, 'cadastrar').check();
  await admin.getByLabel('Nome do produto').fill('JILO');
  await salvar(admin).tap();
  await expect(admin.getByLabel('Nome do produto')).toBeFocused();
  await expect(admin.getByLabel('Nome do produto')).toHaveValue('JILO');
  await conferir(admin, 'nome repetido');
  await opcao(admin, 'ligar').check();
  await salvar(admin).tap();
  await expect(admin.getByLabel('Produto', { exact: true })).toBeFocused();
  await expect(principal(admin)).toContainText('Escolha o produto.');
  await admin.getByLabel('Produto', { exact: true }).selectOption('Jiló');
  await sql("update produtos set disponivel = false where nome = 'Jiló'");
  await salvar(admin).tap();
  await expect(principal(admin)).toContainText('Jiló está em falta ou desativado. Mude em Produtos ou escolha outro.');
  await expect(admin.getByLabel('Produto', { exact: true })).toBeFocused();
  await conferir(admin, 'produto em falta');
  expect(await doItem(id)).toMatchObject({ situacao: 'aguardando' });
  // O que foi escrito em cada opção continua, e o primeiro toque depois do erro grava.
  await opcao(admin, 'recusar').check();
  await admin.getByLabel('Motivo').fill('Fora de época');
  await salvar(admin).tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  expect(await doItem(id)).toMatchObject({ situacao: 'recusado', qtd: 0 });
});

test('17: nomes longos e letra a 200% nas telas novas e nas situações do pedido', async ({ page, context, browser }) => {
  const rua = `${LONGO}${LONGO} ${'com nome comprido '.repeat(3)}`.trim();
  const lia = await novaPessoa('Lia', { ruas: [rua] });
  await sql('update clientes set nome = $2 where id = $1', [lia.clienteId, `Mercado ${LONGO}${LONGO}`]);
  const [{ id: unidadeId, nome: unidade }] = await sql("insert into unidades (nome) values ('Caixote de madeira reforçado') returning id, nome");
  const produto = `${LONGO}${LONGO} italiano`;
  await criarProduto(produto, unidade, '99999999.99', '30 bandejas de 500 g cada uma!');
  // Nome sem nenhum espaço, no tamanho máximo.
  const nomes = ['W', 'X', 'Y', 'Z'].map((letra) => letra.repeat(80));
  const observacao = 'M'.repeat(200);
  await abrir(page, context, lia);
  await escreverNaTela(page, { nome: nomes[0], unidade, quantidade: '99999', observacao });
  await conferir(page, 'catálogo com o aviso de que entrou');
  await irEscrever(page);
  await page.getByLabel('Nome do produto').fill(nomes[1]);
  await page.getByLabel('Unidade').selectOption(unidade);
  await conferir(page, 'escrever com nome longo');
  await page.goto(servidor.url + CATALOGO[1]);
  await revisar(page);
  await conferir(page, 'revisar com nome longo');

  const pedido = await pedirPelaApi(context, nomes.map((nome) => ({ nome, unidadeId, quantidade: 99999, observacao })), { observacao });
  await verPedido(page, pedido);
  await conferir(page, 'pedido aguardando com nome longo');
  const { page: admin } = await celularDoAdmin(browser);
  await admin.goto(servidor.url + AGUARDANDO[1]);
  await expect(cartaoDe(admin, nomes[3])).toBeVisible();
  await conferir(admin, 'itens aguardando com nome longo');
  const valores = { ligar: produto, cadastrar: `Novo ${'K'.repeat(75)}`, recusar: 'V'.repeat(200) };
  for (const [i, forma] of Object.keys(OPCOES).entries()) {
    await abrirItem(admin, idDoItem(pedido, nomes[i]));
    if (i === 0) await conferir(admin, 'resolver com nome longo, sem escolher');
    await preencher(admin, forma, valores[forma]);
    await conferir(admin, `resolver com nome longo, ${forma}`);
    await salvar(admin).tap();
    await estaNaTela(admin, 'admin', AGUARDANDO);
  }
  await verPedido(page, pedido);
  await expect(principal(page)).toContainText('Não atendido');
  await expect(principal(page)).toContainText(`Você escreveu: ${nomes[0]}`);
  await conferir(page, 'pedido resolvido com nome longo');
  await page.getByRole('link', { name: 'Alterar pedido' }).tap();
  await estaNaTela(page, 'cliente', ALTERAR);
  await expect(salvar(page)).toBeVisible();
  await conferir(page, 'alterar com nome longo');
  await sql('update produtos set ativo = false where nome = any($1)', [[produto, valores.cadastrar]]);
});

test('sem internet e resposta perdida ao resolver: nada do que foi digitado some, e grava uma vez', async ({ context, browser }) => {
  await contas.entrarPelaApi(context, servidor.url, await novaPessoa('Caio'));
  const pedido = await pedirPelaApi(context, [escrito({ nome: 'recusado' }), escrito({ nome: 'cadastrado' })]);
  const { page: admin, context: doAdmin } = await celularDoAdmin(browser);
  await abrirItem(admin, idDoItem(pedido, 'recusado'));
  await esperarApp(admin);
  await preencher(admin, 'recusar', 'Fora de época');
  await doAdmin.setOffline(true);
  await salvar(admin).tap();
  await expect(alerta(admin)).toHaveText(TEXTOS.semInternet);
  await expect(admin.getByLabel('Motivo')).toHaveValue('Fora de época');
  await expect(opcao(admin, 'recusar')).toBeChecked();
  await conferir(admin, 'resolver sem internet');
  expect(await versoesDe(pedido)).toBe(0);
  await doAdmin.setOffline(false);
  await salvar(admin).tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  await expect(cartaoDe(admin, 'cadastrado')).toBeVisible();
  await expect(cartaoDe(admin, 'recusado')).toHaveCount(0);
  expect(await sql('select e.motivo from nota_edicoes e join pedido_itens i on i.id = e.pedido_item_id where i.pedido_id = $1', [pedido.id])).toEqual([{ motivo: 'Fora de época' }]);

  await cartaoDe(admin, 'cadastrado').tap();
  await preencher(admin, 'cadastrar', 'Só um produto');
  perderResposta('POST', '/api/itens-aguardando');
  await salvar(admin).tap();
  await expect(alerta(admin)).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await salvar(admin).tap();
  await expect(alerta(admin)).toHaveText('Este item já foi resolvido.');
  await expect(admin.getByLabel('Nome do produto')).toHaveValue('Só um produto');
  await conferir(admin, 'já resolvido');
  expect(await sql("select count(*)::int as n from produtos where nome = 'Só um produto'")).toEqual([{ n: 1 }]);
  expect(await versoesDe(pedido)).toBe(2);
  // Voltar mostra a lista certa.
  await admin.getByRole('link', { name: 'Voltar' }).tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  await expect(principal(admin)).toContainText('Nenhum item aguardando.');

  // Aberta sem internet, avisa e deixa tentar de novo.
  await doAdmin.setOffline(true);
  await admin.goto(`${servidor.url}${RESOLVER[1]}?id=${idDoItem(pedido, 'recusado')}`);
  await expect(principal(admin)).toHaveText(`${TEXTOS.semInternet}Tentar de novo`);
  await doAdmin.setOffline(false);
  await botao(admin, 'Tentar de novo').tap();
  await expect(principal(admin)).toHaveText(SAIU);
  await conferir(admin, 'item que saiu');
  await admin.getByRole('link', { name: 'Ver itens aguardando' }).tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
});

test('sem internet e resposta perdida ao enviar com item escrito à mão: um pedido só, e com mudança no meio, avisa', async ({ page, context }) => {
  const dora = await novaPessoa('Dora');
  await abrir(page, context, dora);
  await escreverNaTela(page, { nome: 'gilo' });
  await esperarApp(page);
  await revisar(page);
  await context.setOffline(true);
  await enviar(page).tap();
  await expect(alerta(page)).toHaveText(`${TEXTOS.semInternet}Seu pedido continua salvo neste aparelho.`);
  await expect(campo(page, 'gilo, Caixa')).toHaveValue('1');
  await context.setOffline(false);
  perderResposta('POST', '/api/pedidos');
  await enviar(page).tap();
  await expect(alerta(page)).toHaveText(`${TEXTOS.semInternet}Seu pedido continua salvo neste aparelho.`);
  servidor.antes = null;
  await mais(page, 'gilo, Caixa').tap();
  await expect(campo(page, 'gilo, Caixa')).toHaveValue('2');
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(page.getByText('Este pedido já tinha sido enviado, sem as últimas mudanças. Confira como ficou.')).toBeVisible();
  await expect(linha(page, 'gilo')).toHaveText('giloCaixa: 1Aguardando confirmaçãoPreço a confirmar');
  expect((await loja.notasDe(dora)).map((n) => n.pedidos)).toEqual([1]);
  expect(await rascunho(page)).toBeNull();
});

test('8: o cliente muda, tira e cancela com a tela do admin aberta; "Ver como ficou" traz a quantidade nova, também depois de falhar sem internet', async ({ page, context, browser }) => {
  await contas.entrarPelaApi(context, servidor.url, await novaPessoa('Eva'));
  const pedido = await pedirPelaApi(context, [escrito({ nome: 'muda' }), escrito({ nome: 'sai' })]);
  const { page: admin, context: doAdmin } = await celularDoAdmin(browser);
  await abrirItem(admin, idDoItem(pedido, 'muda'));
  await preencher(admin, 'recusar', 'Só temos uma');

  await page.goto(`${servidor.url}${ALTERAR[1]}?pedido=${pedido.id}`);
  await campo(page, 'muda, Caixa').fill('7');
  await salvar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await salvar(admin).tap();
  await expect(alerta(admin)).toHaveText(MUDOU);
  await expect(admin.getByLabel('Motivo')).toHaveValue('Só temos uma');
  await conferir(admin, 'pedido mudou');
  await doAdmin.setOffline(true);
  await botao(admin, 'Ver como ficou').tap();
  await expect(principal(admin)).toContainText(`Não foi possível ver como ficou. ${TEXTOS.semInternet}`);
  await expect(admin.getByLabel('Motivo')).toHaveValue('Só temos uma');
  await conferir(admin, 'falha ao ver como ficou');
  await doAdmin.setOffline(false);
  await botao(admin, 'Ver como ficou').tap();
  await expect(principal(admin)).toContainText('7 Caixa');
  await expect(alerta(admin)).toHaveCount(0);
  await preencher(admin, 'aceitar');
  await salvar(admin).tap();
  await estaNaTela(admin, 'admin', AGUARDANDO);
  expect(await doItem(idDoItem(pedido, 'muda'))).toMatchObject({ situacao: 'ok', qtd: 7 });

  // Tira o item.
  await cartaoDe(admin, 'sai').tap();
  await preencher(admin, 'cadastrar', 'Não pode nascer');
  await page.goto(`${servidor.url}${ALTERAR[1]}?pedido=${pedido.id}`);
  await botao(page, 'Tirar sai, Caixa').tap();
  await salvar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await salvar(admin).tap();
  await expect(alerta(admin)).toHaveText('Este item não está mais no pedido.');
  await conferir(admin, 'item saiu do pedido');

  // Cancela o pedido.
  const outro = await pedirPelaApi(context, [escrito({ nome: 'cancelado' })]);
  await abrirItem(admin, idDoItem(outro, 'cancelado'));
  await preencher(admin, 'cadastrar', 'Não pode nascer');
  await verPedido(page, outro);
  await botao(page, 'Cancelar pedido').tap();
  await botao(page, 'Sim, cancelar').tap();
  await estaNaTela(page, 'cliente', ['Pedidos', '/cliente/pedidos/']);
  await salvar(admin).tap();
  await expect(alerta(admin)).toHaveText('O pedido foi cancelado ou a nota já foi fechada.');
  expect(await sql("select 1 from produtos where nome = 'Não pode nascer'")).toEqual([]);
  await admin.reload();
  await expect(principal(admin)).toHaveText(SAIU);
  // Cancelado, o item não espera mais nada.
  await verPedido(page, outro);
  await expect(principal(page)).not.toContainText('Aguardando confirmação');
});

test('8 e 9: dois admins no mesmo item e o cliente alterando: quem chega depois é avisado e nada se perde', async ({ page, context, browser }) => {
  await contas.entrarPelaApi(context, servidor.url, await novaPessoa('Fábio'));
  const pedido = await pedirPelaApi(context, undefined, { tomates: 1 });
  const id = idDoItem(pedido, 'gilo');
  const segundo = await contas.convidar('Segundo admin', 'admin');
  await contas.criarPelaApi(servidor.url, segundo);
  const [um, dois] = [(await celularDoAdmin(browser)).page, (await outroCelular(browser, segundo)).page];
  await abrirItem(um, id);
  await abrirItem(dois, id);
  await page.goto(`${servidor.url}${ALTERAR[1]}?pedido=${pedido.id}`);
  await campo(page, 'gilo, Caixa').fill('9');
  await preencher(um, 'ligar', 'Jiló');
  await preencher(dois, 'recusar', 'Cheguei depois');
  await salvar(um).tap();
  await estaNaTela(um, 'admin', AGUARDANDO);
  await salvar(dois).tap();
  await expect(alerta(dois)).toHaveText('Este item já foi resolvido.');
  await expect(dois.getByLabel('Motivo')).toHaveValue('Cheguei depois');

  await salvar(page).tap();
  await expect(alerta(page)).toHaveText(MUDOU);
  await expect(campo(page, 'gilo, Caixa')).toHaveValue('9');
  await botao(page, 'Ver como ficou').tap();
  await expect(campo(page, 'Jiló, Caixa')).toHaveValue('2');
  await campo(page, 'Jiló, Caixa').fill('3');
  await expect(principal(page)).toContainText('Total R$ 195,00');
  await salvar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  expect(await doItem(id)).toEqual({ situacao: 'ok', nome: 'Jiló', qtd: 3, preco: '40.00' });
  expect(await sql('select f.nome from pedido_versoes v join perfis f on f.id = v.alterado_por where v.pedido_id = $1 order by v.alterado_em', [pedido.id])).toEqual([{ nome: 'Tio do Teste' }, { nome: 'Fábio' }]);
});

test('11 e 15: alterar e repetir um pedido com item recusado, aguardando, aceito e dois ligados ao mesmo produto', async ({ page, context, browser }) => {
  const gabi = await novaPessoa('Gabi');
  await contas.entrarPelaApi(context, servidor.url, gabi);
  const nomes = ['recusado', 'aguarda', 'aceito', 'ligado um', 'ligado dois'];
  const pedido = await pedirPelaApi(context, nomes.map((nome) => escrito({ nome })), { tomates: 1 });
  const { context: doAdmin } = await celularDoAdmin(browser);
  const [{ id: produtoId }] = await sql("select id from produtos where nome = 'Jiló'");
  const passos = [['recusado', 'recusar', { motivo: 'Fora de época' }], ['aceito', 'aceitar', {}], ['ligado um', 'ligar', { produtoId }], ['ligado dois', 'ligar', { produtoId }]];
  for (const [i, [nome, forma, dados]] of passos.entries()) {
    expect((await mandar(doAdmin, 'post', `/itens-aguardando/${idDoItem(pedido, nome)}/${forma}`, { versao: i + 1, ...dados })).status()).toBe(200);
  }
  await verPedido(page, pedido);
  await expect(principal(page)).toContainText('Total até agora R$ 235,00');
  await page.getByRole('link', { name: 'Alterar pedido' }).tap();
  await estaNaTela(page, 'cliente', ALTERAR);
  await expect(campo(page, 'aguarda, Caixa')).toHaveValue('2');
  await expect(principal(page)).not.toContainText('recusado');
  await expect(campo(page, 'Jiló, Caixa')).toHaveCount(2);
  await conferir(page, 'alterar com todas as situações');
  await campo(page, 'aguarda, Caixa').fill('4');
  await campo(page, 'aceito, Caixa').fill('5');
  await campo(page, 'Jiló, Caixa').first().fill('6');
  await duasVezes(salvar(page));
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(linha(page, 'recusado')).toHaveText('recusadoCaixa: 2Não atendidoMotivo: Fora de época');
  await expect(linha(page, 'aguarda')).toContainText('Caixa: 4Aguardando confirmação');
  await expect(linha(page, 'aceito')).toHaveText('aceitoCaixa: 5Preço a confirmar');
  await expect(principal(page)).toContainText('Total até agora R$ 395,00');
  const depois = await daApi(context, pedido);
  expect(depois).toMatchObject({ totalCentavos: 39500, itensSemPreco: 2, quantosItens: 5, versao: 6 });
  expect(await sql('select total, pendencias::int from notas_resumo where cliente_id = $1', [gabi.clienteId])).toEqual([{ total: '395.00', pendencias: 2 }]);

  await item(page, 'Início').tap();
  await botao(page, 'Repetir último pedido').tap();
  await estaNaTela(page, 'cliente', REVISAR);
  await expect(page.getByText(/^Ficaram de fora: /)).toHaveText(/^Ficaram de fora: (?=.*recusado)(?=.*aguarda)(?=.*aceito).+\.$/);
  // Os dois ligados viram um só, somado: 6 + 2.
  await expect(campo(page, 'Jiló, Caixa')).toHaveValue('8');
  await expect(principal(page)).toContainText('Total R$ 395,00');
  await conferir(page, 'revisar depois de repetir');
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(linha(page, 'Jiló')).toHaveText('JilóCaixa (15 kg): 8 × R$ 40,00R$ 320,00');

  // Só recusado: não há o que alterar, e dá para cancelar.
  const so = await pedirPelaApi(context, [escrito({ nome: 'único' })]);
  expect((await mandar(doAdmin, 'post', `/itens-aguardando/${idDoItem(so, 'único')}/recusar`, { versao: 1, motivo: 'Acabou' })).status()).toBe(200);
  await verPedido(page, so);
  await expect(principal(page)).toContainText('Total R$ 0,00');
  await expect(page.getByRole('link', { name: 'Alterar pedido' })).toHaveCount(0);
  await expect(botao(page, 'Cancelar pedido')).toBeVisible();
  await conferir(page, 'pedido só com recusado');
  await page.goto(`${servidor.url}${ALTERAR[1]}?pedido=${so.id}`);
  await expect(principal(page)).toHaveText('Este pedido não pode mais ser mudado.Ver pedido');
});

test('14: o escrito à mão continua ao fechar o app, some ao sair e não aparece para outra pessoa; o rascunho da versão anterior vale', async ({ page, context }) => {
  const hugo = await novaPessoa('Hugo');
  const iara = await novaPessoa('Iara', { loja: hugo });
  await abrir(page, context, hugo);
  await montar(page);
  await escreverNaTela(page, { nome: 'gilo', quantidade: '3', observacao: 'bem verde' });
  await page.close();
  let app = await context.newPage();
  await app.goto(servidor.url + REVISAR[1]);
  await expect(campo(app, 'gilo, Caixa')).toHaveValue('3');
  await expect(principal(app)).toContainText('Observação: bem verde');
  // Tirar o último do catálogo não apaga o escrito.
  await botao(app, `Tirar ${CAIXA}`).tap();
  await expect(campo(app, CAIXA)).toHaveCount(0);
  await expect(campo(app, 'gilo, Caixa')).toHaveValue('3');
  await item(app, 'Catálogo').tap();
  await expect(irRevisar(app)).toHaveText('Revisar pedido (1 item)');

  // Outra pessoa da mesma loja, no mesmo aparelho.
  await criarSenha(app, servidor.url, await contas.novoLink(iara));
  await estaDentro(app, iara);
  expect(await rascunho(app)).toBeNull();
  await item(app, 'Catálogo').tap();
  await expect(irRevisar(app)).toHaveCount(0);
  await naoEncontrei(app).tap();
  await expect(app.getByLabel('Nome do produto')).toHaveValue('');
  await app.goto(servidor.url + CATALOGO[1]);
  await escreverNaTela(app, { nome: 'taioba' });
  await sair(app, iara, { comRascunho: true });
  expect(await app.evaluate(() => localStorage.length)).toBe(0);

  // Da versão anterior do app: sem o campo `digitados`.
  await contas.entrarPelaApi(context, servidor.url, iara);
  await app.goto(servidor.url + CATALOGO[1]);
  await montar(app, 2);
  await app.evaluate(() => {
    const guardado = JSON.parse(localStorage.getItem('rascunho'));
    delete guardado.valor.digitados;
    localStorage.setItem('rascunho', JSON.stringify(guardado));
  });
  await app.close();
  app = await context.newPage();
  await app.goto(servidor.url + CATALOGO[1]);
  await expect(campo(app, CAIXA)).toHaveValue('2');
  await escreverNaTela(app, { nome: 'gilo' });
  await expect(irRevisar(app)).toHaveText('Revisar pedido (2 itens)');
  await revisar(app);
  await enviar(app).tap();
  await estaNaTela(app, 'cliente', PEDIDO);
  await expect(principal(app)).toContainText('Aguardando confirmação');
  await expect(principal(app)).toContainText('Total até agora R$ 150,00');
});

test('escrever sem internet: com as unidades já vistas funciona; sem elas, avisa e volta sozinho; unidade desativada pede para tirar', async ({ page, context }) => {
  await abrir(page, context, await novaPessoa('Joana'));
  await escreverNaTela(page, { nome: 'primeiro', unidade: 'Saco' });
  await esperarApp(page);
  await context.setOffline(true);
  await escreverNaTela(page, { nome: 'sem internet' });
  await page.goto(servidor.url + ESCREVER[1]);
  await expect(principal(page)).toHaveText('Para escolher a unidade, conecte à internet.');
  await conferir(page, 'escrever sem unidades');
  await context.setOffline(false);
  await expect(page.getByLabel('Unidade')).toBeVisible();

  await sql("update unidades set ativo = false where nome = 'Saco'");
  await page.goto(servidor.url + CATALOGO[1]);
  await revisar(page);
  await enviar(page).tap();
  await expect(alerta(page)).toHaveText('A unidade Saco não está mais disponível. Tire primeiro do pedido e escreva de novo.');
  await expect(campo(page, 'primeiro, Saco')).toHaveValue('1');
  await conferir(page, 'unidade indisponível');
  await botao(page, 'Tirar primeiro, Saco').tap();
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(linha(page, 'sem internet')).toContainText('Aguardando confirmação');
  await item(page, 'Catálogo').tap();
  await irEscrever(page);
  await expect(page.getByLabel('Unidade').locator('option', { hasText: 'Saco' })).toHaveCount(0);
});

test('13: funcionário não vê pendências, não pede a lista e não abre "Resolver item"', async ({ page, context, browser }) => {
  await contas.entrarPelaApi(context, servidor.url, await novaPessoa('Lúcio'));
  const pedido = await pedirPelaApi(context);
  const rui = await contas.convidar('Rui', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
  const { page: dele, context: doRui } = await outroCelular(browser, rui);
  const antes = servidor.pedidos.length;
  await dele.goto(servidor.url + HOJE[1]);
  await estaNaTela(dele, 'funcionario', HOJE);
  await expect(principal(dele)).toContainText('Notas de ');
  await expect(principal(dele)).not.toContainText('Itens aguardando');
  await dele.goto(`${servidor.url}${RESOLVER[1]}?id=${idDoItem(pedido, 'gilo')}`);
  await estaNaTela(dele, 'funcionario', HOJE);
  expect(servidor.pedidos.slice(antes).filter((p) => p.url.startsWith('/api/itens-aguardando'))).toEqual([]);
  for (const c of [context, doRui]) {
    expect((await c.request.get(`${servidor.url}/api/itens-aguardando`)).status()).toBe(403);
    expect((await mandar(c, 'post', `/itens-aguardando/${idDoItem(pedido, 'gilo')}/aceitar`, { versao: 1 })).status()).toBe(403);
  }
  // O cliente pelo endereço do admin volta para o próprio início.
  await page.goto(`${servidor.url}${RESOLVER[1]}?id=${idDoItem(pedido, 'gilo')}`);
  await estaNaTela(page, 'cliente', ['Início', '/cliente/inicio/']);
  expect(await doItem(idDoItem(pedido, 'gilo'))).toMatchObject({ situacao: 'aguardando' });
});
