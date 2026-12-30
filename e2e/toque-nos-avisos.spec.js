// 1.10c, além de `avisos-no-lugar.spec.js`: o dedo que cai na hora em que cada aviso entra ou sai toca o que a pessoa mirou, em Catálogo, Lançar, Coleta e Resolver item.
// Também o recusado, que não some atrás de um aviso de sucesso, e o envio que falha ao abrir o app.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { aviso, esperarApp, faixa, publicarVersao } = require('./helpers');
const { voltarParaFrente } = require('./contas');
const { CATALOGO, REVISAR, principal, campo, mais, enviar, rascunho, conferir } = require('./loja');
const { estaNaTela, item } = require('./telas');
const { COLETA, LANCAR, ENVIOS, CAIXA, abrirColetas, irLancar, lancar, escolherProduto, escolherFornecedor, naFila, esperarFila } = require('./coletas');

let tudo;
let contas, servidor, sql, criarProduto, novaPessoa, rui, celular, gravar, gravadas;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, criarProduto, novaPessoa, rui, celular, gravar, gravadas } = tudo);
  for (let i = 10; i < 30; i += 1) await criarProduto(`Verdura ${i}`, 'Caixa', '10.00');
});
test.beforeEach(() => tudo.preparar());
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const recusa = (status, code, message) => [status, JSON.stringify({ success: false, error: { code, message } })];
const DEFEITO = recusa(503, 'SISTEMA_OCUPADO', 'Tente de novo.');
const RECUSA = recusa(409, 'NAO_PODE', 'Motivo de teste.');
const HOJE = ['Hoje', '/equipe/hoje/'];
const responder = (serve, [status, corpo]) =>
  (servidor.antes = (req, res) => serve(req) && Boolean(res.writeHead(status, { 'Content-Type': 'application/json' }).end(corpo)));
const daFila = (req) => req.method === 'POST' && req.url === '/api/coleta/lancamentos';
const semServidor = () =>
  (servidor.antes = (req, res) => {
    if (!req.url.startsWith('/api/')) return false;
    res.destroy();
    return true;
  });
// Segura o envio até ele ser solto, com a resposta do servidor ou com `defeito`.
function segurar(serve) {
  let presa;
  servidor.antes = (req, res) => serve(req) && Boolean((presa = [req, res]));
  return {
    esperar: () => expect.poll(() => presa !== undefined).toBe(true),
    soltar(defeito) {
      servidor.antes = null;
      const [req, res] = presa;
      if (defeito) res.writeHead(defeito[0], { 'Content-Type': 'application/json' }).end(defeito[1]);
      else servidor.responder(req, res);
    },
  };
}

// Marca tudo que daria para tocar agora, e depois diz o que está no lugar de cada um.
const ALVOS = 'main :is(a, button, input, select, label), nav a, nav + *, header a';
const marcar = (page) =>
  page.evaluate((alvos) => {
    window.marcados = [...document.querySelectorAll(alvos)].flatMap((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      return height > 0 && el.contains(document.elementFromPoint(x, y)) ? [{ el, x, y, nome: el.getAttribute('aria-label') ?? el.innerText.split('\n')[0] }] : [];
    });
    return window.marcados.length;
  }, ALVOS);
const noLugar = (page) =>
  page.evaluate(() => {
    const [trocados, botoes, cobertos] = [[], [], []];
    for (const { el, x, y, nome } of window.marcados) {
      const agora = document.elementFromPoint(x, y);
      if (el.contains(agora)) continue;
      const dono = agora?.closest('a, button, input, select, label');
      const doAviso = agora?.closest('[data-faixas], [data-ha-versao], [role=alert]') ?? agora?.closest('main')?.querySelector('[role=alert]')?.parentElement.contains(agora);
      if (!doAviso && dono) trocados.push(`${nome} -> ${dono.getAttribute('aria-label') ?? dono.innerText}`);
      else if (dono) botoes.push(`${nome} -> ${dono.getAttribute('aria-label') ?? dono.innerText}`);
      else cobertos.push(nome);
    }
    return { trocados, botoes, cobertos };
  });
