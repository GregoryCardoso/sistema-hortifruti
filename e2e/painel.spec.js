// Fatia 1.7a: Hoje do admin e do funcionário, a nota do funcionário e "Mudar pedido" no celular, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, esperarApp } = require('./helpers');
const { voltarParaFrente } = require('./contas');
const { LONGO, principal, alerta, conferir, conferirPergunta, abrirLoja } = require('./loja');
const { estaNaTela } = require('./telas');

const HOJE = ['Hoje', '/equipe/hoje/'];
const NOTA = ['Nota', '/equipe/notas/ver/'];
const NOTA_DO_DIA = ['Nota', '/equipe/hoje/nota/'];
const MUDAR = ['Mudar pedido', '/equipe/notas/pedido/'];
const PRECOS = ['Preços do dia', '/equipe/mais/precos/'];

let loja;
let contas, servidor, sql, vinculo, novaPessoa;
let rui;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, vinculo, novaPessoa } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  rui = await contas.convidar('Rui', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
});
// Aqui o relógio é o de verdade, do banco e do navegador. Um teste não pode começar em um dia e acabar no outro.
test.beforeEach(async () => {
  const [{ falta }] = await sql("select extract(epoch from date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day' - (now() at time zone 'America/Sao_Paulo'))::float as falta");
  if (falta > 90) return;
  test.setTimeout(test.info().timeout + 100_000);
  await new Promise((resolve) => setTimeout(resolve, (falta + 1) * 1000));
});
const outros = [];
test.afterEach(() => Promise.all(outros.splice(0).map((c) => c.close())));
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
const mandar = (context, metodo, caminho, data) => context.request[metodo](`${servidor.url}/api${caminho}`, { headers: { Origin: servidor.url }, data });
const ler = async (context, caminho) => (await (await context.request.get(`${servidor.url}/api${caminho}`)).json()).data;
const diaDaqui = async (dias) => (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + $1::int)::text as dia", [dias]))[0].dia;
const diaEMes = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
// O cliente pede no prazo, e o teste traz a nota para o dia que precisa.
async function clienteComPedido(browser, nome, { dia = 0, status = 'aberta', ruas, ...dados } = {}) {
  const pessoa = await novaPessoa(nome, { ruas });
  const dele = await celular(browser, pessoa);
  const { datas, enderecos } = await ler(dele.context, '/opcoes-de-entrega');
  const res = await mandar(dele.context, 'post', '/pedidos', {
    id: randomUUID(), dataEntrega: datas[3].data, enderecoId: enderecos[0].id, itens: [{ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade: 4, precoCentavos: 7500 }], ...dados,
  });
  expect(res.status()).toBe(201);
  const { pedido } = (await res.json()).data;
  const [{ nota_id: notaId }] = await sql('select nota_id from pedidos where id = $1', [pedido.id]);
  await sql('update notas set data_entrega = $1, status = $2 where id = $3', [await diaDaqui(dia), status, notaId]);
  return { ...dele, pessoa, pedido, notaId };
}
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const cartaoDe = (page, texto) => principal(page).getByRole('link').filter({ hasText: texto });
const secao = (page, name) => page.getByRole('region', { name });
const campoData = (page) => page.getByLabel('Data da entrega');
const observacao = (page) => page.getByLabel('Observação (opcional)');
async function abrirHoje(page, pessoa) {
  await page.goto(servidor.url + HOJE[1]);
  await estaNaTela(page, pessoa.papel, HOJE);
  await expect(secao(page, /^Notas de /)).toBeVisible();
}

