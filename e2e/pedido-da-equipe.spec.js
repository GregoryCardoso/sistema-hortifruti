// 1.7b, além de `pedir-para.spec.js`: não errar de cliente, o que muda com a tela aberta, falhas, e o que o cliente faz com o pedido da equipe.
const { test, expect } = require('@playwright/test');
const { estaFora, voltarParaFrente, entrar } = require('./contas');
const { PEDIDO, LONGO, principal, alerta, mais, campo, irRevisar, enviar, conferir, abrirLoja } = require('./loja');
const { estaNaTela, item, PEDIR_PARA } = require('./telas');

const HOJE = ['Hoje', '/equipe/hoje/'];
const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const ALTERAR = ['Alterar pedido', '/cliente/pedidos/alterar/'];
const [CRIAR, CATALOGO, ESCREVER, REVISAR] = PEDIR_PARA;
const CAIXA = 'Tomate italiano, Caixa';
const KG = 'Tomate italiano, Kg';

let loja;
let contas, servidor, sql, precificar, vinculo, novaPessoa;
let rui;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, precificar, vinculo, novaPessoa } = loja);
  // O cliente pede até a meia-noite da véspera: hoje e amanhã já passaram, e depois de amanhã ainda está no prazo.
  await sql("update configuracoes set limite_dias_antes = 1, limite_hora = '00:00'");
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  rui = await contas.convidar('Rui', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
});
// Um teste não pode começar em um dia e acabar no outro.
test.beforeEach(async () => {
  const [{ falta }] = await sql("select extract(epoch from date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day' - (now() at time zone 'America/Sao_Paulo'))::float as falta");
  if (falta > 180) return;
  test.setTimeout(test.info().timeout + 190_000);
  await new Promise((resolve) => setTimeout(resolve, (falta + 1) * 1000));
});
const outros = [];
test.afterEach(async ({ context }) => {
  await Promise.all([context, ...outros.splice(0)].map((c) => c.close()));
  servidor.antes = null;
  await sql('update produtos set disponivel = true');
});
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
const diaDaqui = async (dias) => (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + $1::int)::text as dia", [dias]))[0].dia;
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const cartaoDe = (page, texto) => principal(page).getByRole('link').filter({ hasText: texto });
const campoData = (page) => page.getByLabel('Data da entrega');
const observacao = (page) => page.getByLabel('Observação (opcional)');
const faixaDe = (page, pessoa) => page.getByText(`Pedido para Loja de ${pessoa.nome}`, { exact: true });
const guardado = (page, { clienteId }) => page.evaluate((id) => JSON.parse(localStorage.getItem(`rascunho:${id}`)), clienteId);
const quantidadeSalva = (page, pessoa) => expect.poll(async () => (await guardado(page, pessoa))?.valor.itens[0]?.quantidade);
const chaves = (page) => page.evaluate(() => Object.keys(localStorage).filter((c) => c.startsWith('rascunho')));
const pedidosDe = ({ clienteId }) =>
  sql('select p.id, p.status, p.observacao, a.nome as quem, n.data_entrega::text as dia from pedidos p join notas n on n.id = p.nota_id join perfis a on a.id = p.criado_por where n.cliente_id = $1 order by p.criado_em', [clienteId]);
const envios = ({ clienteId }) => servidor.pedidos.filter((p) => p.metodo === 'POST' && p.url === `/api/pedir-para/${clienteId}/pedidos`).length;
const abrirCatalogo = async (page, pessoa) => {
  await page.goto(`${servidor.url}${CATALOGO[1]}?id=${pessoa.clienteId}`);
  await expect(faixaDe(page, pessoa)).toBeVisible();
  await expect(campo(page, CAIXA)).toBeVisible();
};
// Com itens e data, pronto para enviar.
async function montarAte(page, pessoa, { quantidade = '2', dia = 0, papel = 'funcionario' } = {}) {
  await abrirCatalogo(page, pessoa);
  await campo(page, CAIXA).fill(quantidade);
  await irRevisar(page).tap();
  await estaNaTela(page, papel, REVISAR);
  await expect(enviar(page)).toBeVisible();
  await campoData(page).selectOption(await diaDaqui(dia));
}
// Segura a próxima resposta que `serve` escolher, e devolve quem a solta.
function segurar(serve) {
  const presa = { soltar: null };
  servidor.antes = (req, res) => {
    if (presa.soltar || !serve(req)) return false;
    presa.soltar = () => servidor.responder(req, res);
    return true;
  };
  return presa;
}
const presaChegou = (presa) => expect.poll(() => typeof presa.soltar).toBe('function');
const ehEnvio = (req) => req.method === 'POST' && req.url.endsWith('/pedidos');