// O aviso entra ou sai, e o dedo cai onde `alvo` estava. Devolve o que mudou de dono na tela toda.
async function comODedo(page, onde, alvo, mudar) {
  const { x, y, width, height } = await alvo.boundingBox();
  expect(await marcar(page)).toBeGreaterThan(3);
  await mudar();
  const { trocados, botoes, cobertos } = await noLugar(page);
  console.log(`[toque] ${onde}: trocados ${trocados.length}, sob botão do aviso ${JSON.stringify(botoes)}, sob o texto ${cobertos.length}`);
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  expect([onde, trocados]).toEqual([onde, []]);
}

// Com as linhas de Coleta mudando, o toque abre o produto mirado ou nada. Se nada abriu, o segundo toque abre.
async function abreOCertoOuNada(page, alvo, nome) {
  const aberto = page.getByRole('heading', { level: 2, name: /, Caixa/ });
  // Tempo de sobra para uma tela errada abrir, e para a lista voltar a aceitar toques.
  await page.waitForTimeout(1000);
  if ((await aberto.count()) === 0) {
    await estaNaTela(page, 'funcionario', COLETA);
    await alvo.tap();
  }
  await expect(aberto).toHaveText(nome);
}

test('Catálogo do cliente: cada aviso entra e sai, e o toque em "+" soma sempre o produto mirado', async ({ browser }) => {
  test.setTimeout(120_000);
  const iara = await novaPessoa('Iara');
  const { page } = await celular(browser, iara);
  await page.goto(servidor.url + CATALOGO[1]);
  const alvo = mais(page, 'Verdura 11, Caixa');
  await alvo.tap();
  await esperarApp(page);
  await page.waitForLoadState('networkidle');
  await alvo.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  let n = 1;
  const passo = async (onde, mudar) => {
    await comODedo(page, `Catálogo, ${onde}`, alvo, mudar);
    n += 1;
    await expect(campo(page, 'Verdura 11, Caixa')).toHaveValue(String(n));
    await expect.poll(async () => (await rascunho(page)).valor.itens.map(({ nome, quantidade }) => [nome, quantidade])).toEqual([['Verdura 11', n]]);
  };
  const conexaoEntra = async () => {
    semServidor();
    await voltarParaFrente(page);
    await expect(faixa(page)).toBeVisible();
    await expect(principal(page).getByRole('alert')).toBeVisible();
  };
  const conexaoSai = async () => {
    servidor.antes = null;
    await voltarParaFrente(page);
    await expect(faixa(page)).toHaveCount(0);
    await expect(principal(page).getByRole('alert')).toHaveCount(0);
  };
  await passo('a conexão entra', conexaoEntra);
  await passo('a conexão sai', conexaoSai);
  await passo('a versão nova entra', async () => {
    publicarVersao(servidor.pasta, 'toque-catalogo');
    await voltarParaFrente(page);
    await expect(aviso(page)).toBeVisible();
  });
  await passo('a conexão cobre a versão nova', conexaoEntra);
  await passo('a conexão sai, e a versão nova volta', conexaoSai);

  // O pedido enviado com a pessoa já de volta ao Catálogo: falha e, depois, sucesso.
  for (const defeito of [DEFEITO, null]) {
    await page.goto(servidor.url + REVISAR[1]);
    await expect(page.getByLabel('Data da entrega')).not.toHaveValue('');
    const presa = segurar((req) => req.method === 'POST' && req.url === '/api/pedidos');
    await enviar(page).tap();
    await presa.esperar();
    await item(page, 'Catálogo').tap();
    await estaNaTela(page, 'cliente', CATALOGO);
    await alvo.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(400);
    const entendi = page.getByRole('button', { name: 'Entendi' });
    if (defeito) {
      await passo('a falha entra', async () => {
        presa.soltar(defeito);
        await expect(entendi).toBeVisible();
      });
      await passo('a falha sai', async () => {
        await entendi.tap();
        await expect(entendi).toHaveCount(0);
      });
    } else {
      await comODedo(page, 'Catálogo, o sucesso entra', alvo, async () => {
        presa.soltar();
        await expect(page.getByRole('status').filter({ hasText: /pedido/i })).toBeVisible();
      });
      // O pedido saiu do aparelho: o toque começa outro, com o produto mirado.
      await expect.poll(async () => (await rascunho(page))?.valor.itens.map(({ nome }) => nome)).toEqual(['Verdura 11']);
      await page.screenshot({ path: test.info().outputPath('sucesso.png') });
    }
  }
});

