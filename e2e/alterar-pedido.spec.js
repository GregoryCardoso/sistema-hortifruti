// Fatia 1.3c, critérios 23 a 30: alterar, cancelar, Início e "Repetir último pedido", no celular do cliente e com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, esperarApp } = require('./helpers');
const { voltarParaFrente } = require('./contas');
const { REVISAR, PEDIDO, LONGO, principal, alerta, mais, campo, irRevisar, enviar, rascunho, montar, revisar, conferir, abrirLoja } = require('./loja');
const { estaNaTela, estaNoInicio, item } = require('./telas');

const INICIO = ['Início', '/cliente/inicio/'];
const PEDIDOS = ['Pedidos', '/cliente/pedidos/'];
const ALTERAR = ['Alterar pedido', '/cliente/pedidos/alterar/'];
const KG = 'Tomate italiano, Kg';
const CAIXA = 'Tomate italiano, Caixa';
const MOLHO = 'Rúcula, Molho';
const MUDOU = 'Este pedido mudou depois que você abriu. Veja como ficou antes de salvar.';
const FECHADO = 'Este pedido não pode mais ser mudado.';

let loja;
let contas, servidor, sql, criarProduto, precificar, vinculo, novaPessoa, abrir;
const vinculos = {};
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, criarProduto, precificar, vinculo, novaPessoa, abrir } = loja);
  for (const nome of [KG, CAIXA, MOLHO]) vinculos[nome] = await vinculo(...nome.split(', '));
});
test.afterEach(async ({ context }) => {
  await context.close();
  servidor.antes = null;
  await sql('update produtos set disponivel = true');
});
test.afterAll(() => loja?.fechar());

// Pedido pronto, sem passar pela tela, com o cookie de quem entrou. A quarta data: o horário limite não chega no meio do teste.
async function pedirPelaApi(context, quantidades = { [KG]: 2.5, [CAIXA]: 2, [MOLHO]: 1 }, { rua, dia = 3, observacao } = {}) {
  const { data: { datas, enderecos } } = await (await context.request.get(`${servidor.url}/api/opcoes-de-entrega`)).json();
  const { data: { produtos } } = await (await context.request.get(`${servidor.url}/api/catalogo`)).json();
  const precos = new Map(produtos.flatMap((p) => p.unidades.map((u) => [u.produtoUnidadeId, u.precoCentavos])));
  const itens = Object.entries(quantidades).map(([nome, quantidade]) => {
    const produtoUnidadeId = vinculos[nome];
    const precoCentavos = precos.get(produtoUnidadeId);
    return { produtoUnidadeId, quantidade, ...(precoCentavos !== null && { precoCentavos }) };
  });
  const enderecoId = (rua ? enderecos.find((e) => e.descricao === rua) : enderecos[0]).id;
  const res = await mandar(context, 'post', '/pedidos', { id: randomUUID(), dataEntrega: datas[dia].data, enderecoId, itens, ...(observacao && { observacao }) });
  expect(res.status()).toBe(201);
  return (await res.json()).data.pedido;
}
const mandar = (context, metodo, caminho, data) => context.request[metodo](`${servidor.url}/api${caminho}`, { headers: { Origin: servidor.url }, data });
const doBanco = async (id) => (await sql('select p.status, p.versao, p.observacao, (select count(*)::int from pedido_versoes v where v.pedido_id = p.id) as versoes from pedidos p where p.id = $1', [id]))[0];
const historico = (pessoa) =>
  sql('select h.status_depois, h.automatico, count(*)::int as n from nota_historico h join notas n on n.id = h.nota_id where n.cliente_id = $1 and h.status_antes is not null group by 1, 2 order by 2', [pessoa.clienteId]);
const quantosPedidos = async ({ clienteId }) => (await sql('select count(*)::int as n from pedidos p join notas n on n.id = p.nota_id where n.cliente_id = $1', [clienteId]))[0].n;
const enviados = (metodo, fim) => servidor.pedidos.filter((p) => p.metodo === metodo && p.url.endsWith(fim)).length;