test('admin: notas de hoje, atrasadas, pendências de todas as datas, outra data, e o cartão abre a Nota', async ({ browser }) => {
  await clienteComPedido(browser, 'Ana');
  await clienteComPedido(browser, 'Bia', { dia: -2 });
  await clienteComPedido(browser, 'Caio', { dia: 9, itens: [{ produtoUnidadeId: await vinculo('Rúcula', 'Molho'), quantidade: 3 }] });
  const { page } = await celular(browser, contas.admin);
  await abrirHoje(page, contas.admin);
  await expect(secao(page, /^Notas de /).getByRole('link').filter({ hasText: 'Loja de Ana' })).toHaveText(/^Loja de AnaNota \d{4,}Entrega .+Rua das Flores, 10Total R\$\s300,00Aberta$/);
  await expect(secao(page, /^Atrasadas \(\d+\)$/)).toContainText('Loja de Bia');
  await expect(principal(page)).not.toContainText('Loja de Caio');
  await expect(secao(page, /^Itens sem preço \(\d+\)$/)).toContainText('De todas as datas.');
  await conferir(page, 'hoje do admin');

  const longe = await diaDaqui(9);
  await campoData(page).fill(longe);
  await expect(secao(page, new RegExp(`^Notas de .+, ${diaEMes(longe)} \\(1\\)$`))).toContainText('Loja de Caio');
  await expect(page.getByRole('heading', { name: /^Atrasadas/ })).toHaveCount(0);
  await conferir(page, 'hoje em outra data');
  await cartaoDe(page, 'Loja de Caio').tap();
  await estaNaTela(page, 'admin', NOTA);
  // De volta, a data escolhida continua.
  await page.goBack();
  await estaNaTela(page, 'admin', HOJE);
  await expect(campoData(page)).toHaveValue(longe);
  await botao(page, 'Voltar para hoje').tap();
  await expect(campoData(page)).toHaveValue(await diaDaqui(0));
  await expect(campoData(page)).toBeFocused();
  await expect(cartaoDe(page, 'Loja de Ana')).toBeVisible();
  await page.getByRole('link', { name: 'Ver preços do dia' }).tap();
  await estaNaTela(page, 'admin', PRECOS);
});

test('funcionário: hoje, amanhã e atrasada confirmada; a nota não tem botão, autor nem telefone; fora da janela não abre', async ({ browser }) => {
  const daqui = await clienteComPedido(browser, 'Duda', { observacao: 'cedo' });
  await clienteComPedido(browser, 'Edu', { dia: 1 });
  await clienteComPedido(browser, 'Fabi', { dia: -1, status: 'confirmada' });
  const esquecida = await clienteComPedido(browser, 'Guto', { dia: -1 });
  const { page, context } = await celular(browser, rui);
  await abrirHoje(page, rui);
  await expect(cartaoDe(page, 'Loja de Duda')).toBeVisible();
  await expect(secao(page, /^Atrasadas/)).toContainText('Loja de Fabi');
  await expect(principal(page)).not.toContainText(/Loja de Edu|Loja de Guto|Itens aguardando|Itens sem preço/);
  await conferir(page, 'hoje do funcionário');
  await campoData(page).selectOption({ index: 1 });
  await expect(cartaoDe(page, 'Loja de Edu')).toBeVisible();
  await expect(principal(page)).not.toContainText('Loja de Duda');
  await campoData(page).selectOption({ index: 0 });

  await cartaoDe(page, 'Loja de Duda').tap();
  await estaNaTela(page, 'funcionario', NOTA_DO_DIA);
  await expect(principal(page)).toContainText('Observação: cedo');
  await expect(principal(page)).toContainText('Total R$ 300,00');
  await expect(principal(page)).toContainText('Controle interno, sem valor fiscal');
  await expect(principal(page).locator('a, button')).toHaveCount(0);
  await expect(principal(page)).not.toContainText(/por Duda|Histórico/);
  await conferir(page, 'nota do funcionário');
  const resposta = JSON.stringify(await ler(context, `/painel/notas/${daqui.notaId}`));
  expect(resposta).not.toContain(daqui.pessoa.telefone);
  expect((await context.request.get(`${servidor.url}/api/notas/${daqui.notaId}`)).status()).toBe(403);
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'funcionario', HOJE);

  await page.goto(`${servidor.url}${NOTA_DO_DIA[1]}?id=${esquecida.notaId}`);
  await expect(principal(page)).toContainText('Nota não encontrada.');
  await conferir(page, 'nota que o funcionário não vê');
  await page.getByRole('link', { name: 'Voltar para Hoje' }).tap();
  await estaNaTela(page, 'funcionario', HOJE);
});