for (const [nome, tela] of [['Lançar', LANCAR], ['Coleta', COLETA]]) {
  test(`${nome}: cada aviso entra e sai, e o toque abre sempre o produto mirado`, async ({ browser }) => {
    test.setTimeout(180_000);
    for (let i = 10; i < 30; i += 1) await gravar(rui, { produto: `Verdura ${i}`, quantidade: 3 });
    const { page } = await celular(browser, rui);
    await page.goto(servidor.url + COLETA[1]);
    await expect(page.getByRole('link', { name: /^Verdura 29/ })).toBeVisible();
    await esperarApp(page);
    const emLancar = tela === LANCAR;
    const alvo = emLancar ? page.getByRole('button', { name: 'Verdura 12, Caixa' }) : principal(page).getByRole('link', { name: /^Verdura 12, Caixa/ });
    async function chegar() {
      await item(page, 'Coleta').tap();
      await estaNaTela(page, 'funcionario', COLETA);
      if (emLancar) await irLancar(page).tap();
      await estaNaTela(page, 'funcionario', tela);
      await alvo.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    }
    async function passo(onde, mudar, { chegou = false, linhasMudam = false } = {}) {
      if (!chegou) {
        await chegar();
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(400);
      }
      await comODedo(page, `${nome}, ${onde}`, alvo, mudar);
      if (linhasMudam) await abreOCertoOuNada(page, alvo, 'Verdura 12, Caixa');
      else await expect(page.getByRole('heading', { level: 2, name: 'Verdura 12, Caixa' }), onde).toBeVisible();
    }
    const some = (texto) => expect(page.getByText(texto)).toHaveCount(0);

    await passo('a conexão entra', async () => {
      semServidor();
      await voltarParaFrente(page);
      await expect(faixa(page)).toBeVisible();
    });
    await passo('a conexão sai', async () => {
      servidor.antes = null;
      await voltarParaFrente(page);
      await expect(faixa(page)).toHaveCount(0);
    });
    await passo('a versão nova entra', async () => {
      publicarVersao(servidor.pasta, `toque-${nome}`);
      await voltarParaFrente(page);
      await expect(aviso(page)).toBeVisible();
    });

    // Anular com a resposta presa e sair: o resultado chega com a pessoa em outra tela.
    for (const defeito of [DEFEITO, null]) {
      await item(page, 'Coleta').tap();
      await page.getByRole('link', { name: /^Verdura 29/ }).tap();
      await page.getByRole('link', { name: /^Anular/ }).first().tap();
      await page.getByRole('radio', { name: 'Quantidade errada' }).check();
      const presa = segurar((req) => req.url.endsWith('/anular'));
      await page.getByRole('button', { name: /^Anular/ }).tap();
      await presa.esperar();
      const entendi = page.getByRole('button', { name: 'Entendi' });
      await passo(defeito ? 'a falha entra' : 'o sucesso entra', async () => {
        presa.soltar(defeito);
        await expect(defeito ? entendi : page.getByText('O lançamento foi anulado.')).toBeVisible();
      }, { linhasMudam: !defeito && !emLancar }); // O anulado sai da lista de cima.
      if (defeito) {
        await passo('a falha sai', async () => {
          await entendi.tap();
          await expect(entendi).toHaveCount(0);
        });
      }
    }

    // A fila: um segundo depois de lançar, a faixa entra com a pessoa já em outra tela.
    responder(daFila, DEFEITO);
    await item(page, 'Coleta').tap();
    await irLancar(page).tap();
    // Já está na lista de hoje: aqui só os avisos entram e saem. A linha nova tem o próprio teste.
    await escolherProduto(page, 'Verdura 10, Caixa');
    await campo(page, 'Verdura 10, Caixa').fill('6');
    await escolherFornecedor(page, 'João');
    await lancar(page).tap();
    await estaNaTela(page, 'funcionario', COLETA);
    if (emLancar) await irLancar(page).tap();
    await alvo.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await passo('a fila entra', () => expect(page.getByText('1 aguardando envio')).toBeVisible(), { chegou: true });
    await passo('a fila vira recusado', async () => {
      responder(daFila, RECUSA);
      await voltarParaFrente(page);
      await expect(page.getByText('1 não foi aceito')).toBeVisible();
    });
    // Sai da lista em outra aba do mesmo aparelho.
    await passo('o recusado sai', async () => {
      servidor.antes = null;
      const outra = await page.context().newPage();
      await outra.goto(servidor.url + ENVIOS[1]);
      await outra.getByRole('button', { name: 'Tentar de novo' }).tap();
      await expect(principal(outra)).toContainText('Tudo enviado.');
      await outra.close();
      await some('1 não foi aceito');
    });
    expect((await gravadas()).filter(({ qtd }) => qtd === 6)).toHaveLength(1);
  });
}