test('cliente muda e cancela, no prazo, o pedido que a equipe fez; no que já passou do prazo, só vê', async ({ browser }) => {
  const ana = await novaPessoa('Ana');
  const { page: dele } = await celular(browser, rui);
  await montarAte(dele, ana, { dia: 2 });
  await dele.goBack();
  await estaNaTela(dele, 'funcionario', CATALOGO);
  await dele.getByRole('link', { name: 'Não encontrei o produto' }).tap();
  await dele.getByLabel('Nome do produto').fill('Jiló');
  await dele.getByLabel('Unidade').selectOption('Kg');
  await botao(dele, 'Colocar no pedido').tap();
  await estaNaTela(dele, 'funcionario', CATALOGO);
  await irRevisar(dele).tap();
  await enviar(dele).tap();
  await estaNaTela(dele, 'funcionario', HOJE);
  await montarAte(dele, ana, { quantidade: '1', dia: 0 });
  await enviar(dele).tap();
  await estaNaTela(dele, 'funcionario', HOJE);
  const [noPrazo, tarde] = await pedidosDe(ana);

  const { page, context } = await celular(browser, ana);
  await page.goto(`${servidor.url}${PEDIDO[1]}?id=${tarde.id}`);
  await expect(principal(page)).toContainText('Feito por nossa equipe em');
  await expect(page.getByRole('link', { name: 'Alterar pedido' })).toHaveCount(0);
  await conferir(page, 'pedido da equipe fora do prazo');
  const recusa = await context.request.post(`${servidor.url}/api/pedidos/${tarde.id}/cancelar`, { headers: { Origin: servidor.url }, data: {} });
  expect(recusa.status()).toBeGreaterThanOrEqual(400);

  await page.goto(`${servidor.url}${PEDIDO[1]}?id=${noPrazo.id}`);
  await page.getByRole('link', { name: 'Alterar pedido' }).tap();
  await estaNaTela(page, 'cliente', ALTERAR);
  await campo(page, CAIXA).fill('5');
  await observacao(page).fill('Portão azul');
  await conferir(page, 'alterar o pedido da equipe');
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(principal(page)).toContainText('Feito por nossa equipe em');
  await expect(principal(page)).toContainText('Jiló');
  await expect(principal(page)).not.toContainText(/Rui|Tio do Teste|Você (pediu|escreveu)/);
  expect((await pedidosDe(ana))[0]).toMatchObject({ status: 'enviado', observacao: 'Portão azul', quem: 'Rui' });

  await botao(page, 'Cancelar pedido').tap();
  await botao(page, 'Sim, cancelar').tap();
  await expect(principal(page)).toContainText('Cancelado');
  await conferir(page, 'pedido da equipe cancelado');
  expect((await pedidosDe(ana)).map((p) => p.status)).toEqual(['cancelado', 'enviado']);
});

