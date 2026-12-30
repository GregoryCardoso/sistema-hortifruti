// Etapa 1.9c, além de `somar-por-produto.spec.js`: a rotina com o filtro ligado e outro celular mexendo, resposta atrasada e fora de ordem, e a troca de pessoa no aparelho. Em 360 px, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { sair, entrar, estaDentro, voltarParaFrente } = require('./contas');
const { EMITIR, principal, abrirLoja } = require('./loja');
const { anotarQuadros, estaNaTela, estaNoInicio } = require('./telas');

const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const SOMA = ['Somar por produto', '/equipe/pedidos/por-produto/'];
const TOMATE = 'Tomate italiano, Caixa (20 kg)';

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
// O relógio é o de verdade. Um teste não pode começar em um dia e acabar no outro.
test.beforeEach(async () => {
  const [{ falta }] = await sql("select extract(epoch from date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day' - (now() at time zone 'America/Sao_Paulo'))::float as falta");
  if (falta > 180) return;
  test.setTimeout(test.info().timeout + 190_000);
  await new Promise((resolve) => setTimeout(resolve, (falta + 1) * 1000));
});
const outros = [];
test.afterEach(async () => {
  servidor.antes = null;
  await Promise.all(outros.splice(0).map((c) => c.close()));
  // Nada fica pendente para o próximo teste.
  await sql("update pedidos set status = 'cancelado'");
});
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
const mandar = (context, caminho, data) => context.request.post(`${servidor.url}/api${caminho}`, { headers: { Origin: servidor.url }, data });
const diaDaqui = async (dias) => (await sql("select ((now() at time zone 'America/Sao_Paulo')::date + $1::int)::text as dia", [dias]))[0].dia;
async function pedir(context, { clienteId }, dia, quantidade) {
  const [{ id: enderecoId }] = await sql('select id from enderecos where cliente_id = $1', [clienteId]);
  const id = randomUUID();
  const itens = [{ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade, precoCentavos: 7500 }];
  expect((await mandar(context, `/pedir-para/${clienteId}/pedidos`, { id, dataEntrega: await diaDaqui(dia), enderecoId, itens })).status()).toBe(201);
  return (await sql("select n.id, lpad(n.numero::text, 4, '0') as numero from pedidos p join notas n on n.id = p.nota_id where p.id = $1", [id]))[0];
}
const link = (page, name) => page.getByRole('link', { name, exact: true });
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const campoData = (page) => page.getByLabel('Data da entrega');
const linhas = (page) => principal(page).getByRole('listitem');
async function irSomar(page) {
  await link(page, 'Somar por produto').tap();
  await estaNaTela(page, 'admin', SOMA);
}

test('a rotina: filtrar em Pedidos, somar, voltar, emitir e somar de novo no mesmo dia; outro celular emite, e a soma aberta se atualiza ao voltar para o app', async ({ browser }) => {
  test.setTimeout(60_000);
  const [ana, beto, caio] = [await novaPessoa('Ana'), await novaPessoa('Beto'), await novaPessoa('Caio')];
  const [{ page, context }, outro] = [await celular(browser, contas.admin), await celular(browser, contas.admin)];
  const daAna = await pedir(context, ana, 1, 10);
  const doBeto = await pedir(context, beto, 1, 6);
  await pedir(context, caio, 1, 1);
  await pedir(context, caio, 2, 50);
  const amanha = await diaDaqui(1);

  await page.goto(servidor.url);
  await estaNaTela(page, 'admin', PEDIDOS);
  await campoData(page).fill(amanha);
  await irSomar(page);
  await expect(linhas(page)).toHaveText([`${TOMATE}17, de 3 clientesEncomendar`]);
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await link(page, `Emitir nota ${daAna.numero}`).tap();
  await estaNaTela(page, 'admin', EMITIR);
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(campoData(page)).toHaveValue(amanha);
  await irSomar(page);
  await expect(campoData(page)).toHaveValue(amanha);
  await expect(linhas(page)).toHaveText([`${TOMATE}7, de 2 clientesEncomendar`]);

  const { data: { nota } } = await (await outro.context.request.get(`${servidor.url}/api/notas/${doBeto.id}`)).json();
  expect((await mandar(outro.context, `/notas/${doBeto.id}/confirmar`, { marca: nota.marca, dataEntrega: amanha, outrasVistas: [] })).status()).toBe(200);
  await voltarParaFrente(page);
  await expect(linhas(page)).toHaveText([`${TOMATE}1, de 1 clienteEncomendar`]);
  await expect(campoData(page)).toHaveValue(amanha);
});

