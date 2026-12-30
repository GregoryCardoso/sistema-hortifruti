// 1.10c, além de `fila-sem-internet.spec.js`: rede ruim misturada, app fechado e conta trocada no meio do envio, recusa de verdade, aparelho lento e o que se move na tela.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { esperarApp, faixa, semIds } = require('./helpers');
const { SENHA, voltarParaFrente, entrar, sair, abrirConta, botaoSair } = require('./contas');
const { principal, campo } = require('./loja');
const { estaNaTela, anotarQuadros } = require('./telas');
const { COLETA, LANCAR, ENVIOS, CAIXA, abrirColetas, linhas, irLancar, lancar, escolherProduto, escolherFornecedor, naFila, esperarFila } = require('./coletas');

let tudo;
let contas, servidor, sql, criarProduto, novaPessoa, rui, ana, celular, gravadas, abrir;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, criarProduto, novaPessoa, rui, celular, gravadas, abrir } = tudo);
  ana = await contas.convidar('Ana', 'funcionario');
  await contas.criarPelaApi(servidor.url, ana);
});
test.beforeEach(() => tudo.preparar());
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const DEFEITO = [503, JSON.stringify({ success: false, error: { code: 'SISTEMA_OCUPADO', message: 'Tente de novo.' } })];
const ehLancar = (req) => req.method === 'POST' && req.url === '/api/coleta/lancamentos';
const ehAnular = (req) => req.method === 'POST' && req.url.endsWith('/anular');
const DESFEITO = 'Desfeito antes de ser enviado.';
const idDe = async ({ telefone }) => (await sql('select id from perfis where telefone = $1', [telefone]))[0].id;

async function preparado(browser, pessoa, papel = 'funcionario') {
  const { page, context } = await celular(browser, pessoa);
  await abrir(page, papel);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('opcoes-da-coleta'))).not.toBeNull();
  await esperarApp(page);
  return { page, context };
}
async function preencher(page, quantidade) {
  await page.goto(servidor.url + LANCAR[1]);
  if (!(await page.evaluate(() => navigator.onLine))) {
    await expect(faixa(page)).toBeVisible();
    await expect(principal(page)).toContainText('Sem internet. Pode lançar');
  }
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill(quantidade);
  await escolherFornecedor(page, 'João');
}
async function lancarUm(page, quantidade, papel = 'funcionario') {
  await preencher(page, quantidade);
  await lancar(page).tap();
  await estaNaTela(page, papel, COLETA);
}
// Copia o último item da fila, com outro id e a quantidade seguinte.
const copiar = (page, ids) =>
  page.evaluate(async (novos) => {
    const esperar = (p) => new Promise((resolve, reject) => Object.assign(p, { onsuccess: () => resolve(p.result), onerror: () => reject(p.error) }));
    const banco = await esperar(indexedDB.open('fila'));
    const envios = banco.transaction('envios', 'readwrite').objectStore('envios');
    const { ordem, ...modelo } = (await esperar(envios.getAll())).at(-1);
    let quantidade = modelo.corpo.quantidade;
    for (const id of novos) {
      quantidade += 1;
      await esperar(envios.add({ ...modelo, id, corpo: { ...modelo.corpo, quantidade }, texto: `${quantidade} Caixa de Tomate italiano, de João` }));
    }
    banco.close();
    return ordem;
  }, ids);