test('mudar pedido: observação nova chega ao cliente e a Hoje; outra pessoa salvou antes; sem internet o digitado fica; toque duplo grava uma vez', async ({ browser }) => {
  const { page: cliente, context: doCliente, pedido, notaId } = await clienteComPedido(browser, 'Hugo');
  const { page, context } = await celular(browser, contas.admin);
  await abrirHoje(page, contas.admin);
  await cartaoDe(page, 'Loja de Hugo').tap();
  await estaNaTela(page, 'admin', NOTA);
  await conferir(page, 'nota com mudar pedido');
  await page.getByRole('link', { name: /^Mudar pedido de / }).tap();
  await estaNaTela(page, 'admin', MUDAR);
  await observacao(page).fill('Entregar nos fundos');
  await conferir(page, 'mudar pedido');

  expect((await mandar(context, 'put', `/notas/pedidos/${pedido.id}`, { versao: 1, observacao: 'De outro admin' })).status()).toBe(200);
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText('Este pedido mudou depois que você abriu. Veja como ficou antes de salvar.');
  await expect(observacao(page)).toHaveValue('Entregar nos fundos');
  await conferir(page, 'pedido que mudou');
  await botao(page, 'Ver como ficou').tap();
  await expect(observacao(page)).toHaveValue('De outro admin');

  await esperarApp(page);
  await observacao(page).fill('Entregar nos fundos');
  await context.setOffline(true);
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(observacao(page)).toHaveValue('Entregar nos fundos');
  await context.setOffline(false);
  await botao(page, 'Salvar').evaluate((b) => [b.click(), b.click()]);
  await estaNaTela(page, 'admin', NOTA);
  await expect(page.getByText('Pedido salvo.', { exact: true })).toBeVisible();
  await expect(principal(page)).toContainText('Observação: Entregar nos fundos');
  expect(await sql('select versao, observacao from pedidos where id = $1', [pedido.id])).toEqual([{ versao: 3, observacao: 'Entregar nos fundos' }]);
  await cliente.goto(`${servidor.url}/cliente/pedidos/ver/?id=${pedido.id}`);
  await expect(principal(cliente)).toContainText('Entregar nos fundos');
  await expect(principal(cliente)).not.toContainText('Tio do Teste');
  expect((await ler(doCliente, `/pedidos/${pedido.id}`)).pedido.versao).toBe(3);

  // Confirmada em outro celular: o botão some, e a tela pelo endereço mostra a saída.
  const { marca } = (await ler(context, `/notas/${notaId}`)).nota;
  expect((await mandar(context, 'post', `/notas/${notaId}/confirmar`, { marca })).status()).toBe(200);
  await voltarParaFrente(page);
  await expect(principal(page)).toContainText('Confirmada');
  await expect(page.getByRole('link', { name: /^Mudar pedido/ })).toHaveCount(0);
  await page.goto(`${servidor.url}${MUDAR[1]}?nota=${notaId}&id=${pedido.id}`);
  await expect(principal(page)).toContainText('Este pedido não pode ser mudado.');
  await conferir(page, 'pedido que não pode ser mudado');
});