test('trocar de cliente depressa, com a resposta do primeiro atrasada, e o voltar e o avançar do navegador: o nome, o preço e o pedido são sempre do mesmo', async ({ browser }) => {
  const [bia, caio] = [await novaPessoa('Bia'), await novaPessoa('Caio')];
  await precificar(await vinculo('Tomate italiano', 'Caixa'), '61.00', bia.clienteId);
  await precificar(await vinculo('Tomate italiano', 'Caixa'), '62.00', caio.clienteId);
  const { page } = await celular(browser, rui);
  await page.goto(servidor.url + CRIAR[1]);
  const presa = segurar((req) => req.url.startsWith(`/api/pedir-para/${bia.clienteId}/catalogo`));
  await cartaoDe(page, 'Loja de Bia').tap();
  await estaNaTela(page, 'funcionario', CATALOGO);
  // Sem saber de quem é, nada pode ser montado.
  await presaChegou(presa);
  await expect(principal(page)).toHaveText('Carregando...');
  await page.goBack();
  await estaNaTela(page, 'funcionario', CRIAR);
  await cartaoDe(page, 'Loja de Caio').tap();
  await expect(faixaDe(page, caio)).toBeVisible();
  await campo(page, CAIXA).fill('4');
  presa.soltar();
  await quantidadeSalva(page, caio).toBe(4);
  const eDe = async (pessoa, preco, quantidade) => {
    await expect(faixaDe(page, pessoa)).toBeVisible();
    await expect(page.getByText(/^Pedido para /)).toHaveCount(1);
    await expect(principal(page)).toContainText(new RegExp(`Caixa \\(20 kg\\) R\\$\\s${preco},00`));
    await expect(campo(page, CAIXA)).toHaveValue(quantidade);
  };
  await eDe(caio, 62, '4');
  expect(await guardado(page, bia)).toBeNull();

  await page.goBack();
  await estaNaTela(page, 'funcionario', CRIAR);
  await cartaoDe(page, 'Loja de Bia').tap();
  await eDe(bia, 61, '');
  await campo(page, CAIXA).fill('9');
  await irRevisar(page).tap();
  await expect(principal(page)).toContainText(/R\$\s549,00/);
  await expect(faixaDe(page, bia)).toBeVisible();
  await page.goBack();
  await eDe(bia, 61, '9');
  await page.goBack();
  await estaNaTela(page, 'funcionario', CRIAR);
  await expect(principal(page).getByText('Pedido começado')).toHaveCount(2);
  await page.goForward();
  await eDe(bia, 61, '9');
  await page.goto(`${servidor.url}${REVISAR[1]}?cliente=${caio.clienteId}`);
  await expect(faixaDe(page, caio)).toBeVisible();
  await expect(principal(page)).toContainText(/R\$\s248,00/);
  await page.goBack();
  await eDe(bia, 61, '9');

  // Cada envio vai para o cliente da faixa.
  for (const [pessoa, quantidade] of [[caio, 4], [bia, 9]]) {
    await abrirCatalogo(page, pessoa);
    await irRevisar(page).tap();
    await campoData(page).selectOption(await diaDaqui(0));
    await enviar(page).tap();
    await estaNaTela(page, 'funcionario', HOJE);
    expect(await sql('select i.qtd_pedida::int as q, i.preco_unitario::int as preco from pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id where n.cliente_id = $1', [pessoa.clienteId])).toEqual([
      { q: quantidade, preco: pessoa === caio ? 62 : 61 },
    ]);
  }
  // Depois de enviado, o voltar do navegador não traz o pedido de volta.
  await page.goBack();
  await eDe(bia, 61, '');
  await expect(irRevisar(page)).toHaveCount(0);
  await page.goto(`${servidor.url}${REVISAR[1]}?cliente=${bia.clienteId}`);
  await expect(principal(page)).toContainText('O pedido está vazio.');
  await expect(enviar(page)).toHaveCount(0);
});