test('40 lançamentos com a rede caindo, respostas perdidas, defeitos, página de Wi-Fi e o app fechado no meio: 40 linhas, na hora do toque', async ({ browser }) => {
  test.setTimeout(180_000);
  let { page, context } = await preparado(browser, rui);
  await context.setOffline(true);
  for (const quantidade of ['1', '2', '3']) await lancarUm(page, quantidade);
  await copiar(page, Array.from({ length: 37 }, () => randomUUID()));
  // Copiado por fora do app: só aparece ao abrir de novo.
  await page.goto(servidor.url + COLETA[1]);
  await expect(page.getByText('40 aguardando envio')).toBeVisible();
  const hora = Object.fromEntries((await naFila(page)).map(({ id, em }) => [id, em]));
  await page.waitForTimeout(3000);

  let n = 0;
  const casos = { grava: 0, perdida: 0 };
  servidor.antes = (req, res) => {
    if (!ehLancar(req)) return false;
    n += 1;
    const caso = n % 8;
    if (caso === 1) res.writeHead(500, { 'Content-Type': 'text/html' }).end('<html>erro</html>');
    else if (caso === 2) res.writeHead(DEFEITO[0], { 'Content-Type': 'application/json' }).end(DEFEITO[1]);
    else if (caso === 3) res.writeHead(200, { 'Content-Type': 'text/html' }).end('<html>Entre no Wi-Fi</html>');
    else if (caso === 4) res.writeHead(404, { 'Content-Type': 'text/html' }).end('<html>Entre no Wi-Fi</html>');
    else if (caso === 5) res.destroy();
    else if (caso === 6) {
      casos.perdida += 1;
      res.end = () => res.destroy();
      return false;
    } else {
      casos.grava += 1;
      return false;
    }
    return true;
  };
  for (let volta = 0; volta < 8; volta += 1) {
    await context.setOffline(false);
    await voltarParaFrente(page);
    await page.waitForTimeout(60 + 40 * volta);
    if (volta % 3 === 1) await context.setOffline(true);
    if (volta % 3 === 2) {
      // O app fecha no meio.
      await page.close();
      page = await context.newPage();
      await page.goto(servidor.url + COLETA[1]);
    }
  }
  expect(casos.grava).toBeGreaterThan(0);
  expect(casos.perdida).toBeGreaterThan(0);
  servidor.antes = null;
  await context.setOffline(false);
  await voltarParaFrente(page);
  await expect.poll(async () => (await naFila(page)).length, { timeout: 45_000 }).toBe(0);
  const gravados = await sql('select id, quantidade::int as qtd, motivo_anulacao as motivo, extract(epoch from lancado_em)::float * 1000 as em from coletas order by quantidade');
  expect(gravados.map(({ qtd, motivo }) => [qtd, motivo])).toEqual(Array.from({ length: 40 }, (_, i) => [i + 1, null]));
  for (const { id, em } of gravados) expect(Math.abs(em - hora[id])).toBeLessThan(2000);
  await page.goto(servidor.url + COLETA[1]);
  await expect.poll(() => linhas(page)).toEqual([`${CAIXA} 820, de João`]);
});

for (const gravou of [true, false]) {
  test(`app fechado com o envio no meio, ${gravou ? 'depois' : 'antes'} de o servidor gravar: ao reabrir, vai uma vez só`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { page, context } = await preparado(browser, rui);
    let chegou = 0;
    servidor.antes = (req, res) => {
      if (!ehLancar(req)) return false;
      chegou += 1;
      // Grava, e a resposta nunca vai.
      res.end = () => res;
      return !gravou;
    };
    await lancarUm(page, '6');
    await expect.poll(() => chegou).toBe(1);
    await expect.poll(async () => (await gravadas()).length).toBe(gravou ? 1 : 0);
    await page.close();
    servidor.antes = null;
    const nova = await context.newPage();
    await nova.goto(servidor.url + COLETA[1]);
    await esperarFila(nova);
    expect((await gravadas()).map(({ qtd, por }) => [qtd, por])).toEqual([[6, 'Rui']]);
    await expect.poll(() => linhas(nova)).toEqual([`${CAIXA} 6, de João`]);
  });
}