const botao = (page, name) => page.getByRole('button', { name, exact: true });
const salvar = (page) => botao(page, 'Salvar');
const observacao = (page) => page.getByLabel('Observação (opcional)');
const pergunta = (page) => page.getByRole('dialog');
const repetir = (page) => botao(page, 'Repetir último pedido');
const duasVezes = (alvo) => alvo.evaluate((b) => [b.click(), b.click()]);
// Com a pergunta aberta, só ela responde ao toque. Tamanhos normais e, depois, a letra a 200%.
async function conferirPergunta(page, onde) {
  for (const letra of ['', '200%']) {
    await page.evaluate((tamanho) => (document.documentElement.style.fontSize = tamanho), letra);
    const problemas = () =>
      pergunta(page).evaluate((d) => {
        const caixa = d.getBoundingClientRect();
        const achados = [];
        if (d.scrollWidth > d.clientWidth || caixa.left < 0 || caixa.right > innerWidth || document.documentElement.scrollWidth > innerWidth) achados.push('não cabe na largura');
        if (caixa.top < -1 || caixa.bottom > innerHeight + 1) achados.push('passa da altura da tela');
        for (const el of d.querySelectorAll('*')) if (parseFloat(getComputedStyle(el).fontSize) < 16) achados.push(`letra pequena: ${el.innerText}`);
        for (const b of d.querySelectorAll('button')) {
          b.scrollIntoView({ block: 'nearest' });
          const { width, height, top, bottom } = b.getBoundingClientRect();
          if (width < 48 || height < 48 || top < -1 || bottom > innerHeight + 1) achados.push(`botão: ${b.innerText}`);
        }
        return achados;
      });
    await expect.poll(problemas, `${onde} ${letra}`).toEqual([]);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
}
async function verPedido(page, { id }) {
  await page.goto(`${servidor.url}${PEDIDO[1]}?id=${id}`);
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(principal(page)).toContainText('Controle interno');
}
async function irAlterar(page) {
  await page.getByRole('link', { name: 'Alterar pedido' }).tap();
  await estaNaTela(page, 'cliente', ALTERAR);
  await expect(salvar(page)).toBeVisible();
}
async function abrirAlterar(page, pedido) {
  await page.goto(`${servidor.url}${ALTERAR[1]}?pedido=${pedido.id}`);
  await expect(salvar(page)).toBeVisible();
}
// A próxima resposta de `metodo` se perde, com o servidor já tendo gravado.
function perderResposta(metodo) {
  servidor.antes = (req, res) => {
    if (req.method === metodo && req.url.startsWith('/api/pedidos/')) res.end = () => res.destroy();
    return false;
  };
}

test('29 e 30: do catálogo ao pedido, outro na mesma nota, alterar e cancelar, com toque duplo', async ({ page, context }) => {
  const ana = await novaPessoa('Ana');
  await abrir(page, context, ana, INICIO);
  await expect(principal(page)).toHaveText('Próxima entregaNenhuma entrega marcada.');
  await expect(repetir(page)).toHaveCount(0);
  await conferir(page, 'início vazio');
  await page.getByRole('link', { name: 'Novo pedido' }).tap();
  await campo(page, KG).fill('2,5');
  await montar(page, 2);
  await mais(page, MOLHO).tap();
  await expect(irRevisar(page)).toHaveText('Revisar pedido (3 itens)');
  await item(page, 'Início').tap();
  await page.getByRole('link', { name: 'Continuar pedido' }).tap();
  await revisar(page);
  // Longe do horário limite.
  await page.getByLabel('Data da entrega').selectOption({ index: 3 });
  const dia = await page.getByLabel('Data da entrega').inputValue();
  await observacao(page).fill('Sem folha murcha');
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  const primeiro = new URL(page.url()).searchParams.get('id');

  await item(page, 'Catálogo').tap();
  await montar(page);
  await revisar(page);
  await page.getByLabel('Data da entrega').selectOption(dia);
  await enviar(page).tap();
  await expect(page.getByRole('heading', { name: 'Vai junto na mesma entrega:' })).toBeVisible();
  const segundo = new URL(page.url()).searchParams.get('id');
  await item(page, 'Início').tap();
  await expect(principal(page)).toContainText(/Rua das Flores, 10\s*2 pedidos\s*Total até agora R\$\s236,25\s*1 item com preço a confirmar\s*Enviado/);
  await expect(principal(page).getByRole('listitem')).toHaveCount(1);
  await conferir(page, 'início');

  await item(page, 'Pedidos').tap();
  await principal(page).getByRole('link', { name: /3 itens/ }).tap();
  await expect(principal(page)).toContainText(/Você pode mudar até .+, \d\d\/\d\d, 18:00\./);
  await conferir(page, 'pedido que pode mudar');
  await irAlterar(page);
  await conferir(page, 'alterar');
  // Quantidade errada não vai, nem some.
  await campo(page, CAIXA).fill('1,5');
  await salvar(page).tap();
  await expect(principal(page)).toContainText('Use um número inteiro, como 2.');
  await expect(campo(page, CAIXA)).toHaveValue('1,5');
  await conferir(page, 'alterar com quantidade errada');
  expect(await doBanco(primeiro)).toMatchObject({ versao: 1 });
  await campo(page, CAIXA).fill('1');
  await campo(page, KG).fill('3,125');
  await botao(page, `Tirar ${MOLHO}`).tap();
  await expect(campo(page, MOLHO)).toHaveCount(0);
  await expect(principal(page)).toContainText('Total R$ 89,06');
  await observacao(page).fill('Bem maduro');
  await duasVezes(salvar(page));
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(page.getByText('Pedido salvo.')).toBeVisible();
  for (const texto of ['Kg: 3,125 × R$ 4,50', 'Caixa (20 kg): 1 × R$ 75,00', 'Observação: Bem maduro', 'Total R$ 89,06']) await expect(principal(page)).toContainText(texto);
  await expect(principal(page)).not.toContainText('Rúcula');
  expect(await doBanco(primeiro)).toEqual({ status: 'enviado', versao: 2, observacao: 'Bem maduro', versoes: 1 });
  expect(enviados('PUT', primeiro)).toBe(1);
  expect(await sql('select total::text from notas_resumo where cliente_id = $1', [ana.clienteId])).toEqual([{ total: '164.06' }]);

  await botao(page, 'Cancelar pedido').tap();
  await expect(page.getByRole('dialog', { name: 'Cancelar este pedido?' })).toHaveAccessibleDescription('Os outros pedidos desta entrega continuam.');
  await expect(botao(page, 'Voltar')).toBeFocused();
  await conferirPergunta(page, 'pergunta de cancelar');
  await botao(page, 'Voltar').tap();
  await expect(pergunta(page)).toHaveCount(0);
  expect(await doBanco(primeiro)).toMatchObject({ status: 'enviado' });
  await botao(page, 'Cancelar pedido').tap();
  await duasVezes(botao(page, 'Sim, cancelar'));
  await estaNaTela(page, 'cliente', PEDIDOS);
  await expect(page.getByText('Pedido cancelado.')).toBeVisible();
  await expect(principal(page).getByRole('link', { name: /Cancelado/ })).toHaveCount(1);
  await expect(principal(page).getByRole('link', { name: /Enviado/ })).toHaveCount(1);
  expect(enviados('POST', `${primeiro}/cancelar`)).toBe(1);
  expect(await historico(ana)).toEqual([{ status_depois: 'aberta', automatico: false, n: 1 }]);
  expect(await sql('select status, total::text from notas_resumo where cliente_id = $1', [ana.clienteId])).toEqual([{ status: 'aberta', total: '75.00' }]);

  // O cancelado abre, sem nada para mudar. O outro não o mostra mais.
  await principal(page).getByRole('link', { name: /Cancelado/ }).tap();
  await expect(principal(page)).toContainText('Bem maduro');
  await expect(page.getByRole('link', { name: 'Alterar pedido' })).toHaveCount(0);
  await expect(botao(page, 'Cancelar pedido')).toHaveCount(0);
  await verPedido(page, { id: segundo });
  await expect(page.getByRole('heading', { name: 'Vai junto na mesma entrega:' })).toHaveCount(0);
  await botao(page, 'Cancelar pedido').tap();
  await botao(page, 'Sim, cancelar').tap();
  await expect(principal(page).getByRole('link', { name: /Cancelado/ })).toHaveCount(2);
  expect(await sql('select status, motivo_cancelamento from notas where cliente_id = $1', [ana.clienteId])).toEqual([{ status: 'cancelada', motivo_cancelamento: 'Todos os pedidos foram cancelados.' }]);
  await item(page, 'Início').tap();
  await expect(principal(page)).toHaveText('Próxima entregaNenhuma entrega marcada.');
  await expect(page.getByRole('link', { name: 'Novo pedido' })).toBeVisible();
});

test('alterar: "Salvar" com quantidade errada leva até o campo já no primeiro toque', async ({ page, context }) => {
  await contas.entrarPelaApi(context, servidor.url, await novaPessoa('Quim'));
  const pedido = await pedirPelaApi(context, { [CAIXA]: 1 });
  await abrirAlterar(page, pedido);
  await campo(page, CAIXA).fill('1,5');
  await salvar(page).tap();
  await expect(campo(page, CAIXA)).toBeFocused();
  expect(await doBanco(pedido.id)).toMatchObject({ versao: 1 });
});

test('30: total alto com letra a 200% cabe em Alterar pedido, como em Pedido e em Início', async ({ page, context }) => {
  await contas.entrarPelaApi(context, servidor.url, await novaPessoa('Rita'));
  const pedido = await pedirPelaApi(context, { [CAIXA]: 99999 });
  await page.goto(servidor.url + INICIO[1]);
  await expect(principal(page)).toContainText('R$ 7.499.925,00');
  await conferir(page, 'início com total alto');
  await verPedido(page, pedido);
  await conferir(page, 'pedido com total alto');
  await irAlterar(page);
  await conferir(page, 'alterar com total alto');
});

test('28: repetir abre a revisão com o preço de hoje, avisa o que ficou de fora e não envia sozinho', async ({ page, context }) => {
  const bia = await novaPessoa('Bia', { ruas: ['Rua A', 'Rua B'] });
  await contas.entrarPelaApi(context, servidor.url, bia);
  await pedirPelaApi(context, undefined, { rua: 'Rua B', observacao: 'Só daquela vez' });
  // O mais novo foi cancelado: não é ele que se repete.
  const novo = await pedirPelaApi(context, { [CAIXA]: 9 }, { rua: 'Rua A', dia: 4 });
  expect((await mandar(context, 'post', `/pedidos/${novo.id}/cancelar`)).status()).toBe(200);
  await page.goto(servidor.url + INICIO[1]);
  await expect(repetir(page)).toBeVisible();
  await precificar(vinculos[KG], '6.00', bia.clienteId);
  await sql("update produtos set disponivel = false where nome = 'Rúcula'");
  await duasVezes(repetir(page));
  await estaNaTela(page, 'cliente', REVISAR);
  await expect(page.getByText('Ficaram de fora: Rúcula.')).toBeVisible();
  await expect(campo(page, KG)).toHaveValue('2,5');
  await expect(campo(page, CAIXA)).toHaveValue('2');
  await expect(campo(page, MOLHO)).toHaveCount(0);
  await expect(page.getByLabel('Endereço').locator('option:checked')).toHaveText('Rua B');
  await expect(page.getByLabel('Data da entrega')).not.toHaveValue('');
  await expect(observacao(page)).toHaveValue('');
  await expect(principal(page)).toContainText('Total R$ 165,00');
  await conferir(page, 'revisar depois de repetir');
  expect(await quantosPedidos(bia)).toBe(2);

  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(principal(page)).toContainText('Kg: 2,5 × R$ 6,00');
  await expect(page.getByText('Ficaram de fora: Rúcula.')).toHaveCount(0);
  expect(await quantosPedidos(bia)).toBe(3);
});

test('28: com pedido em andamento, repetir pergunta; "Voltar" e falha não mexem nele', async ({ page, context }) => {
  const caio = await novaPessoa('Caio');
  await contas.entrarPelaApi(context, servidor.url, caio);
  await pedirPelaApi(context, { [KG]: 2.5 });
  await page.goto(`${servidor.url}/cliente/catalogo/`);
  await montar(page, 3);
  await item(page, 'Início').tap();
  await estaNoInicio(page, 'cliente');
  const { valor: antes } = await rascunho(page);
  await repetir(page).tap();
  await expect(page.getByRole('dialog', { name: 'Trocar o pedido que você está montando?' })).toBeVisible();
  await conferirPergunta(page, 'pergunta de trocar');
  await botao(page, 'Voltar').tap();
  expect((await rascunho(page)).valor).toEqual(antes);

  // Nada disponível, e depois sem internet: o erro fica na pergunta.
  await sql("update produtos set disponivel = false where nome = 'Tomate italiano'");
  await repetir(page).tap();
  await botao(page, 'Trocar').tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText('Nenhum produto do último pedido está disponível agora.');
  await conferirPergunta(page, 'pergunta de trocar com erro');
  await sql('update produtos set disponivel = true');
  await context.setOffline(true);
  await botao(page, 'Trocar').tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  expect((await rascunho(page)).valor).toEqual(antes);
  await context.setOffline(false);
  await duasVezes(botao(page, 'Trocar'));
  await estaNaTela(page, 'cliente', REVISAR);
  await expect(campo(page, KG)).toHaveValue('2,5');
  await expect(campo(page, CAIXA)).toHaveCount(0);
  const { valor: depois } = await rascunho(page);
  expect(depois).toMatchObject({ itens: [{ produtoUnidadeId: vinculos[KG], quantidade: 2.5 }], tentado: false, mudou: false });
  expect(depois.id).not.toBe(antes.id);
  expect(await quantosPedidos(caio)).toBe(1);
});

test('28: endereço que saiu do cadastro não é escolhido sozinho', async ({ page, context }) => {
  const davi = await novaPessoa('Davi', { ruas: ['Rua A', 'Rua B', 'Rua C'] });
  await contas.entrarPelaApi(context, servidor.url, davi);
  await pedirPelaApi(context, { [CAIXA]: 1 }, { rua: 'Rua B' });
  await sql("update enderecos set ativo = false where cliente_id = $1 and descricao = 'Rua B'", [davi.clienteId]);
  await page.goto(servidor.url + INICIO[1]);
  // A nota já marcada continua.
  await expect(principal(page)).toContainText('Rua B');
  await repetir(page).tap();
  await estaNaTela(page, 'cliente', REVISAR);
  await expect(page.getByLabel('Endereço').locator('option:checked')).toHaveText('Escolha o endereço');
  await expect(page.getByText(/Ficaram de fora/)).toHaveCount(0);
});

test('Início: dois endereços no mesmo dia, dois cartões; a data mais próxima vence, e o status aparece', async ({ page, context }) => {
  const eva = await novaPessoa('Eva', { ruas: ['Rua A', 'Rua B'] });
  await contas.entrarPelaApi(context, servidor.url, eva);
  await pedirPelaApi(context, { [MOLHO]: 1 }, { rua: 'Rua A' });
  await pedirPelaApi(context, { [CAIXA]: 1 }, { rua: 'Rua B' });
  await pedirPelaApi(context, { [CAIXA]: 4 }, { rua: 'Rua B', dia: 5 });
  await sql("update notas set status = 'em_rota' where cliente_id = $1 and endereco_id = (select id from enderecos where cliente_id = $1 and descricao = 'Rua B') and data_entrega = (select min(data_entrega) from notas where cliente_id = $1)", [eva.clienteId]);
  await page.goto(servidor.url + INICIO[1]);
  const cartoes = principal(page).getByRole('listitem');
  await expect(cartoes).toHaveCount(2);
  await expect(cartoes.nth(0)).toHaveText(/Rua A\s*1 pedido\s*Preço a confirmar\s*Enviado$/);
  await expect(cartoes.nth(1)).toHaveText(/Rua B\s*1 pedido\s*Total R\$\s75,00\s*Saiu para entrega$/);
  await conferir(page, 'início com duas entregas');
  await sql("update notas set status = 'entregue', entregue_por = (select id from perfis where papel = 'admin'), entregue_em = now() where cliente_id = $1 and data_entrega = (select min(data_entrega) from notas where cliente_id = $1)", [eva.clienteId]);
  await voltarParaFrente(page);
  await expect(cartoes).toHaveCount(1);
  await expect(cartoes).toContainText('R$ 300,00');
});

test('23: duas pessoas alteram o mesmo pedido; a segunda não sobrescreve, vê como ficou e salva', async ({ page, context, browser }) => {
  const fabio = await novaPessoa('Fábio');
  const gabi = await novaPessoa('Gabi', { loja: fabio });
  await contas.entrarPelaApi(context, servidor.url, fabio);
  const pedido = await pedirPelaApi(context);
  const outroCelular = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  try {
    const dela = await outroCelular.newPage();
    await contas.entrarPelaApi(outroCelular, servidor.url, gabi);
    await abrirAlterar(page, pedido);
    await abrirAlterar(dela, pedido);
    await campo(dela, CAIXA).fill('7');
    await botao(dela, `Tirar ${MOLHO}`).tap();
    await salvar(dela).tap();
    await estaNaTela(dela, 'cliente', PEDIDO);

    await campo(page, KG).fill('1,25');
    await observacao(page).fill('Do Fábio');
    await salvar(page).tap();
    await expect(alerta(page)).toHaveText(MUDOU);
    await expect(campo(page, KG)).toHaveValue('1,25');
    await expect(observacao(page)).toHaveValue('Do Fábio');
    await conferir(page, 'pedido mudou');
    expect(await doBanco(pedido.id)).toEqual({ status: 'enviado', versao: 2, observacao: null, versoes: 1 });
    // Sem internet, "Ver como ficou" falha e o que foi digitado continua.
    await context.setOffline(true);
    await botao(page, 'Ver como ficou').tap();
    await expect(principal(page)).toContainText(`Não foi possível ver como ficou. ${TEXTOS.semInternet}`);
    await expect(campo(page, KG)).toHaveValue('1,25');
    await conferir(page, 'falha ao ver como ficou');
    await context.setOffline(false);
    await botao(page, 'Ver como ficou').tap();
    await expect(campo(page, CAIXA)).toHaveValue('7');
    await expect(campo(page, KG)).toHaveValue('2,5');
    await expect(campo(page, MOLHO)).toHaveCount(0);
    await campo(page, KG).fill('1,25');
    await salvar(page).tap();
    await estaNaTela(page, 'cliente', PEDIDO);
    await expect(principal(page)).toContainText('Kg: 1,25 × R$ 4,50');
    await expect(principal(page)).toContainText('Caixa (20 kg): 7 × R$ 75,00');
    expect(await sql('select f.nome from pedido_versoes v join perfis f on f.id = v.alterado_por where v.pedido_id = $1 order by v.alterado_em', [pedido.id])).toEqual([{ nome: 'Gabi' }, { nome: 'Fábio' }]);
  } finally {
    await outroCelular.close();
  }
});

test('24: em duas abas, uma cancela e a outra não consegue salvar nem cancelar de novo com efeito', async ({ page, context }) => {
  const hugo = await novaPessoa('Hugo');
  await contas.entrarPelaApi(context, servidor.url, hugo);
  const pedido = await pedirPelaApi(context);
  await abrirAlterar(page, pedido);
  const segunda = await context.newPage();
  await verPedido(segunda, pedido);
  const terceira = await context.newPage();
  await verPedido(terceira, pedido);
  await botao(terceira, 'Cancelar pedido').tap();
  await botao(segunda, 'Cancelar pedido').tap();
  await botao(segunda, 'Sim, cancelar').tap();
  await estaNaTela(segunda, 'cliente', PEDIDOS);

  await campo(page, KG).fill('9,5');
  await salvar(page).tap();
  await expect(alerta(page)).toHaveText(FECHADO);
  await expect(campo(page, KG)).toHaveValue('9,5');
  await conferir(page, 'alterar pedido cancelado');
  // Repetir o cancelamento dá o mesmo resultado, sem linha nova.
  await botao(terceira, 'Sim, cancelar').tap();
  await estaNaTela(terceira, 'cliente', PEDIDOS);
  expect(await doBanco(pedido.id)).toEqual({ status: 'cancelado', versao: 1, observacao: null, versoes: 0 });
  expect(await historico(hugo)).toEqual([{ status_depois: 'aberta', automatico: false, n: 1 }, { status_depois: 'cancelada', automatico: true, n: 1 }]);
  await page.reload();
  await expect(principal(page)).toHaveText(`${FECHADO}Ver pedido`);
  await conferir(page, 'não pode mais ser mudado');
});

for (const [como, fechar] of [['"Voltar"', (page) => botao(page, 'Voltar').tap()], ['Esc', (page) => page.keyboard.press('Escape')]]) {
  test(`24: nota confirmada com a pergunta aberta: recusa, e fechar com ${como} tira "Alterar" e "Cancelar"`, async ({ page, context }) => {
    const iara = await novaPessoa(`Iara ${como}`);
    await contas.entrarPelaApi(context, servidor.url, iara);
    const pedido = await pedirPelaApi(context);
    await verPedido(page, pedido);
    await botao(page, 'Cancelar pedido').tap();
    await sql("update notas set status = 'confirmada' where cliente_id = $1", [iara.clienteId]);
    await botao(page, 'Sim, cancelar').tap();
    await expect(pergunta(page).getByRole('alert')).toHaveText(FECHADO);
    await conferirPergunta(page, 'cancelamento recusado');
    await fechar(page);
    await expect(pergunta(page)).toHaveCount(0);
    await expect(botao(page, 'Cancelar pedido')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Alterar pedido' })).toHaveCount(0);
    await expect(principal(page)).toContainText('Confirmado');
    await expect(principal(page)).not.toContainText('Você pode mudar até');
    await conferir(page, 'pedido fechado');
    expect(await doBanco(pedido.id)).toMatchObject({ status: 'enviado' });
  });
}

test('sem internet: alterar e cancelar avisam, nada some, e com a internet de volta gravam uma vez', async ({ page, context }) => {
  const joao = await novaPessoa('João');
  await contas.entrarPelaApi(context, servidor.url, joao);
  const pedido = await pedirPelaApi(context);
  await abrirAlterar(page, pedido);
  await esperarApp(page);
  await campo(page, KG).fill('4,5');
  await botao(page, `Tirar ${MOLHO}`).tap();
  await observacao(page).fill('Escrito sem internet');
  await context.setOffline(true);
  await salvar(page).tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(campo(page, KG)).toHaveValue('4,5');
  await expect(campo(page, MOLHO)).toHaveCount(0);
  await expect(observacao(page)).toHaveValue('Escrito sem internet');
  await conferir(page, 'alterar sem internet');
  expect(await doBanco(pedido.id)).toMatchObject({ versao: 1, versoes: 0 });
  await context.setOffline(false);
  await salvar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  expect(await doBanco(pedido.id)).toEqual({ status: 'enviado', versao: 2, observacao: 'Escrito sem internet', versoes: 1 });

  await botao(page, 'Cancelar pedido').tap();
  await context.setOffline(true);
  await botao(page, 'Sim, cancelar').tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  await conferirPergunta(page, 'cancelar sem internet');
  expect(await doBanco(pedido.id)).toMatchObject({ status: 'enviado' });
  await context.setOffline(false);
  await botao(page, 'Sim, cancelar').tap();
  await estaNaTela(page, 'cliente', PEDIDOS);
  expect(await doBanco(pedido.id)).toMatchObject({ status: 'cancelado' });

  // Aberta sem internet, a tela avisa e oferece tentar de novo.
  await context.setOffline(true);
  await page.goto(`${servidor.url}${ALTERAR[1]}?pedido=${pedido.id}`);
  await expect(principal(page)).toHaveText(`${TEXTOS.semInternet}Tentar de novo`);
  await conferir(page, 'alterar aberto sem internet');
});

test('resposta perdida: alterar de novo não grava duas vezes e mostra o que ficou; cancelar de novo dá certo', async ({ page, context }) => {
  const kaua = await novaPessoa('Kauã');
  await contas.entrarPelaApi(context, servidor.url, kaua);
  const pedido = await pedirPelaApi(context);
  await abrirAlterar(page, pedido);
  await campo(page, KG).fill('6,5');
  perderResposta('PUT');
  await salvar(page).tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(campo(page, KG)).toHaveValue('6,5');
  servidor.antes = null;
  await salvar(page).tap();
  await expect(alerta(page)).toHaveText(MUDOU);
  await botao(page, 'Ver como ficou').tap();
  await expect(alerta(page)).toHaveCount(0);
  await expect(campo(page, KG)).toHaveValue('6,5');
  expect(await doBanco(pedido.id)).toMatchObject({ versao: 2, versoes: 1 });
  // Sem mudança, salvar não cria versão.
  await salvar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  expect(await doBanco(pedido.id)).toMatchObject({ versao: 2, versoes: 1 });

  await botao(page, 'Cancelar pedido').tap();
  perderResposta('POST');
  await botao(page, 'Sim, cancelar').tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await botao(page, 'Sim, cancelar').tap();
  await estaNaTela(page, 'cliente', PEDIDOS);
  await expect(page.getByText('Pedido cancelado.')).toBeVisible();
  expect(await historico(kaua)).toEqual([{ status_depois: 'aberta', automatico: false, n: 1 }, { status_depois: 'cancelada', automatico: true, n: 1 }]);
});

test('quem sai da tela antes da resposta não é puxado de volta, e fica sabendo que salvou', async ({ page, context }) => {
  const lara = await novaPessoa('Lara');
  await contas.entrarPelaApi(context, servidor.url, lara);
  const pedido = await pedirPelaApi(context);
  await abrirAlterar(page, pedido);
  let soltar;
  servidor.antes = (req, res) => {
    if (req.method !== 'PUT') return false;
    soltar = () => servidor.responder(req, res);
    return true;
  };
  await campo(page, KG).fill('8,5');
  await salvar(page).tap();
  await expect.poll(() => typeof soltar).toBe('function');
  await item(page, 'Início').tap();
  await estaNoInicio(page, 'cliente');
  await expect(principal(page)).toContainText('R$ 161,25');
  soltar();
  await expect(page.getByText('O pedido foi salvo.')).toBeVisible();
  await estaNoInicio(page, 'cliente');
  // A próxima entrega se atualiza sozinha.
  await expect(principal(page)).toContainText('R$ 188,25');
});

test('outra loja não vê, não altera e não cancela, pelo endereço da tela e pela API', async ({ page, context }) => {
  const mara = await novaPessoa('Mara');
  await contas.entrarPelaApi(context, servidor.url, mara);
  const pedido = await pedirPelaApi(context, undefined, { observacao: 'segredo da Mara' });
  await contas.entrarPelaApi(context, servidor.url, await novaPessoa('Nilo'));
  const itens = pedido.itens.map(({ id }) => ({ id, quantidade: 1 }));
  for (const tela of [`${ALTERAR[1]}?pedido=${pedido.id}`, `${PEDIDO[1]}?id=${pedido.id}`, ALTERAR[1], `${ALTERAR[1]}?pedido=x`]) {
    await page.goto(servidor.url + tela);
    await expect(principal(page)).toHaveText('Pedido não encontrado.Ver pedidos');
  }
  await conferir(page, 'não encontrado');
  await page.goto(servidor.url + INICIO[1]);
  await expect(principal(page)).toHaveText('Próxima entregaNenhuma entrega marcada.');
  const tentar = async () => [await mandar(context, 'put', `/pedidos/${pedido.id}`, { versao: 1, itens }), await mandar(context, 'post', `/pedidos/${pedido.id}/cancelar`)];
  for (const res of await tentar()) expect([res.status(), (await res.json()).error.code]).toEqual([404, 'PEDIDO_NAO_ENCONTRADO']);

  // A equipe cai em Hoje, e a API recusa.
  const func = await contas.convidar('Otávio', 'funcionario');
  await contas.criarPelaApi(servidor.url, func);
  await contas.entrarPelaApi(context, servidor.url, func);
  await page.goto(`${servidor.url}${ALTERAR[1]}?pedido=${pedido.id}`);
  await estaNoInicio(page, 'funcionario');
  for (const res of await tentar()) expect(res.status()).toBe(403);
  expect(await doBanco(pedido.id)).toEqual({ status: 'enviado', versao: 1, observacao: 'segredo da Mara', versoes: 0 });
});

test('30: nomes longos e letra a 200% em Início, Alterar, nas perguntas e no aviso de repetir', async ({ page, context }) => {
  const rua = `${LONGO}${LONGO} ${'com nome comprido '.repeat(3)}`.trim();
  const pia = await novaPessoa('Pia', { ruas: [rua] });
  const [{ nome: unidade }] = await sql("insert into unidades (nome) values ('Caixote de madeira reforçado') returning nome");
  const nomes = [`${LONGO}${LONGO} italianíssimo`, `${LONGO}${LONGO} em falta`];
  for (const nome of nomes) vinculos[`${nome}, ${unidade}`] = await criarProduto(nome, unidade, '99.99', '30 bandejas de 500 g cada uma!');
  await contas.entrarPelaApi(context, servidor.url, pia);
  const pedido = await pedirPelaApi(context, { [`${nomes[0]}, ${unidade}`]: 9, [`${nomes[1]}, ${unidade}`]: 1, [KG]: 12.345 }, { observacao: 'x'.repeat(200) });
  try {
    await page.goto(servidor.url + INICIO[1]);
    await expect(repetir(page)).toBeVisible();
    await conferir(page, 'início');
    await verPedido(page, pedido);
    await conferir(page, 'pedido');
    await irAlterar(page);
    await conferir(page, 'alterar');
    // Produto em falta: não aumenta, e o que foi digitado fica.
    await sql('update produtos set disponivel = false where nome = $1', [nomes[1]]);
    await campo(page, `${nomes[1]}, ${unidade}`).fill('5');
    await salvar(page).tap();
    await expect(alerta(page)).toHaveText(`${nomes[1]} não está disponível agora. Não dá para aumentar a quantidade.`);
    await expect(campo(page, `${nomes[1]}, ${unidade}`)).toHaveValue('5');
    await conferir(page, 'produto em falta');
    // Tudo tirado: diz para cancelar.
    for (const nome of [`${nomes[0]}, ${unidade}`, `${nomes[1]}, ${unidade}`, KG]) await botao(page, `Tirar ${nome}`).tap();
    await salvar(page).tap();
    await expect(alerta(page)).toHaveText('Para tirar tudo, cancele o pedido.');
    await conferir(page, 'sem itens');
    await item(page, 'Início').tap();
    await repetir(page).tap();
    await expect(page.getByText(`Ficaram de fora: ${nomes[1]}.`)).toBeVisible();
    await conferir(page, 'aviso de repetir');
  } finally {
    await sql('update produtos set ativo = false where nome = any($1)', [nomes]);
  }
});