test('o mesmo cliente em duas abas: uma segue a outra, e enviar nas duas ao mesmo tempo grava um só', async ({ browser }) => {
  const duda = await novaPessoa('Duda');
  const { page, context } = await celular(browser, rui);
  await montarAte(page, duda);
  const outra = await context.newPage();
  await outra.goto(`${servidor.url}${REVISAR[1]}?cliente=${duda.clienteId}`);
  await expect(campo(outra, CAIXA)).toHaveValue('2');
  await expect(campoData(outra)).toHaveValue(await diaDaqui(0));
  await campo(outra, CAIXA).fill('6');
  await expect(campo(page, CAIXA)).toHaveValue('6');
  await page.bringToFront();
  await Promise.all([page, outra].map((p) => enviar(p).evaluate((b) => b.click())));
  await expect.poll(() => pedidosDe(duda)).toHaveLength(1);
  // Quem ainda estava com o pedido fica sabendo que ele se foi, ou volta a Hoje com o aviso.
  for (const p of [page, outra]) await expect(p.getByText(/^Pedido criado na nota|O pedido está vazio\./).first()).toBeVisible();
  expect(await pedidosDe(duda)).toHaveLength(1);
  expect(await chaves(page)).toEqual([]);

  // Uma aba envia, e a outra, que já estava em Revisar, não tem mais o que enviar.
  await montarAte(page, duda, { quantidade: '1' });
  await outra.goto(`${servidor.url}${REVISAR[1]}?cliente=${duda.clienteId}`);
  await expect(enviar(outra)).toBeVisible();
  await enviar(page).tap();
  await estaNaTela(page, 'funcionario', HOJE);
  await expect(principal(outra)).toContainText('O pedido está vazio.');
  await expect(enviar(outra)).toHaveCount(0);
  expect(await pedidosDe(duda)).toHaveLength(2);
});