test('Rui sai e Ana entra em outra aba com o envio dele no meio: nada vai no nome dela, ela não vê nada, e os dele seguem quando ele volta', async ({ browser }) => {
  test.setTimeout(150_000);
  const { page, context } = await preparado(browser, rui);
  await context.setOffline(true);
  for (const quantidade of ['771', '772', '773']) await lancarUm(page, quantidade);
  const presas = [];
  servidor.antes = (req, res) => ehLancar(req) && presas.push(() => servidor.responder(req, res)) > 0;
  await context.setOffline(false);
  await expect.poll(() => presas.length).toBeGreaterThan(0);
  const outra = await context.newPage();
  await outra.goto(servidor.url + COLETA[1]);
  await sair(outra, rui, { naoEnviados: 3 });
  await entrar(outra, ana.telefone);
  await estaNaTela(outra, 'funcionario', ['Hoje', '/equipe/hoje/']);
  servidor.antes = null;
  presas.splice(0).forEach((atender) => atender());
  const vistos = await anotarQuadros(context);
  for (const aba of [page, outra]) {
    await aba.goto(servidor.url + COLETA[1]);
    await expect(principal(aba)).toContainText('Nada lançado neste dia.');
    await voltarParaFrente(aba);
    await aba.waitForTimeout(1500);
    await aba.goto(servidor.url + ENVIOS[1]);
    await expect(principal(aba)).toContainText('Tudo enviado.');
  }
  expect(await gravadas()).toEqual([]);
  expect(vistos.length).toBeGreaterThan(1);
  expect(vistos.filter((t) => /77[123]|aguardando envio|não foi aceito/.test(semIds(t)))).toEqual([]);
  // Ana lança o dela no mesmo aparelho.
  await lancarUm(page, '5');
  await expect.poll(async () => (await gravadas()).length).toBe(1);
  await sair(page, ana);
  await entrar(page, rui.telefone);
  await estaNaTela(page, 'funcionario', ['Hoje', '/equipe/hoje/']);
  await esperarFila(page);
  expect((await gravadas()).map(({ qtd, por }) => [qtd, por])).toEqual([[5, 'Ana'], [771, 'Rui'], [772, 'Rui'], [773, 'Rui']]);
});

test('desfazer com o envio no meio, com a resposta voltando ou perdida, e com a conexão caindo entre lançar e anular: uma linha, anulada', async ({ browser }) => {
  test.setTimeout(120_000);
  const { page } = await preparado(browser, rui);
  for (const [i, resposta] of ['volta', 'perdida', 'cai ao anular'].entries()) {
    const presas = [];
    let anulacoes = 0;
    servidor.antes = (req, res) => {
      if (ehAnular(req) && resposta === 'cai ao anular' && (anulacoes += 1) === 1) return res.destroy() && true;
      if (!ehLancar(req) || presas.length > 0) return false;
      const fim = res.end.bind(res);
      // Já gravou quando a pessoa desfaz.
      res.end = (...dados) => presas.push(() => (resposta === 'perdida' ? res.destroy() : fim(...dados)));
      return false;
    };
    await lancarUm(page, String(i + 1));
    await expect.poll(() => presas.length).toBe(1);
    await page.getByRole('link', { name: 'Ver envios' }).tap();
    await estaNaTela(page, 'funcionario', ENVIOS);
    await expect(principal(page)).toContainText('Enviando');
    await page.getByRole('button', { name: /^Desfazer: / }).tap();
    await page.getByRole('dialog').getByRole('button', { name: 'Desfazer' }).tap();
    await expect(principal(page)).toContainText('Desfeito. Vai entrar como anulado.');
    presas[0]();
    await voltarParaFrente(page);
    await expect(principal(page)).toContainText('Tudo enviado.', { timeout: 30_000 });
    expect((await gravadas()).at(-1)).toMatchObject({ qtd: i + 1, motivo: DESFEITO });
  }
  expect(await gravadas()).toHaveLength(3);
  await page.goto(servidor.url + COLETA[1]);
  await expect(principal(page)).toContainText('Nada lançado neste dia.');
});