test('Coleta, com internet comum: o lançamento que chega vira uma linha nova, e o toque abre a linha mirada ou nada', async ({ browser }) => {
  test.setTimeout(60_000);
  for (let i = 10; i < 30; i += 1) await gravar(rui, { produto: `Verdura ${i}`, quantidade: 3 });
  const { page } = await celular(browser, rui);
  await page.goto(servidor.url + COLETA[1]);
  await expect(page.getByRole('link', { name: /^Verdura 12, Caixa/ })).toBeVisible();
  await irLancar(page).tap();
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('6');
  await escolherFornecedor(page, 'João');
  // Cada resposta leva 400 ms, como em um celular com 4G.
  servidor.antes = (req, res) => req.url.startsWith('/api/coleta') && Boolean(setTimeout(() => servidor.responder(req, res), 400));
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  const alvo = page.getByRole('link', { name: /^Verdura 12, Caixa/ });
  await expect(alvo).toBeVisible();
  const desde = Date.now();
  const { x, y, width, height } = await alvo.boundingBox();
  // A cada quadro: `toBeVisible` olha de tempos em tempos, e o toque poderia vir depois do meio segundo em que a lista o ignora.
  await page.waitForFunction(() => [...document.querySelectorAll('main a')].some((link) => /^Tomate italiano, Caixa/.test(link.getAttribute('aria-label') ?? link.textContent)), null, { polling: 'raf' });
  console.log(`[tempo] a linha nova entra ${Date.now() - desde} ms depois de a tela aparecer`);
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await abreOCertoOuNada(page, alvo, 'Verdura 12, Caixa');
});

// O item escrito por uma cliente, aberto pelo admin em Resolver item.
async function itemAberto(browser, nome) {
  const { page: daCliente, context } = await celular(browser, await novaPessoa(nome));
  const { data } = await (await context.request.get(`${servidor.url}/api/opcoes-de-entrega`)).json();
  const [{ id: unidadeId }] = await sql("select id from unidades where nome = 'Caixa'");
  const res = await context.request.post(`${servidor.url}/api/pedidos`, {
    headers: { Origin: servidor.url },
    data: { id: randomUUID(), dataEntrega: data.datas[3].data, enderecoId: data.enderecos[0].id, itens: [], itensDigitados: [{ nome: 'gilo', unidadeId, quantidade: 2 }] },
  });
  expect(res.status()).toBe(201);
  const { pedido } = (await res.json()).data;
  const { page } = await celular(browser, contas.admin);
  await page.goto(`${servidor.url}/equipe/hoje/item/?id=${pedido.itens[0].id}`);
  await expect(page.getByRole('button', { name: 'Salvar', exact: true })).toBeVisible();
  return { page, daCliente, pedido };
}

for (const forma of ['Aceitar só desta vez', 'Cadastrar no catálogo']) {
  test(`Resolver item, "${forma}": se o servidor falha ao salvar, a tela diz`, async ({ browser }) => {
    const { page } = await itemAberto(browser, `Nina ${forma}`);
    await page.getByRole('radio', { name: forma, exact: true }).check();
    responder((req) => req.method === 'POST', DEFEITO);
    await page.getByRole('button', { name: 'Salvar', exact: true }).tap();
    await expect(principal(page).getByRole('alert')).toContainText('Tente de novo.');
  });
}