test('cancelar pedido: motivo obrigatório, sem internet nada se perde, toque duplo grava um; o cliente vê o motivo, e o último cancela a nota', async ({ browser }) => {
  const { page: cliente, context: doCliente, pedido, notaId } = await clienteComPedido(browser, 'Lia', { dia: 3 });
  const { pedido: outro } = (
    await (
      await mandar(doCliente, 'post', '/pedidos', {
        id: randomUUID(), dataEntrega: await diaDaqui(3), enderecoId: (await ler(doCliente, '/opcoes-de-entrega')).enderecos[0].id, itens: [{ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade: 1, precoCentavos: 7500 }],
      })
    ).json()
  ).data;
  const { page, context } = await celular(browser, contas.admin);
  const abrirMudar = async (id) => {
    await page.goto(`${servidor.url}${MUDAR[1]}?nota=${notaId}&id=${id}`);
    await expect(botao(page, 'Cancelar pedido')).toBeVisible();
  };
  const motivo = page.getByLabel('Motivo');
  const pergunta = page.getByRole('dialog', { name: 'Cancelar este pedido?' });
  await abrirMudar(pedido.id);
  await botao(page, 'Cancelar pedido').tap();
  await expect(motivo).toBeFocused();
  await expect(principal(page)).toContainText('Preencha este campo.');
  await expect(pergunta).toBeHidden();
  await conferir(page, 'cancelar pedido sem motivo');
  await motivo.fill('Acabou na lavoura');
  await motivo.press('Enter');
  await estaNaTela(page, 'admin', MUDAR);
  await esperarApp(page);
  await context.setOffline(true);
  await botao(page, 'Cancelar pedido').tap();
  await expect(pergunta).toContainText('Os outros pedidos desta nota continuam. Não dá para desfazer.');
  await botao(page, 'Sim, cancelar').tap();
  await expect(pergunta).toContainText(TEXTOS.semInternet);
  await conferirPergunta(page, 'pergunta de cancelar pedido');
  await context.setOffline(false);
  await botao(page, 'Sim, cancelar').evaluate((b) => [b.click(), b.click()]);
  await estaNaTela(page, 'admin', NOTA);
  await expect(page.getByText('Pedido cancelado.', { exact: true })).toBeVisible();
  await expect(principal(page)).toContainText(/Pedido cancelado por .+Motivo: Acabou na lavoura\./);
  expect(await sql('select status from notas where id = $1', [notaId])).toEqual([{ status: 'aberta' }]);
  expect(await sql('select motivo from nota_historico where pedido_id = $1', [pedido.id])).toEqual([{ motivo: 'Acabou na lavoura' }]);

  await cliente.goto(`${servidor.url}/cliente/pedidos/ver/?id=${pedido.id}`);
  await expect(principal(cliente)).toContainText('CanceladoMotivo: Acabou na lavoura.');
  await expect(principal(cliente)).not.toContainText('Tio do Teste');
  await conferir(cliente, 'pedido cancelado pela equipe');

  await abrirMudar(outro.id);
  await motivo.fill('Também acabou');
  await botao(page, 'Cancelar pedido').tap();
  await expect(pergunta).toContainText('É o único pedido: a nota também será cancelada.');
  await botao(page, 'Sim, cancelar').tap();
  await estaNaTela(page, 'admin', NOTA);
  await expect(principal(page)).toContainText(/^Cancelada/);
  await cliente.goto(`${servidor.url}/cliente/pedidos/ver/?id=${outro.id}`);
  await expect(principal(cliente)).toContainText('Motivo: Também acabou.');
  await expect(principal(cliente)).not.toContainText('Todos os pedidos foram cancelados');
});

test('nomes longos e valores altos em Hoje, na nota do funcionário e em Mudar pedido', async ({ browser }) => {
  const { pessoa, pedido, notaId } = await clienteComPedido(browser, 'Ivo', { observacao: 'M'.repeat(200), ruas: [`${LONGO}${LONGO}`] });
  await sql('update clientes set nome = $2 where id = $1', [pessoa.clienteId, `Mercado ${LONGO}${LONGO}`]);
  await sql('update pedido_itens set qtd_pedida = 99999, qtd_entregue = 99999, preco_unitario = 99999.99 where pedido_id = $1', [pedido.id]);
  const { page: dele } = await celular(browser, rui);
  await abrirHoje(dele, rui);
  await expect(cartaoDe(dele, `Mercado ${LONGO}`)).toBeVisible();
  await conferir(dele, 'hoje com nome longo');
  await cartaoDe(dele, `Mercado ${LONGO}`).tap();
  await estaNaTela(dele, 'funcionario', NOTA_DO_DIA);
  await conferir(dele, 'nota do funcionário com nome longo');
  const { page } = await celular(browser, contas.admin);
  await page.goto(`${servidor.url}${MUDAR[1]}?nota=${notaId}&id=${pedido.id}`);
  await expect(observacao(page)).toHaveValue('M'.repeat(200));
  await conferir(page, 'mudar pedido com nome longo');
});

test('sem internet: Hoje já visto continua na tela, e aberto sem internet avisa e volta sozinho', async ({ browser }) => {
  await clienteComPedido(browser, 'Júlia');
  const { page, context } = await celular(browser, rui);
  await abrirHoje(page, rui);
  await expect(cartaoDe(page, 'Loja de Júlia')).toBeVisible();
  await esperarApp(page);
  await context.setOffline(true);
  await voltarParaFrente(page);
  await expect(principal(page)).toContainText('Não foi possível atualizar. A lista pode estar antiga.');
  await expect(cartaoDe(page, 'Loja de Júlia')).toBeVisible();
  await page.goto(servidor.url + HOJE[1]);
  await expect(principal(page)).toContainText(TEXTOS.semInternet);
  await expect(campoData(page)).toBeVisible();
  await conferir(page, 'hoje aberto sem internet');
  await context.setOffline(false);
  await expect(cartaoDe(page, 'Loja de Júlia')).toBeVisible();
});