test('recusado pelo servidor de verdade: fica, com o motivo, ao reabrir, ao sair e voltar; e vai com "Tentar de novo" quando passa a valer', async ({ browser }) => {
  test.setTimeout(120_000);
  await sql("insert into fornecedores (nome) values ('Zeca') on conflict do nothing");
  const { page, context } = await preparado(browser, rui);
  await context.setOffline(true);
  await page.goto(servidor.url + LANCAR[1]);
  await expect(principal(page)).toContainText('Sem internet. Pode lançar');
  await expect(faixa(page)).toBeVisible();
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('9');
  await escolherFornecedor(page, 'Zeca');
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  const [zeca] = await sql("delete from fornecedores where nome = 'Zeca' returning id");
  await context.setOffline(false);
  await expect(page.getByText('1 não foi aceito')).toBeVisible();
  const [{ erro }] = await naFila(page);
  expect(erro).toMatch(/fornecedor/i);
  const continua = async () => {
    await page.goto(servidor.url + ENVIOS[1]);
    await expect(page.getByRole('region', { name: 'Não foram aceitos (1)' })).toContainText(erro);
  };
  await continua();
  for (let i = 0; i < 3; i += 1) await voltarParaFrente(page);
  await continua();
  await sair(page, rui, { naoEnviados: 1 });
  await entrar(page, rui.telefone);
  await estaNaTela(page, 'funcionario', ['Hoje', '/equipe/hoje/']);
  await continua();
  expect(await gravadas()).toEqual([]);
  await sql("insert into fornecedores (id, nome) values ($1, 'Zeca')", [zeca.id]);
  await page.getByRole('button', { name: 'Tentar de novo' }).tap();
  await expect(principal(page)).toContainText('Tudo enviado.');
  expect((await gravadas()).map(({ qtd, de }) => [qtd, de])).toEqual([[9, 'Zeca']]);
});

test('sair sem internet com pendência não vale; reaberto, continua lá, e vai quando ela volta', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await preparado(browser, contas.admin, 'admin');
  await context.setOffline(true);
  await lancarUm(page, '6', 'admin');
  await abrirConta(page, contas.admin, { naoEnviados: 1 });
  await botaoSair(page).tap();
  await expect(principal(page).getByRole('alert')).toContainText('Não foi possível sair.');
  await page.close();
  const nova = await context.newPage();
  await nova.goto(servidor.url + ENVIOS[1]);
  await estaNaTela(nova, 'admin', ENVIOS);
  await expect(principal(nova)).toContainText('6 Caixa de Tomate italiano, de João');
  await context.setOffline(false);
  await expect(principal(nova)).toContainText('Tudo enviado.');
  expect((await gravadas()).map(({ qtd, por }) => [qtd, por])).toEqual([[6, 'Tio do Teste']]);
});

test('parado há 30 dias e 1 minuto não entra, com o motivo; há 29 dias entra no dia certo', async ({ browser }) => {
  test.setTimeout(120_000);
  for (const [dias, minutos] of [[30, 1], [29, 0]]) {
    const { page, context } = await celular(browser, rui);
    const toque = Date.now() - dias * 86_400_000 - minutos * 60_000;
    await page.clock.install({ time: toque });
    await abrir(page);
    await esperarApp(page);
    await context.setOffline(true);
    await lancarUm(page, String(dias));
    await page.goto(servidor.url + ENVIOS[1]);
    await page.clock.setSystemTime(Date.now());
    await context.setOffline(false);
    if (dias === 30) {
      await expect(page.getByRole('region', { name: 'Não foram aceitos (1)' })).toContainText('Passou de 30 dias e não pode mais entrar com a data certa. Se ainda vale, lance de novo.');
      expect(await gravadas()).toEqual([]);
    } else {
      await expect(principal(page)).toContainText('Tudo enviado.');
      const [{ em }] = await sql('select extract(epoch from lancado_em)::float * 1000 as em from coletas');
      expect(Math.abs(em - toque)).toBeLessThan(60_000);
    }
  }
});

test('o aparelho não responde: com internet, lança; sem ela, avisa, mantém o digitado e grava uma linha, com a hora do primeiro toque', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await celular(browser, rui);
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => new EventTarget();
  });
  await lancarUm(page, '1');
  await expect(page.getByText('Lançado: 1 Caixa de Tomate italiano, de João.')).toBeVisible();
  await esperarApp(page);
  await preencher(page, '2');
  await context.setOffline(true);
  const tocado = Date.now() / 1000;
  await lancar(page).tap();
  await expect(principal(page).getByRole('alert')).toContainText('não conseguiu guardar o lançamento', { timeout: 10_000 });
  await expect(page.getByText(/^Lançado/)).toHaveCount(0);
  await expect(campo(page, CAIXA)).toHaveValue('2');
  await page.waitForTimeout(3000);
  await context.setOffline(false);
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  const [, segundo, ...mais] = await sql('select quantidade::int as qtd, extract(epoch from lancado_em)::float as em from coletas order by recebido_em');
  expect([segundo.qtd, mais.length, Math.abs(segundo.em - tocado) < 2]).toEqual([2, 0, true]);
});