test('Resolver item: o aviso preso da lista de produtos entra e sai sem mover o formulário, não o envia, não perde a escolha nem cobre "Salvar"', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, daCliente: aDora, pedido } = await itemAberto(browser, 'Dora');
  const opcao = (nome) => page.getByRole('radio', { name: nome, exact: true });
  await opcao('Recusar').check();
  await page.getByLabel('Motivo').fill('Só temos uma');
  // A cliente muda o pedido com o item aberto.
  await aDora.goto(`${servidor.url}/cliente/pedidos/alterar/?pedido=${pedido.id}`);
  await campo(aDora, 'gilo, Caixa').fill('7');
  await aDora.getByRole('button', { name: 'Salvar', exact: true }).tap();
  await estaNaTela(aDora, 'cliente', ['Pedido', '/cliente/pedidos/ver/']);
  await page.getByRole('button', { name: 'Salvar', exact: true }).tap();
  // Ao recomeçar o formulário, só a lista de produtos demora e falha.
  const produtos = segurar((req) => req.method === 'GET' && req.url === '/api/produtos');
  await page.getByRole('button', { name: 'Ver como ficou' }).tap();
  await produtos.esperar();
  await expect(page.getByRole('button', { name: 'Ver como ficou' })).toHaveCount(0);
  await opcao('Ligar a um produto do catálogo').check();
  await page.getByLabel('Produto', { exact: true }).selectOption({ label: 'Verdura 15' });
  await page.waitForTimeout(400);
  const alerta = principal(page).getByRole('alert');
  const topos = () => page.evaluate(() => [...document.querySelectorAll('main form :is(input, select, button)')].map((el) => Math.round(el.getBoundingClientRect().top + scrollY)));
  const antes = await topos();
  await marcar(page);
  produtos.soltar(DEFEITO);
  await expect(alerta).toContainText('Não foi possível atualizar. A lista pode estar antiga.');
  const { trocados, botoes } = await noLugar(page);
  console.log('[toque] Resolver item, o aviso preso entra:', JSON.stringify({ trocados, botoes }));
  expect([await topos(), trocados]).toEqual([antes, []]);
  await expect(alerta).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('Produto', { exact: true }).locator('option:checked')).toHaveText('Verdura 15');
  await page.screenshot({ path: test.info().outputPath('preso.png') });
  await conferir(page, 'resolver item com o aviso preso');
  // Rolada até o fim, "Salvar" fica livre.
  const salvar = page.getByRole('button', { name: 'Salvar', exact: true });
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await page.screenshot({ path: test.info().outputPath('no-fim.png') });
  await expect.poll(() => salvar.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return [0.1, 0.5, 0.9].every((parte) => el.contains(document.elementFromPoint(left + width / 2, top + height * parte)));
  }), '"Salvar" livre no fim da página').toBe(true);

  servidor.antes = null;
  const posts = servidor.pedidos.filter(({ metodo }) => metodo === 'POST').length;
  await principal(page).getByRole('button', { name: 'Tentar de novo' }).tap();
  await expect(alerta).toHaveCount(0);
  expect([await topos(), servidor.pedidos.filter(({ metodo }) => metodo === 'POST').length]).toEqual([antes, posts]);
  await expect(page.getByLabel('Produto', { exact: true }).locator('option:checked')).toHaveText('Verdura 15');
  await salvar.tap();
  await estaNaTela(page, 'admin', ['Itens aguardando', '/equipe/pedidos/aguardando/']);
  expect(await sql('select situacao, nome from pedido_itens where pedido_id = $1', [pedido.id])).toEqual([{ situacao: 'ok', nome: 'Verdura 15' }]);
});

async function deixarNaFila(page, resposta) {
  await page.goto(servidor.url + COLETA[1]);
  await esperarApp(page);
  responder(daFila, resposta);
  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('6');
  await escolherFornecedor(page, 'João');
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
}