test('a resposta de uma data que chega depois da outra não troca a soma; com erro do servidor, avisa e tenta de novo', async ({ browser }) => {
  const dora = await novaPessoa('Dora');
  const { page, context } = await celular(browser, contas.admin);
  await pedir(context, dora, 1, 11);
  await pedir(context, dora, 2, 22);
  const [amanha, depois] = [await diaDaqui(1), await diaDaqui(2)];
  await page.goto(servidor.url + SOMA[1]);
  await expect(linhas(page)).toHaveText([`${TOMATE}33, de 1 clienteEncomendar`]);

  let soltar;
  servidor.antes = (req, res) => {
    if (!req.url.endsWith(`por-produto?data=${amanha}`)) return false;
    soltar = () => servidor.responder(req, res);
    return true;
  };
  await campoData(page).fill(amanha);
  await expect.poll(() => typeof soltar).toBe('function');
  // Enquanto espera, a soma de todas as datas não aparece como se fosse a deste dia.
  await expect(linhas(page)).toHaveCount(0);
  await campoData(page).fill(depois);
  await expect(linhas(page)).toHaveText([`${TOMATE}22, de 1 clienteEncomendar`]);
  soltar();
  await page.waitForTimeout(300);
  await expect(linhas(page)).toHaveText([`${TOMATE}22, de 1 clienteEncomendar`]);

  servidor.antes = (req, res) => {
    if (!req.url.startsWith('/api/painel/pedidos/por-produto')) return false;
    res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ success: false, error: { code: 'ERRO_INTERNO', message: 'Algo deu errado. Tente de novo.' } }));
    return true;
  };
  await campoData(page).fill(amanha);
  await expect(botao(page, 'Tentar de novo')).toBeVisible();
  await expect(linhas(page)).toHaveCount(0);
  servidor.antes = null;
  await botao(page, 'Tentar de novo').tap();
  await expect(linhas(page)).toHaveText([`${TOMATE}11, de 1 clienteEncomendar`]);
});

test('troca de pessoa no aparelho: nem a soma, nem a data escolhida, nem a tela passam para o funcionário e o cliente, e a API recusa o aparelho deles', async ({ browser }) => {
  test.setTimeout(60_000);
  const eva = await novaPessoa('Eva');
  const { page, context } = await celular(browser, contas.admin);
  await pedir(context, eva, 1, 77);
  const vistos = await anotarQuadros(context);
  await page.goto(servidor.url);
  await estaNaTela(page, 'admin', PEDIDOS);
  await irSomar(page);
  await campoData(page).fill(await diaDaqui(1));
  await expect(linhas(page)).toHaveText([`${TOMATE}77, de 1 clienteEncomendar`]);
  let atual = contas.admin;
  for (const pessoa of [rui, eva]) {
    await sair(page, atual);
    atual = pessoa;
    vistos.length = 0;
    await entrar(page, pessoa.telefone);
    await estaDentro(page, pessoa);
    await page.goto(servidor.url + SOMA[1]);
    await estaNoInicio(page, pessoa.papel);
    await page.goBack();
    await estaNoInicio(page, pessoa.papel);
    expect(vistos.join('\n')).not.toMatch(/Somar por produto|77, de|Só os pedidos/);
    for (const filtro of ['', `?data=${await diaDaqui(1)}`]) {
      const res = await context.request.get(`${servidor.url}/api/painel/pedidos/por-produto${filtro}`);
      expect([pessoa.papel, res.status(), (await res.text()).includes('Tomate')]).toEqual([pessoa.papel, 403, false]);
    }
  }
  await sair(page, atual);
  await entrar(page, contas.admin.telefone);
  await estaDentro(page, contas.admin);
  await irSomar(page);
  await expect(campoData(page)).toHaveValue('');
});