test('o aparelho guarda depois do prazo, e a pessoa toca de novo: os dois caminhos gravam uma linha só', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, context } = await preparado(browser, rui);
  await context.setOffline(true);
  await preencher(page, '6');
  // Outra parte do navegador ocupa o banco por 5 segundos.
  await page.evaluate(async () => {
    const banco = await new Promise((resolve) => Object.assign(indexedDB.open('fila'), { onsuccess: (e) => resolve(e.target.result) }));
    const loja = banco.transaction('envios', 'readwrite').objectStore('envios');
    const ate = Date.now() + 5000;
    const girar = () => {
      if (Date.now() < ate) loja.count().onsuccess = girar;
      else banco.close();
    };
    girar();
  });
  await lancar(page).tap();
  await expect(principal(page).getByRole('alert')).toContainText('não conseguiu guardar o lançamento', { timeout: 10_000 });
  expect(await gravadas()).toEqual([]);
  await esperarFila(page, 1);
  await context.setOffline(false);
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  await voltarParaFrente(page);
  await esperarFila(page);
  expect((await gravadas()).map(({ qtd }) => qtd)).toEqual([6]);
});

test('pela API: o corpo da fila só vale para quem lançou; colega, cliente e sem login não gravam nem anulam', async () => {
  const iara = await novaPessoa('Iara');
  const [{ id: fornecedorId }] = await sql("select id from fornecedores where nome = 'João'");
  const corpo = { id: randomUUID(), pessoaId: await idDe(rui), haSegundos: 60, fornecedorId, quantidade: 6, produtoUnidadeId: await tudo.vinculo('Tomate italiano', 'Caixa') };
  const cookieDe = async (pessoa) => {
    const res = await fetch(`${servidor.url}/api/sessao`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: servidor.url }, body: JSON.stringify({ telefone: pessoa.telefone, senha: SENHA }) });
    return res.headers.get('set-cookie').split(';')[0];
  };
  const chamar = async (cookie, caminho, dados) => {
    const res = await fetch(`${servidor.url}/api/coleta/lancamentos${caminho}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: servidor.url, ...(cookie && { Cookie: cookie }) }, body: JSON.stringify(dados) });
    return [res.status, (await res.json()).error?.code];
  };
  const [deRui, deAna, deIara] = [await cookieDe(rui), await cookieDe(ana), await cookieDe(iara)];
  expect(await chamar(deAna, '', corpo)).toEqual([409, 'OUTRA_PESSOA']);
  expect(await chamar(deIara, '', corpo)).toEqual([403, 'SEM_PERMISSAO']);
  expect(await chamar(null, '', corpo)).toEqual([401, 'SEM_SESSAO']);
  expect(await gravadas()).toEqual([]);
  const juntas = await Promise.all(Array.from({ length: 10 }, () => chamar(deRui, '', corpo)));
  expect(juntas.filter(([status]) => ![200, 201].includes(status))).toEqual([]);
  for (const cookie of [deAna, deIara, null]) expect((await chamar(cookie, `/${corpo.id}/anular`, { motivo: 'x y z' }))[0]).toBeGreaterThanOrEqual(400);
  expect((await gravadas()).map(({ qtd, por, motivo }) => [qtd, por, motivo])).toEqual([[6, 'Rui', null]]);
});

// Anota, a cada quadro, onde está cada botão ou linha da lista.
const vigiar = (context) =>
  context.addInitScript(() => {
    window.quadros = [];
    let ultimo;
    const olhar = () => {
      const itens = [...document.querySelectorAll('main li')].filter((li) => li.querySelector('a, button')).map((li) => ({ nome: li.innerText.split('\n')[0], topo: Math.round(li.getBoundingClientRect().top + scrollY), altura: Math.round(li.getBoundingClientRect().height) }));
      const chave = `${location.pathname} ${itens.length} ${itens[0]?.nome} ${itens[0]?.topo}`;
      if (itens.length > 0 && chave !== ultimo) {
        ultimo = chave;
        window.quadros.push({ em: Math.round(performance.now()), tela: location.pathname, itens, avisos: [...document.querySelectorAll('[role=status]')].map((el) => el.innerText.replace(/\s+/g, ' ')).filter(Boolean) });
      }
      requestAnimationFrame(olhar);
    };
    requestAnimationFrame(olhar);
  });
// Os empurrões da tela: quanto a lista desceu e quanto tempo depois de aparecer.
async function empurroes(page, tela) {
  const quadros = (await page.evaluate(() => window.quadros)).filter((q) => q.tela === tela);
  return quadros.slice(1).map((q, i) => ({ desceu: q.itens[0].topo - quadros[i].itens[0].topo, depoisDe: q.em - quadros[0].em, avisos: q.avisos, antes: quadros[i], agora: q })).filter(({ desceu }) => desceu !== 0);
}
const PRODUTOS = ['Abobrinha', 'Alface', 'Batata', 'Beterraba', 'Cenoura', 'Chuchu', 'Couve', 'Jiló'];
// O que se abre ao tocar, logo depois do empurrão, no lugar em que cada produto estava.
function trocados({ antes, agora }) {
  return antes.itens.flatMap(({ nome, topo, altura }) => {
    const y = topo + altura / 2;
    const alvo = agora.itens.find((i) => y >= i.topo && y < i.topo + i.altura);
    return alvo && alvo.nome !== nome ? [`${nome} -> ${alvo.nome}`] : [];
  });
}

// Antes disso, ninguém viu a lista a tempo de tocar nela.
const DA_PARA_TOCAR_MS = 200;
const perigosos = (lista) => lista.filter(({ depoisDe }) => depoisDe >= DA_PARA_TOCAR_MS);
const medida = (caso, lista) => console.log(`[medida] ${caso}:`, JSON.stringify(lista.map((e) => ({ desceu: e.desceu, depoisDe: e.depoisDe, linha: e.antes.itens[0].altura, trocados: trocados(e).length }))));
async function comProdutos({ lancados = false } = {}) {
  for (const nome of PRODUTOS) {
    if ((await sql('select 1 from produtos where nome = $1', [nome])).length === 0) await criarProduto(nome, 'Caixa');
    if (lancados) await tudo.gravar(rui, { produto: nome, quantidade: 3 });
  }
}
// A pessoa mira no produto, a tela se move, e o dedo cai onde ele estava. Devolve o que abriu.
async function tocarOndeEstava(page, alvo, moveu) {
  const { x, y, width, height } = await alvo.boundingBox();
  await moveu();
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  // Aberto em Lançar, o produto é um título com a unidade. Se o toque não abrir nada, não há troca.
  const aberto = page.getByRole('main').getByRole('heading', { level: 2, name: /, (Caixa|Kg|Molho)( \(.+\))?$/ });
  await aberto.waitFor({ timeout: 3000 }).catch(() => {});
  return (await aberto.count()) > 0 ? aberto.innerText() : null;
}
const semResponder = () => (servidor.antes = (req) => req.url.startsWith('/api/'));
const aberta = async (page) => {
  await page.goto(servidor.url + COLETA[1]);
  await expect(principal(page)).toContainText('Nada lançado neste dia.');
  await page.waitForLoadState('networkidle');
};

for (const [caso, preparar] of [
  ['aberto do zero, em modo avião', async (page, context) => {
    await context.setOffline(true);
    await page.goto(servidor.url + LANCAR[1]);
  }],
  ['aberto do zero, com sinal fraco: nada responde', async (page) => {
    semResponder();
    await page.goto(servidor.url + LANCAR[1]);
  }],
  ['pela Coleta, com a internet caindo sem ninguém avisar', async (page, context) => {
    await aberta(page);
    await context.setOffline(true);
    await irLancar(page).tap();
  }],
  ['pela Coleta, com sinal fraco: nada responde', async (page) => {
    await aberta(page);
    semResponder();
    await irLancar(page).tap();
  }],
  ['pela Coleta, já sabendo que está sem internet', async (page, context) => {
    await context.setOffline(true);
    await page.goto(servidor.url + COLETA[1]);
    await expect(faixa(page)).toBeVisible();
    await irLancar(page).tap();
  }],
]) {
  test(`Lançar ${caso}, em celular lento: a lista de produtos não sai do lugar debaixo do dedo`, async ({ browser }) => {
    test.setTimeout(90_000);
    await comProdutos();
    const { page, context } = await preparado(browser, rui);
    await vigiar(context);
    await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await preparar(page, context);
    await estaNaTela(page, 'funcionario', LANCAR);
    await expect(principal(page)).toContainText('Sem internet. Pode lançar', { timeout: 30_000 });
    await page.waitForTimeout(2500);
    const lista = await empurroes(page, LANCAR[1]);
    medida(caso, lista);
    expect(perigosos(lista).flatMap(trocados)).toEqual([]);
  });
}

test('toque em Lançar, com sinal fraco, na hora em que os avisos entram: abre o produto em que a pessoa mirou', async ({ browser }) => {
  test.setTimeout(90_000);
  await comProdutos();
  const { page } = await preparado(browser, rui);
  await aberta(page);
  semResponder();
  await irLancar(page).tap();
  await estaNaTela(page, 'funcionario', LANCAR);
  const mirado = 'Cenoura, Caixa';
  const abriu = await tocarOndeEstava(page, page.getByRole('button', { name: mirado }), () => expect(principal(page)).toContainText('Sem internet. Pode lançar', { timeout: 30_000 }));
  await page.screenshot({ path: test.info().outputPath('lancar.png') });
  expect([mirado, null]).toContain(abriu);
});

// Com a página rolada, o Chrome compensa o que entra em cima. No começo dela, e no Safari, não.
// Em 740 px de altura, nenhuma linha inteira cabe sem rolar.
for (const [sinal, altura] of [['sem internet', 740], ['com sinal fraco', 740], ['com sinal fraco', 915]]) {
  test(`toque em Coleta logo depois de lançar ${sinal}, com ${altura} px de altura, quando a faixa entra: abre a linha em que a pessoa mirou`, async ({ browser }) => {
    test.setTimeout(90_000);
    await comProdutos({ lancados: true });
    const { page, context } = await preparado(browser, rui);
    await vigiar(context);
    await page.setViewportSize({ width: 360, height: altura });
    if (sinal === 'sem internet') await context.setOffline(true);
    await preencher(page, '6');
    if (sinal === 'com sinal fraco') semResponder();
    await lancar(page).tap();
    await estaNaTela(page, 'funcionario', COLETA);
    await expect(principal(page)).toContainText('Aguardando envio (1)');
    // A última linha inteira à vista, sem rolar.
    const mirado = await page.evaluate(() => {
      const fim = document.querySelector('nav').parentElement.getBoundingClientRect().top;
      const visiveis = [...document.querySelectorAll('main li a')].filter((a) => a.getBoundingClientRect().bottom <= fim);
      return { rolou: scrollY, nome: visiveis.at(-1)?.innerText.split('\n')[0], quantas: visiveis.length };
    });
    console.log(`[medida] ${sinal}, ${altura} px, linhas à vista no começo:`, JSON.stringify(mirado));
    await page.screenshot({ path: test.info().outputPath('antes.png') });
    let abriu = mirado.nome;
    if (mirado.nome) abriu = await tocarOndeEstava(page, principal(page).getByRole('link', { name: mirado.nome }), () => expect(page.getByText('1 aguardando envio')).toBeVisible());
    else await expect(page.getByText('1 aguardando envio')).toBeVisible();
    medida(`Coleta depois de lançar ${sinal}, ${altura} px`, await empurroes(page, COLETA[1]));
    await page.screenshot({ path: test.info().outputPath('depois.png') });
    expect([mirado.nome, null]).toContain(abriu ?? null);
  });
}