test('trocar de pessoa no mesmo aparelho: o pedido em montagem não passa para a outra, nem volta', async ({ browser }) => {
  const edu = await novaPessoa('Edu');
  const { page, context } = await celular(browser, rui);
  await montarAte(page, edu);
  await observacao(page).fill('Segredo do Rui');
  await expect.poll(async () => (await guardado(page, edu)).valor.observacao).toBe('Segredo do Rui');

  // Outra pessoa entra sem o Rui ter saído, com a aba dele aberta.
  await contas.entrarPelaApi(context, servidor.url, contas.admin);
  const outra = await context.newPage();
  await outra.goto(servidor.url + CRIAR[1]);
  await expect(cartaoDe(outra, 'Loja de Edu')).toBeVisible();
  await expect(principal(outra)).not.toContainText('Pedido começado');
  expect(await chaves(outra)).toEqual([]);
  await voltarParaFrente(page);
  await expect(page.getByLabel('Observação (opcional)')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Segredo do Rui');
  expect([await chaves(page), await pedidosDe(edu)]).toEqual([[], []]);

  // Sai pela tela, e o Rui volta: o que ele montava já não existe.
  await outra.getByRole('link', { name: 'Conta', exact: true }).tap();
  await botao(outra, 'Sair').tap();
  await estaFora(outra);
  await entrar(outra, rui.telefone);
  await estaNaTela(outra, 'funcionario', HOJE);
  await outra.getByRole('link', { name: 'Criar pedido para o cliente' }).tap();
  await expect(cartaoDe(outra, 'Loja de Edu')).toBeVisible();
  await expect(principal(outra)).not.toContainText('Pedido começado');
});

test('sair da tela antes da resposta: o aviso diz de qual cliente é e não tira ninguém do pedido de outro; e quem saiu da conta não deixa aviso', async ({ browser }) => {
  const [gil, hugo] = [await novaPessoa('Gil'), await novaPessoa('Hugo')];
  const { page } = await celular(browser, rui);
  const irParaHugo = async () => {
    await item(page, 'Hoje').tap();
    await page.getByRole('link', { name: 'Criar pedido para o cliente' }).tap();
    await cartaoDe(page, 'Loja de Hugo').tap();
    await expect(faixaDe(page, hugo)).toBeVisible();
  };
  await montarAte(page, gil);
  let presa = segurar(ehEnvio);
  await enviar(page).tap();
  await presaChegou(presa);
  await irParaHugo();
  await campo(page, CAIXA).fill('3');
  presa.soltar();
  await expect(page.getByText('O pedido para Loja de Gil foi enviado.', { exact: true })).toBeVisible();
  await estaNaTela(page, 'funcionario', CATALOGO);
  await conferir(page, 'aviso de outro cliente');
  await expect(campo(page, CAIXA)).toHaveValue('3');
  expect([(await pedidosDe(gil)).length, (await pedidosDe(hugo)).length, await chaves(page)]).toEqual([1, 0, [`rascunho:${hugo.clienteId}`]]);

  // Recusado depois de a pessoa ter saído: o pedido do Gil continua guardado.
  await montarAte(page, gil, { quantidade: '1' });
  presa = segurar(ehEnvio);
  await enviar(page).tap();
  await presaChegou(presa);
  await irParaHugo();
  await sql('update produtos set disponivel = false');
  presa.soltar();
  await expect(page.getByText(/^O pedido para Loja de Gil não foi enviado\. .*Tomate italiano/)).toBeVisible();
  expect((await chaves(page)).sort()).toEqual([`rascunho:${gil.clienteId}`, `rascunho:${hugo.clienteId}`].sort());
  await botao(page, 'Entendi').tap();
  await sql('update produtos set disponivel = true');

  // Sai da conta com o pedido já gravado e a resposta a caminho: quem entrar depois não vê aviso nenhum.
  await page.goto(`${servidor.url}${REVISAR[1]}?cliente=${gil.clienteId}`);
  await expect(enviar(page)).toBeVisible();
  let responder;
  servidor.antes = (req, res) => {
    if (ehEnvio(req)) {
      const fim = res.end.bind(res);
      res.end = (...dados) => void (responder = () => fim(...dados));
    }
    return false;
  };
  await enviar(page).tap();
  await expect.poll(() => typeof responder).toBe('function');
  servidor.antes = null;
  expect(await pedidosDe(gil)).toHaveLength(2);
  await page.getByRole('link', { name: 'Conta', exact: true }).tap();
  await botao(page, 'Sair').tap();
  await estaFora(page);
  await entrar(page, contas.admin.telefone);
  await estaNaTela(page, 'admin', PEDIDOS);
  responder();
  await page.waitForTimeout(500);
  await expect(page.getByText(/^O pedido para |Sem resposta do sistema/)).toHaveCount(0);
  expect(await chaves(page)).toEqual([]);
});

test('muda com a tela aberta: produto em falta, endereço desativado, cliente desativado e dia que virou; nada é gravado e o digitado fica', async ({ browser }) => {
  const iva = await novaPessoa('Iva', { ruas: ['Rua Um, 1', 'Rua Dois, 2'] });
  const { page } = await celular(browser, rui);
  await montarAte(page, iva);
  await page.getByLabel('Endereço').selectOption({ label: 'Rua Um, 1' });
  await observacao(page).fill('Bater palma');
  const continuaAqui = async () => {
    await estaNaTela(page, 'funcionario', REVISAR);
    await expect(observacao(page)).toHaveValue('Bater palma');
    await expect(campo(page, CAIXA)).toHaveValue('2');
    expect(await pedidosDe(iva)).toEqual([]);
  };

  await sql('update produtos set disponivel = false');
  await enviar(page).tap();
  await expect(alerta(page)).toContainText('Tomate italiano');
  await expect(principal(page)).toContainText('Não disponível. Tire do pedido.');
  await conferir(page, 'produto em falta');
  expect(await pedidosDe(iva)).toEqual([]);
  await sql('update produtos set disponivel = true');
  await page.reload();
  await continuaAqui();

  await sql("update enderecos set ativo = false where cliente_id = $1 and descricao = 'Rua Um, 1'", [iva.clienteId]);
  await enviar(page).tap();
  await expect(page.getByText('Este endereço não está mais disponível. Escolha outro.')).toBeVisible();
  await expect(page.getByLabel('Endereço').locator('option', { hasText: 'Rua Um' })).toHaveCount(0);
  await continuaAqui();
  await page.getByLabel('Endereço').selectOption({ label: 'Rua Dois, 2' });

  await contas.ligarCliente(iva, false);
  await enviar(page).tap();
  await expect(alerta(page)).toContainText('Este cliente está desativado. Reative o cadastro para pedir.');
  await conferir(page, 'cliente desativado ao enviar');
  await continuaAqui();
  await contas.ligarCliente(iva, true);

  // O dia virou: a tela ainda oferece ontem, e o servidor não aceita mais.
  const ontem = await diaDaqui(-1);
  servidor.antes = (req, res) => {
    if (!req.url.endsWith('/opcoes-de-entrega')) return false;
    const fim = res.end.bind(res);
    res.end = (texto) => {
      const corpo = JSON.parse(texto);
      corpo.data.datas.unshift({ data: ontem });
      const novo = Buffer.from(JSON.stringify(corpo));
      res.setHeader('Content-Length', novo.length);
      res.removeHeader('ETag');
      return fim(novo);
    };
    return false;
  };
  await page.reload();
  await campoData(page).selectOption(ontem);
  servidor.antes = null;
  await enviar(page).tap();
  await expect(page.getByText(`O dia ${ontem.slice(8)}/${ontem.slice(5, 7)} já passou. Escolha outra data.`)).toBeVisible();
  await expect(campoData(page).locator(`option[value="${ontem}"]`)).toHaveCount(0);
  await expect(campoData(page)).toBeFocused();
  await continuaAqui();
  await campoData(page).selectOption(await diaDaqui(14));
  await enviar(page).tap();
  await estaNaTela(page, 'funcionario', HOJE);
  expect(await pedidosDe(iva)).toMatchObject([{ observacao: 'Bater palma', dia: await diaDaqui(14) }]);
});

test('sem internet, resposta perdida, toque repetido e sessão encerrada: um pedido só, e o rascunho espera a pessoa voltar', async ({ browser }) => {
  const jo = await novaPessoa('Jo');
  const { page, context } = await celular(browser, rui);
  await montarAte(page, jo);
  await context.setOffline(true);
  await enviar(page).tap();
  await expect(alerta(page)).toContainText('Sem conexão com o sistema. Confira sua internet.');
  await expect(alerta(page)).toContainText('O pedido continua salvo neste aparelho.');
  expect(envios(jo)).toBe(0);
  await context.setOffline(false);

  // Grava, e a resposta se perde; a pessoa fecha o app, abre de novo e reenvia com três toques.
  servidor.antes = (req, res) => {
    if (ehEnvio(req)) res.end = () => res.destroy();
    return false;
  };
  await enviar(page).tap();
  await expect.poll(async () => (await pedidosDe(jo)).length).toBe(1);
  await expect(enviar(page)).toBeEnabled();
  servidor.antes = null;
  const antes = envios(jo);
  await page.reload();
  await expect(enviar(page)).toBeVisible();
  await expect(campoData(page)).toHaveValue(await diaDaqui(0));
  await enviar(page).evaluate((b) => [b.click(), b.click(), b.click()]);
  await estaNaTela(page, 'funcionario', HOJE);
  await expect(page.getByText(/^Pedido criado na nota \d+\.$/)).toBeVisible();
  expect([envios(jo) - antes, (await pedidosDe(jo)).length]).toEqual([1, 1]);

  await montarAte(page, jo, { quantidade: '8' });
  await sql('delete from sessoes where perfil_id = (select id from perfis where telefone = $1)', [rui.telefone]);
  await enviar(page).tap();
  await estaFora(page);
  expect(await pedidosDe(jo)).toHaveLength(1);
  await entrar(page, rui.telefone);
  await estaNaTela(page, 'funcionario', HOJE);
  await abrirCatalogo(page, jo);
  await expect(campo(page, CAIXA)).toHaveValue('8');

  // Sem internet ao abrir: diz o que houve, sem montar pedido sem saber de quem.
  const novo = await novaPessoa('Kim');
  servidor.antes = (req, res) => req.url.startsWith(`/api/pedir-para/${novo.clienteId}`) && (res.destroy(), true);
  await page.goto(`${servidor.url}${CATALOGO[1]}?id=${novo.clienteId}`);
  await expect(principal(page).getByRole('alert')).toContainText('Sem conexão com o sistema.');
  await expect(irRevisar(page)).toHaveCount(0);
  await conferir(page, 'catálogo do cliente sem internet');
  servidor.antes = null;
  await botao(page, 'Tentar de novo').tap();
  await expect(faixaDe(page, novo)).toBeVisible();
});

test('cliente não abre as telas de pedir pela equipe, nem com o próprio id, e nada delas é consultado', async ({ browser }) => {
  const lia = await novaPessoa('Lia');
  const { page } = await celular(browser, lia);
  servidor.pedidos.length = 0;
  for (const [, caminho] of PEDIR_PARA) {
    await page.goto(`${servidor.url}${caminho}?id=${lia.clienteId}&cliente=${lia.clienteId}`);
    await expect(page).toHaveURL(/\/cliente\/inicio\/$/);
  }
  expect(servidor.pedidos.filter((p) => p.url.startsWith('/api/pedir-para'))).toEqual([]);
});

for (const [qual, nome] of [['comum', 'Supermercado e Distribuidora Irmãos Oliveira'], ['enorme', `${LONGO} ${LONGO} Comércio de Alimentos`]]) {
  test(`nome ${qual} na faixa: as telas cabem, e pelo teclado o foco aparece, também com letra a 200%`, async ({ browser }) => {
    const max = await novaPessoa('Max');
    await sql('update clientes set nome = $2 where id = $1', [max.clienteId, nome]);
    const { page } = await celular(browser, contas.admin);
    const faixa = page.getByText(`Pedido para ${nome}`, { exact: true });
    for (const [tela, id] of [[CATALOGO, 'id'], [ESCREVER, 'cliente']]) {
      await page.goto(`${servidor.url}${tela[1]}?${id}=${max.clienteId}`);
      await expect(faixa).toBeVisible();
      await conferir(page, `${tela[0]}, nome ${qual}`);
    }
    await page.goto(`${servidor.url}${CATALOGO[1]}?id=${max.clienteId}`);
    for (const qualItem of [CAIXA, KG, 'Rúcula, Molho']) await mais(page, qualItem).tap();
    await irRevisar(page).tap();
    await expect(enviar(page)).toBeVisible();
    await conferir(page, `revisar, nome ${qual}`);

    for (const letra of ['', '200%']) {
      await page.evaluate((t) => (document.documentElement.style.fontSize = t), letra);
      for (const tecla of ['Tab', 'Shift+Tab']) {
        await page.evaluate(() => document.activeElement.blur());
        await (tecla === 'Tab' ? campoData(page) : observacao(page)).focus();
        const fim = tecla === 'Tab' ? 'observacao' : 'data';
        const escondidos = [];
        for (let i = 0; i < 40; i += 1) {
          const foco = await page.evaluate(() => {
            const el = document.activeElement;
            const deQuem = [...document.querySelectorAll('p')].find((p) => p.innerText.startsWith('Pedido para '));
            const { top, bottom } = el.getBoundingClientRect();
            const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(el);
            return {
              nome: el.getAttribute('name') ?? el.getAttribute('aria-label') ?? el.innerText,
              // Quanto do campo a faixa, em cima, e "Enviar pedido", embaixo, deixam à vista.
              visivel: Math.min(bottom, document.querySelector('nav').parentElement.getBoundingClientRect().top) - Math.max(top, deQuem.getBoundingClientRect().bottom),
              marcado: (outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2) || boxShadow !== 'none',
            };
          });
          if (foco.visivel < 24 || !foco.marcado) escondidos.push(foco);
          if (foco.nome === fim) break;
          await page.keyboard.press(tecla);
        }
        expect([letra, tecla, escondidos]).toEqual([letra, tecla, []]);
        expect(await page.evaluate(() => document.activeElement.getAttribute('name'))).toBe(fim);
      }
    }
  });
}