for (const falha of ['a resposta se perde', '503', 'a sessão também falha']) {
  test(`o envio falha ao abrir o app (${falha}): vai sozinho na tentativa seguinte, uma vez, sem nenhum toque`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { page, context } = await celular(browser, rui);
    await deixarNaFila(page, DEFEITO);
    await expect(page.getByText('1 aguardando envio')).toBeVisible();
    const [{ em }] = await naFila(page);
    await page.close();
    let envios = 0;
    let sessoes = 0;
    servidor.antes = (req, res) => {
      if (falha === 'a sessão também falha' && req.url === '/api/sessao' && (sessoes += 1) === 1) return Boolean(res.destroy());
      if (!daFila(req)) return false;
      envios += 1;
      if (envios > 1 || falha === 'a sessão também falha') return false;
      if (falha === '503') return Boolean(res.writeHead(503, { 'Content-Type': 'application/json' }).end(DEFEITO[1]));
      // Gravou, e a resposta não chegou.
      res.end = () => res.destroy();
      return false;
    };
    const nova = await context.newPage();
    const inicio = Date.now();
    await nova.goto(servidor.url + HOJE[1]);
    await estaNaTela(nova, 'funcionario', HOJE);
    await expect.poll(async () => (await naFila(nova)).length, { timeout: 30_000 }).toBe(0);
    console.log(`[tempo] ${falha}: ${Date.now() - inicio} ms, ${envios} envios`);
    expect(Date.now() - inicio).toBeLessThan(25_000);
    expect(envios).toBe(falha === 'a sessão também falha' ? 1 : 2);
    await expect(nova.getByText(/aguardando envio/)).toHaveCount(0);
    const gravados = await sql('select quantidade::int as qtd, extract(epoch from lancado_em)::float * 1000 as em from coletas');
    expect(gravados.map(({ qtd }) => qtd)).toEqual([6]);
    expect(Math.abs(gravados[0].em - em)).toBeLessThan(1500);
  });
}

test('recusado na fila: continua à vista com o aviso de sucesso que vem com a tela e com o que chega depois, com letra normal e a 200%', async ({ browser }) => {
  test.setTimeout(120_000);
  await gravar(rui, { produto: 'Verdura 29', quantidade: 3 });
  const { page } = await celular(browser, rui);
  await deixarNaFila(page, RECUSA);
  const recusado = page.getByText('1 não foi aceito');
  await expect(recusado).toBeVisible();
  servidor.antes = null;

  const anular = async () => {
    await page.getByRole('link', { name: /^Anular/ }).first().tap();
    await page.getByRole('radio', { name: 'Quantidade errada' }).check();
    await page.getByRole('button', { name: /^Anular/ }).tap();
  };
  // Com a tela: o sucesso em cima, e o recusado embaixo.
  await page.getByRole('link', { name: /^Verdura 29/ }).tap();
  await anular();
  await estaNaTela(page, 'funcionario', LANCAR);
  await expect(page.getByText('Lançamento anulado.')).toBeVisible();
  await expect(recusado).toBeInViewport({ ratio: 1 });
  await conferir(page, 'sucesso e recusado');
  await page.screenshot({ path: test.info().outputPath('sucesso-e-recusado.png') });

  // Depois: o sucesso espera, e o recusado não sai em nenhum quadro.
  await gravar(rui, { produto: 'Verdura 28', quantidade: 3 });
  await page.goto(servidor.url + COLETA[1]);
  await page.getByRole('link', { name: /^Verdura 28/ }).tap();
  const presa = segurar((req) => req.url.endsWith('/anular'));
  await anular();
  await presa.esperar();
  await item(page, 'Hoje').tap();
  await estaNaTela(page, 'funcionario', HOJE);
  await expect(recusado).toBeVisible();
  await page.evaluate(() => {
    window.semRecusado = 0;
    const olhar = () => {
      if (!document.body.innerText.includes('1 não foi aceito')) window.semRecusado += 1;
      requestAnimationFrame(olhar);
    };
    olhar();
  });
  presa.soltar();
  await expect.poll(async () => (await gravadas()).filter(({ motivo }) => motivo).length).toBe(2);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.semRecusado)).toBe(0);
  await expect(recusado).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath('recusado-depois.png') });

  await page.getByRole('link', { name: 'Ver envios' }).tap();
  await expect(principal(page)).toContainText('Motivo de teste.');
  await page.getByRole('button', { name: 'Tentar de novo' }).tap();
  await expect(principal(page)).toContainText('Tudo enviado.');
  await esperarFila(page);
});
