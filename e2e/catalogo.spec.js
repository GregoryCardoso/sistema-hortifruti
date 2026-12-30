// Fatia 1.3a, critérios 1, 2, 4, 5 e 30: o catálogo no celular do cliente, com banco e fotos de verdade, com e sem internet.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { TEXTOS, abrirServidor, conferirTamanhos, problemasDaMoldura, esperarApp, faixa, semIds } = require('./helpers');
const { SENHA, abrirContas, botaoSair, criarSenha, entrar, estaDentro, estaFora, abrirConta, sair, voltarParaFrente } = require('./contas');
const { desenhar, olhar } = require('./fotos');
const { item, estaNaTela, estaNoInicio, anotarQuadros } = require('./telas');

const CATALOGO = ['Catálogo', '/cliente/catalogo/'];
const DIA = 24 * 60 * 60 * 1000;

let contas;
let servidor;
let cookie;
const pessoas = {};
const sql = async (texto, valores) => (await contas.banco.pool.query(texto, valores)).rows;
test.beforeAll(async () => {
  contas = await abrirContas();
  servidor = await abrirServidor({ pool: contas.banco.pool });
  pessoas.admin = { ...contas.admin, caminho: await contas.novoLinkDoAdmin() };
  pessoas.funcionario = await contas.convidar('Ana', 'funcionario');
  pessoas.bento = await contas.convidar('Bento', 'cliente');
  // Do mesmo cliente do Bento, e de outro.
  pessoas.bia = await contas.convidar('Bia', 'cliente', pessoas.bento);
  pessoas.caio = await contas.convidar('Caio', 'cliente');
  for (const pessoa of Object.values(pessoas)) await contas.criarPelaApi(servidor.url, pessoa);
  const res = await fetch(`${servidor.url}/api/sessao`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: servidor.url }, body: JSON.stringify({ telefone: pessoas.admin.telefone, senha: SENHA }),
  });
  cookie = /sessao=[^;]+/.exec(res.headers.get('set-cookie'))[0];
});
test.afterEach(async ({ context }) => {
  // Fecha antes de religar: uma página aberta ainda consultaria durante o teste seguinte.
  await context.close();
  servidor.antes = null;
  if (desligado) await ligar();
});
test.afterAll(async () => {
  await servidor?.fechar();
  await contas?.banco.apagar();
});
let desligado = false;
const desligar = async () => {
  await servidor.desligar();
  desligado = true;
};
const ligar = async () => {
  await servidor.religar();
  desligado = false;
};

// O admin, em outro aparelho, direto pela API.
async function api(metodo, url, corpo) {
  const foto = Buffer.isBuffer(corpo);
  const res = await fetch(`${servidor.url}/api${url}`, {
    method: metodo, headers: { Origin: servidor.url, Cookie: cookie, 'Content-Type': foto ? 'image/jpeg' : 'application/json' }, body: foto ? corpo : corpo && JSON.stringify(corpo),
  });
  const { data, error } = await res.json();
  if (!res.ok) throw new Error(`${metodo} ${url}: ${error.code}`);
  return data;
}
// Nome que nenhum outro teste deste arquivo usa.
let ultimo = 0;
const novo = (nome) => `${nome} ${String((ultimo += 1)).padStart(3, '0')}`;
// `unidades`: [nome, { conteudo, geral, doBento, doCaio }]. A primeira é a principal, e o preço é em reais.
async function criarProduto(nome, { unidades = [['Kg']], ...dados } = {}) {
  const doBanco = Object.fromEntries((await sql('select nome, id from unidades')).map((u) => [u.nome, u.id]));
  const { produto } = await api('POST', '/produtos', {
    nome, disponivel: true, ...dados,
    unidades: unidades.map(([u, { conteudo } = {}], i) => ({ unidadeId: doBanco[u], principal: i === 0, ...(conteudo && { conteudo }) })),
  });
  for (const [u, { geral, doBento, doCaio } = {}] of unidades) {
    for (const [valor, dono] of [[geral, null], [doBento, pessoas.bento.clienteId], [doCaio, pessoas.caio.clienteId]]) {
      if (valor !== undefined) await precificar(produto.id, u, valor, dono);
    }
  }
  return produto;
}
// Um minuto atrás a cada vez mais perto de agora: o último gravado é o que vale.
let minutos = 100_000;
const precificar = (produtoId, unidade, valor, dono = null, em = new Date(Date.now() - (minutos -= 1) * 60_000)) =>
  sql(
    `insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por)
     select v.id, $3, $4, $5, (select id from perfis where papel = 'admin' limit 1) from produto_unidades v join unidades u on u.id = v.unidade_id
     where v.produto_id = $1 and u.nome = $2`,
    [produtoId, unidade, dono, valor, em]
  );

async function abrir(page, context, pessoa = pessoas.bento) {
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  await page.goto(servidor.url + CATALOGO[1]);
  await estaNaTela(page, 'cliente', CATALOGO);
}
// Fechar o app e abrir de novo, no mesmo aparelho.
async function reabrir(page, context) {
  await page.close();
  const outra = await context.newPage();
  await outra.goto(servidor.url + CATALOGO[1]);
  return outra;
}
const principal = (page) => page.getByRole('main');
const alerta = (page) => principal(page).getByRole('alert');
const tentarDeNovo = (page) => principal(page).getByRole('button', { name: 'Tentar de novo' });
const cartao = (page, nome) => principal(page).getByRole('listitem').filter({ has: page.getByRole('heading', { name: nome, level: 2, exact: true }) });
const nomes = (page) => principal(page).getByRole('heading', { level: 2 });
const busca = (page) => page.getByLabel('Buscar produto', { exact: true });
const categoria = (page) => page.getByLabel('Categoria', { exact: true });
const salvo = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('catalogo')));
const noAparelho = (page) => page.evaluate(() => JSON.stringify({ ...localStorage }));
const pedidosDoCatalogo = () => servidor.pedidos.filter((p) => p.url.startsWith('/api/catalogo')).length;
const diaEHora = (em) => {
  const parte = (opcoes) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', ...opcoes }).format(em);
  return `${parte({ day: '2-digit', month: '2-digit' })}, ${parte({ hour: '2-digit', minute: '2-digit' })}`;
};
const avisoDe = (em) => `Não foi possível atualizar. Este catálogo é de ${diaEHora(em)}. Preços podem ter mudado.`;
// Finge que o catálogo foi salvo em outro momento.
const envelhecer = (page, em) =>
  page.evaluate((quando) => localStorage.setItem('catalogo', JSON.stringify({ ...JSON.parse(localStorage.getItem('catalogo')), em: quando })), em);
// Espera o catálogo com este produto chegar ao aparelho.
const esperarSalvo = (page, nome) => expect.poll(async () => (await salvo(page))?.valor.map((p) => p.nome)).toContain(nome);
async function conferir(page, onde) {
  // A tela pode ainda estar se montando na primeira medida. O que continua errado reprova.
  await expect(async () => {
    await conferirTamanhos(page, { semRolar: false });
    expect(await problemasDaMoldura(page)).toEqual([]);
  }, onde).toPass({ timeout: 5000 });
}

test('1 e 2: cada cliente vê o próprio preço, o geral, "a confirmar", zero e em falta, que não tem − nem +', async ({ page, context, browser }) => {
  const nome = { varios: novo('Tomate italiano'), falta: novo('Rúcula'), futuro: novo('Couve'), fora: novo('Aposentado') };
  const { id } = await criarProduto(nome.varios, {
    categoria: 'Legumes',
    unidades: [['Kg', { geral: '5.50' }], ['Caixa', { conteudo: '20 kg', doBento: '70.00', doCaio: '1234.56' }], ['Bandeja', { geral: '0' }], ['Saco', { doCaio: '88.80' }]],
  });
  // O geral da caixa é mais novo que o do cliente, que mesmo assim vence.
  await precificar(id, 'Caixa', '75.00');
  await criarProduto(nome.falta, { disponivel: false, unidades: [['Molho', { geral: '3.00' }]] });
  const { id: futuro } = await criarProduto(nome.futuro, { unidades: [['Molho', { geral: '2.00' }]] });
  await precificar(futuro, 'Molho', '9.99', null, new Date(Date.now() + DIA));
  const { id: fora } = await criarProduto(nome.fora);
  await api('PATCH', `/produtos/${fora}`, { ativo: false });

  const celular = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  try {
    const doCaio = await celular.newPage();
    await Promise.all([abrir(page, context), abrir(doCaio, celular, pessoas.caio)]);
    for (const [p, caixa, saco] of [[page, 'R$ 70,00', 'Preço a confirmar'], [doCaio, 'R$ 1.234,56', 'R$ 88,80']]) {
      await expect(cartao(p, nome.varios)).toHaveText(`${nome.varios}Kg R$ 5,50Bandeja R$ 0,00Caixa (20 kg) ${caixa}Saco ${saco}`);
      await expect(cartao(p, nome.falta)).toHaveText(`${nome.falta}Em faltaMolho R$ 3,00`);
      await expect(cartao(p, nome.futuro)).toHaveText(`${nome.futuro}Molho R$ 2,00`);
      await expect(cartao(p, nome.fora)).toHaveCount(0);
      await expect(cartao(p, nome.varios).getByRole('button')).toHaveCount(8);
      await expect(cartao(p, nome.falta).getByRole('button')).toHaveCount(0);
      await expect(principal(p).getByRole('link')).toHaveText(['Não encontrei o produto']);
      await conferir(p, 'catálogo');
    }
  } finally {
    await celular.close();
  }
});

test('5: busca sem acento e categoria juntas, seleção em ordem, e o que foi escolhido continua ao voltar', async ({ page, context }) => {
  const marca = novo('Feira');
  const [folhas, arvores] = [`Folhas ${marca}`, `Árvores ${marca}`];
  const [alface, rucula, acai, solto] = [`Alface ${marca}`, `Rúcula ${marca}`, `Açaí ${marca}`, `Solto ${marca}`];
  await criarProduto(alface, { categoria: folhas });
  await criarProduto(rucula, { categoria: folhas });
  await criarProduto(acai, { categoria: arvores });
  await criarProduto(solto);
  await abrir(page, context);
  await expect(cartao(page, solto)).toBeVisible();
  const opcoes = await categoria(page).getByRole('option').allTextContents();
  expect(opcoes[0]).toBe('Todas');
  expect(opcoes.indexOf(arvores)).toBeGreaterThan(0);
  expect(opcoes.indexOf(arvores)).toBeLessThan(opcoes.indexOf(folhas));
  await expect(categoria(page)).toHaveValue('');

  await busca(page).fill(`  ACAI   ${marca.toUpperCase()} `);
  await expect(nomes(page)).toHaveText([acai]);
  await busca(page).fill(marca);
  await expect(nomes(page)).toHaveText([acai, alface, rucula, solto]);
  await categoria(page).selectOption(folhas);
  await expect(nomes(page)).toHaveText([alface, rucula]);
  await busca(page).fill('rucula');
  await expect(nomes(page)).toHaveText([rucula]);
  // Digitar no meio do texto não joga o cursor para o fim.
  await busca(page).fill('ruca');
  await busca(page).press('ArrowLeft');
  await busca(page).pressSequentially('ul');
  await expect(busca(page)).toHaveValue('rucula');
  await expect(nomes(page)).toHaveText([rucula]);

  await item(page, 'Notas').tap();
  await estaNaTela(page, 'cliente', ['Notas', '/cliente/notas/']);
  await item(page, 'Catálogo').tap();
  await expect(busca(page)).toHaveValue('rucula');
  await expect(categoria(page)).toHaveValue(folhas);
  await expect(nomes(page)).toHaveText([rucula]);

  // Existe, mas em outra categoria. O texto digitado aparece como foi escrito e nunca vira código.
  for (const texto of ['açaí', '<b>xuxu</b>']) {
    await busca(page).fill(`${texto} `);
    await expect(principal(page).getByText(`Nenhum produto encontrado para “${texto}”.`, { exact: true })).toBeVisible();
    await expect(nomes(page)).toHaveCount(0);
  }
  await conferir(page, 'busca vazia');
  await categoria(page).selectOption('Todas');
  await busca(page).fill('açaí');
  await expect(cartao(page, acai)).toBeVisible();
});

test('4: fecha o app e reabre sem internet: catálogo salvo com a data; "Tentar de novo" traz o preço novo', async ({ page, context }) => {
  const nome = novo('Pepino');
  const { id } = await criarProduto(nome, { categoria: 'Do Pepino', unidades: [['Caixa', { geral: '40.00' }]] });
  await abrir(page, context);
  await expect(cartao(page, nome)).toContainText('R$ 40,00');
  await esperarApp(page);
  await esperarSalvo(page, nome);
  const salvoEm = Date.now() - 3 * DIA;
  await envelhecer(page, salvoEm);
  await desligar();

  const app = await reabrir(page, context);
  await estaNaTela(app, 'cliente', CATALOGO);
  await expect(alerta(app)).toHaveText(avisoDe(salvoEm));
  await expect(cartao(app, nome)).toHaveText(`${nome}Caixa R$ 40,00`);
  await expect(faixa(app)).toContainText(TEXTOS.semInternet);
  await conferir(app, 'catálogo salvo');
  // A busca e a categoria funcionam com o que está salvo.
  await categoria(app).selectOption('Do Pepino');
  await busca(app).fill('PEPÍNO');
  await expect(nomes(app)).toHaveText([nome]);

  // Continua fora: o aviso fica, com a mesma data, e nada some.
  await tentarDeNovo(app).tap();
  await expect(tentarDeNovo(app)).toBeEnabled();
  await expect(alerta(app)).toHaveText(avisoDe(salvoEm));
  await expect(nomes(app)).toHaveText([nome]);
  expect((await salvo(app)).em).toBe(salvoEm);

  // O servidor volta, sem o navegador avisar, com preço novo.
  await precificar(id, 'Caixa', '45.90');
  await ligar();
  const antes = Date.now();
  await tentarDeNovo(app).tap();
  await expect(cartao(app, nome)).toHaveText(`${nome}Caixa R$ 45,90`);
  await expect(alerta(app)).toHaveCount(0);
  await expect(busca(app)).toHaveValue('PEPÍNO');
  expect((await salvo(app)).em).toBeGreaterThanOrEqual(antes);
  expect(JSON.stringify((await salvo(app)).valor)).toContain('4590');
});

test('4: a internet cai e volta com o app aberto: avisa e se atualiza sozinho', async ({ page, context }) => {
  const nome = novo('Quiabo');
  const { id } = await criarProduto(nome, { unidades: [['Kg', { geral: '8.00' }]] });
  await abrir(page, context);
  await expect(cartao(page, nome)).toContainText('R$ 8,00');
  await esperarApp(page);
  await esperarSalvo(page, nome);
  const { em } = await salvo(page);
  await context.setOffline(true);
  const app = await reabrir(page, context);
  await expect(alerta(app)).toHaveText(avisoDe(em));
  await expect(cartao(app, nome)).toContainText('R$ 8,00');
  await precificar(id, 'Kg', '7.00');
  await context.setOffline(false);
  await expect(cartao(app, nome)).toContainText('R$ 7,00');
  await expect(alerta(app)).toHaveCount(0);
});

test('4: salvo há mais de 30 dias ou estragado não aparece sem internet', async ({ page, context }) => {
  const nome = novo('Vencido');
  await criarProduto(nome);
  await abrir(page, context);
  await expect(cartao(page, nome)).toBeVisible();
  await esperarApp(page);
  await esperarSalvo(page, nome);
  const bom = await page.evaluate(() => localStorage.getItem('catalogo'));
  await context.setOffline(true);
  const { usuarioId, valor } = JSON.parse(bom);
  for (const [caso, texto, aparece] of [
    ['31 dias', JSON.stringify({ usuarioId, valor, em: Date.now() - 31 * DIA }), false],
    ['cortado', bom.slice(0, -9), false],
    ['outro formato', JSON.stringify({ usuarioId, valor: [{ id: 1 }], em: Date.now() }), false],
    // Prova de que o caso contrário abre.
    ['29 dias', JSON.stringify({ usuarioId, valor, em: Date.now() - 29 * DIA }), true],
  ]) {
    await page.evaluate((t) => localStorage.setItem('catalogo', t), texto);
    await page.reload();
    await estaNaTela(page, 'cliente', CATALOGO);
    await expect(alerta(page), caso).toHaveText(aparece ? /^Não foi possível atualizar\./ : TEXTOS.semInternet);
    await expect(cartao(page, nome), caso).toHaveCount(aparece ? 1 : 0);
  }
});

test('foto de verdade: aparece com internet; sem ela, a do navegador ou o desenho, nunca quebrada nem pelo service worker', async ({ page, context }) => {
  const [comFoto, semFoto, sumida] = [novo('Aafoto'), novo('Aasem'), novo('Aasumida')];
  await abrir(page, context);
  await esperarApp(page);
  const { id } = await criarProduto(comFoto);
  const { produto } = await api('PUT', `/produtos/${id}/foto`, await desenhar(page, { largura: 800, altura: 800 }));
  await criarProduto(semFoto);
  const outro = await criarProduto(sumida);
  await api('PUT', `/produtos/${outro.id}/foto`, await desenhar(page, { largura: 100, altura: 100 }));
  const [{ foto_path: caminho }] = await sql('select foto_path from produtos where id = $1', [outro.id]);
  fs.rmSync(path.join(servidor.pastaDeFotos, caminho));

  const respostas = [];
  context.on('response', (res) => new URL(res.url()).pathname.startsWith('/api/') && respostas.push([new URL(res.url()).pathname, res.fromServiceWorker()]));
  await page.reload();
  const abriu = (p) => cartao(p, comFoto).locator('img').evaluate((img) => img.complete && img.naturalWidth);
  const semQuebrada = (p) =>
    expect.poll(() => principal(p).locator('img').evaluateAll((imgs) => imgs.filter((img) => img.complete && img.naturalWidth === 0).length)).toBe(0);
  await cartao(page, comFoto).scrollIntoViewIfNeeded();
  await expect.poll(() => abriu(page)).toBe(800);
  expect(await olhar(page, produto.fotoUrl)).toEqual({ tamanho: [800, 800], cantos: ['vermelho', 'verde', 'azul', 'amarelo'] });
  for (const nome of [semFoto, sumida]) {
    await cartao(page, nome).scrollIntoViewIfNeeded();
    await expect(cartao(page, nome).locator('svg.lucide-carrot')).toBeVisible();
    await expect(cartao(page, nome).locator('img')).toHaveCount(0);
  }
  await esperarSalvo(page, comFoto);
  expect(respostas.map(([c]) => c)).toEqual(expect.arrayContaining(['/api/catalogo', produto.fotoUrl]));
  expect(respostas.filter(([, doServiceWorker]) => doServiceWorker)).toEqual([]);
  const guardados = await page.evaluate(async () =>
    (await Promise.all((await caches.keys()).map(async (n) => (await caches.open(n)).keys()))).flat().map((r) => new URL(r.url).pathname)
  );
  expect(guardados).toContain(CATALOGO[1]);
  expect(guardados.filter((c) => c.startsWith('/api'))).toEqual([]);

  await context.setOffline(true);
  const app = await reabrir(page, context);
  await cartao(app, comFoto).scrollIntoViewIfNeeded();
  await expect(cartao(app, comFoto).locator('img, svg.lucide-carrot')).toBeVisible();
  await semQuebrada(app);

  // Sem a cópia do navegador, só resta o desenho.
  const cdp = await context.newCDPSession(app);
  await cdp.send('Network.clearBrowserCache');
  const denovo = await reabrir(app, context);
  await cartao(denovo, comFoto).scrollIntoViewIfNeeded();
  await expect(cartao(denovo, comFoto).locator('svg.lucide-carrot')).toBeVisible();
  await expect(cartao(denovo, comFoto).locator('img')).toHaveCount(0);
  await conferir(denovo, 'sem foto');
});

test('5: estados: carregando, sem conexão, fora do ar e recuperação, com toque duplo em "Tentar de novo"', async ({ page, context }) => {
  const nome = novo('Vagem');
  await criarProduto(nome);
  // Segura cada consulta até `falhar`. Sem resposta, o próprio navegador repete em outra conexão: só vale a última.
  const presas = [];
  let falhar = null;
  servidor.antes = (req, res) => {
    if (req.url !== '/api/catalogo') return false;
    if (falhar) falhar(res);
    else presas.push([req, res]);
    return true;
  };
  await abrir(page, context);
  await expect(principal(page)).toHaveText('Carregando...');
  await conferir(page, 'carregando');
  await expect.poll(() => presas.length).toBe(1);

  for (const [como, texto] of [
    [(res) => res.destroy(), TEXTOS.semInternet],
    [(res) => res.writeHead(500, { 'Content-Type': 'application/json' }).end('{"success":false,"error":{"code":"ERRO_INTERNO","message":"x"}}'), TEXTOS.foraDoAr],
  ]) {
    falhar = como;
    como(presas.pop()[1]);
    await expect(alerta(page)).toHaveText(texto);
    await expect(principal(page)).toHaveText(`${texto}Tentar de novo`);
    expect(await salvo(page)).toBeNull();
    await conferir(page, texto);
    falhar = null;
    // Dois toques no mesmo instante, antes de a tela mudar.
    await tentarDeNovo(page).evaluate((b) => [b.click(), b.click()]);
    await expect.poll(() => presas.filter(([req]) => !req.destroyed).length).toBe(1);
    await page.waitForTimeout(200);
    expect(presas.filter(([req, res]) => !req.destroyed && !res.destroyed)).toHaveLength(1);
    presas.splice(0, presas.length - 1);
  }
  servidor.antes = null;
  servidor.responder(...presas.pop());
  await expect(cartao(page, nome)).toBeVisible();

  // Com o salvo na tela, o erro do servidor avisa em cima, e nada some.
  const { em } = await salvo(page);
  servidor.antes = (req, res) => req.url === '/api/catalogo' && Boolean(res.writeHead(503).end());
  await page.reload();
  await expect(alerta(page)).toHaveText(avisoDe(em));
  await expect(cartao(page, nome)).toBeVisible();
});

test('servidor mudo: o salvo aparece enquanto espera, e a resposta atrasada atualiza', async ({ page, context }) => {
  const nome = novo('Lento');
  const { id } = await criarProduto(nome, { unidades: [['Kg', { geral: '1.00' }]] });
  await abrir(page, context);
  await expect(cartao(page, nome)).toContainText('R$ 1,00');
  await esperarSalvo(page, nome);
  await precificar(id, 'Kg', '2.00');
  const presas = [];
  servidor.antes = (req, res) => req.url === '/api/catalogo' && presas.push([req, res]) > 0;
  await page.reload();
  await expect(cartao(page, nome)).toContainText('R$ 1,00');
  await expect.poll(() => presas.length).toBe(1);
  servidor.antes = null;
  servidor.responder(...presas[0]);
  await expect(cartao(page, nome)).toContainText('R$ 2,00');
});

test('4: "Sair" apaga o catálogo, com e sem internet; quando a sessão acaba sozinha, ele espera a mesma pessoa', async ({ page, context }) => {
  const nome = novo('Jiló');
  await criarProduto(nome, { unidades: [['Kg', { doBento: '71.17' }]] });
  await abrir(page, context);
  await expect(cartao(page, nome)).toContainText('R$ 71,17');
  await esperarSalvo(page, nome);

  // A sessão é encerrada no servidor.
  await sql('update sessoes set revogada_em = now() where perfil_id = (select id from perfis where telefone = $1)', [pessoas.bento.telefone]);
  await voltarParaFrente(page);
  await estaFora(page);
  expect(await salvo(page)).not.toBeNull();
  // A mesma pessoa volta, e o catálogo não responde: aparece o salvo.
  servidor.antes = (req, res) => req.url === '/api/catalogo' && Boolean(res.destroy());
  await entrar(page, pessoas.bento.telefone);
  await estaDentro(page, pessoas.bento);
  await item(page, 'Catálogo').tap();
  await expect(alerta(page)).toHaveText(/^Não foi possível atualizar\. Este catálogo é de /);
  await expect(cartao(page, nome)).toContainText('R$ 71,17');

  await context.setOffline(true);
  await abrirConta(page, pessoas.bento);
  await botaoSair(page).tap();
  await expect(alerta(page)).toHaveText('Não foi possível sair. Confira sua internet e tente de novo.');
  expect(await salvo(page)).toBeNull();
  await context.setOffline(false);
  servidor.antes = null;

  await item(page, 'Catálogo').tap();
  await estaNaTela(page, 'cliente', CATALOGO);
  await page.reload();
  await esperarSalvo(page, nome);
  await sair(page, pessoas.bento);
  expect(await noAparelho(page)).toBe('{}');
});

// Preços que só o Bento vê. Aparecer para outra pessoa, na tela ou no aparelho, reprova.
for (const [caso, quem] of [['de outro cliente', 'caio'], ['do mesmo cliente', 'bia'], ['da equipe', 'funcionario']]) {
  test(`4: outra pessoa no mesmo aparelho, ${caso}, não vê o catálogo anterior, nem sem internet`, async ({ page, context }) => {
    const nome = novo('Exclusivo');
    await criarProduto(nome, { unidades: [['Kg', { doBento: '61.93' }]] });
    const vistos = await anotarQuadros(context);
    await abrir(page, context);
    await esperarApp(page);
    await expect(cartao(page, nome)).toContainText('R$ 61,93');
    await esperarSalvo(page, nome);
    // Prova de que os quadros são anotados.
    await expect.poll(() => vistos.join('\n').replaceAll('\u00a0', ' ')).toContain('R$ 61,93');
    const outraAba = await context.newPage();
    await outraAba.goto(servidor.url + CATALOGO[1]);
    await expect(cartao(outraAba, nome)).toBeVisible();

    // O link de outra pessoa é aberto sem ninguém ter tocado em "Sair", com o catálogo sem responder.
    servidor.antes = (req, res) => req.url === '/api/catalogo' && Boolean(res.destroy());
    const outra = pessoas[quem];
    const caminho = await contas.novoLink(outra);
    await page.goto(servidor.url + caminho);
    await page.getByLabel('Nova senha').fill(SENHA);
    vistos.length = 0;
    await page.getByRole('button', { name: 'Salvar e entrar' }).tap();
    for (const aba of [page, outraAba]) {
      await estaDentro(aba, outra);
      await aba.goto(servidor.url + CATALOGO[1]);
      if (quem === 'funcionario') await estaNoInicio(aba, 'funcionario');
      else await expect(alerta(aba)).toHaveText(TEXTOS.semInternet);
      await expect(cartao(aba, nome)).toHaveCount(0);
      expect(await salvo(aba)).toBeNull();
    }
    await outraAba.close();
    await context.setOffline(true);
    const app = await reabrir(page, context);
    if (quem === 'funcionario') await estaNoInicio(app, 'funcionario');
    else await expect(alerta(app)).toHaveText(TEXTOS.semInternet);
    expect(semIds(await noAparelho(app))).not.toMatch(/6193|Exclusivo|Bento/);
    expect(vistos.join('\n')).not.toMatch(/61,93|Exclusivo/);
    await context.setOffline(false);
    servidor.antes = null;

    if (quem !== 'funcionario') {
      // Com resposta, cada uma vê o próprio preço: a do mesmo cliente, igual; a do outro, a confirmar.
      await app.reload();
      await expect(cartao(app, nome)).toHaveText(`${nome}Kg ${quem === 'bia' ? 'R$ 61,93' : 'Preço a confirmar'}`);
      await esperarSalvo(app, nome);
      expect((await salvo(app)).usuarioId).toBe((await sql('select id from perfis where telefone = $1', [outra.telefone]))[0].id);
      if (quem === 'caio') expect(semIds(await noAparelho(app))).not.toContain('6193');
    }
  });
}

test('3: funcionário e admin pelo endereço vão para o próprio início, sem pedir o catálogo', async ({ page, context }) => {
  for (const papel of ['funcionario', 'admin']) {
    const antes = pedidosDoCatalogo();
    await contas.entrarPelaApi(context, servidor.url, pessoas[papel]);
    await page.goto(servidor.url + CATALOGO[1]);
    await estaNoInicio(page, papel);
    expect(pedidosDoCatalogo()).toBe(antes);
    expect(await salvo(page)).toBeNull();
    expect((await page.request.get(`${servidor.url}/api/catalogo`)).status()).toBe(403);
  }
});

test('3: cliente desativado com o catálogo aberto: ao tentar atualizar, sai do app', async ({ page, context }) => {
  const dora = await contas.convidar('Dora', 'cliente');
  await contas.criarPelaApi(servidor.url, dora);
  const nome = novo('Nabo');
  await criarProduto(nome);
  await abrir(page, context, dora);
  await expect(cartao(page, nome)).toBeVisible();
  await contas.ligarCliente(dora, false);
  await item(page, 'Notas').tap();
  await estaNaTela(page, 'cliente', ['Notas', '/cliente/notas/']);
  await item(page, 'Catálogo').tap();
  await estaFora(page);
  await expect(cartao(page, nome)).toHaveCount(0);
});

test('armazenamento cheio: o catálogo funciona, só não fica salvo', async ({ page, context }) => {
  const erros = [];
  page.on('pageerror', (err) => erros.push(err.message));
  await context.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function setItem(chave, valor) {
      if (chave === 'catalogo') throw new DOMException('cheio', 'QuotaExceededError');
      original.call(this, chave, valor);
    };
  });
  const nome = novo('Cheio');
  await criarProduto(nome);
  await abrir(page, context);
  await expect(cartao(page, nome)).toBeVisible();
  await busca(page).fill(nome);
  await expect(nomes(page)).toHaveText([nome]);
  expect(await salvo(page)).toBeNull();
  expect(erros).toEqual([]);
});

test('30: letra a 200% com nomes longos: nada cortado, coberto ou para o lado, também no aviso e na busca vazia', async ({ page, context }) => {
  const [unidadeLonga] = await sql("insert into unidades (nome) values ('Caixote de madeira reforçado') returning nome");
  const palavra = 'Superextraordinariamentecompridoooooooooo'.slice(0, 40);
  const nome = `${novo('Abobrinha')} ${'italianíssima '.repeat(5)}`.trim().slice(0, 80).trim();
  const colado = `${palavra}${String((ultimo += 1)).padStart(3, '0')}${palavra}`.slice(0, 80);
  const caro = { geral: '9999999999.99' };
  await criarProduto(nome, {
    categoria: palavra, disponivel: false,
    unidades: [['Kg', caro], [unidadeLonga.nome, { conteudo: '30 bandejas de 500 g cada uma!', ...caro }], ['Caixa', { conteudo: 'x'.repeat(30) }]],
  });
  await criarProduto(colado, { categoria: palavra, unidades: [['Dúzia', caro]] });
  await abrir(page, context);
  await expect(cartao(page, nome)).toContainText('R$ 9.999.999.999,99');
  const ampliar = (quanto) => page.evaluate((q) => (document.documentElement.style.fontSize = q), quanto);
  // Nenhum texto do cartão sai dele, e unidade e preço não ficam um por cima do outro.
  const foraDoCartao = () =>
    principal(page).getByRole('listitem').evaluateAll((lis) =>
      lis.flatMap((li) => {
        const caixa = li.getBoundingClientRect();
        const linhas = [...li.querySelectorAll('h2, p > span, p')].flatMap((el) => {
          const faixaDoTexto = document.createRange();
          faixaDoTexto.selectNodeContents(el);
          return [...faixaDoTexto.getClientRects()].filter((r) => r.left < caixa.left - 1 || r.right > caixa.right + 1).map(() => `sai do cartão: ${el.textContent}`);
        });
        const porCima = [...li.querySelectorAll('p')].filter((p) => p.children.length === 2).filter((p) => {
          const [a, b] = [...p.children].map((s) => s.getBoundingClientRect());
          return a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1;
        });
        return [...linhas, ...porCima.map((p) => `um por cima do outro: ${p.textContent}`)];
      })
    );
  const tudoCabe = (onde) =>
    expect(async () => {
      expect(await problemasDaMoldura(page)).toEqual([]);
      expect(await foraDoCartao()).toEqual([]);
    }, onde).toPass({ timeout: 5000 });

  await conferir(page, '100%');
  for (const letra of ['100%', '200%']) {
    await ampliar(letra);
    await tudoCabe(letra);
  }
  await categoria(page).selectOption(palavra);
  await expect(nomes(page)).toHaveCount(2);
  await tudoCabe('categoria longa');
  await busca(page).fill('naoexiste'.repeat(12));
  await expect(nomes(page)).toHaveCount(0);
  await tudoCabe('busca vazia');
  await busca(page).fill('');
  await esperarSalvo(page, colado);
  await esperarApp(page);
  await desligar();
  await page.reload();
  await expect(alerta(page)).toHaveText(/^Não foi possível atualizar\. Este catálogo é de /);
  await ampliar('200%');
  await tudoCabe('aviso');
});

test('entrar pelo link pela primeira vez, abrir o catálogo pelo menu e recarregar: sem erro e com uma consulta por abertura', async ({ page }) => {
  const nome = novo('Primeira vez');
  await criarProduto(nome);
  const eva = await contas.convidar('Eva', 'cliente');
  const erros = [];
  page.on('pageerror', (err) => erros.push(err.message));
  await criarSenha(page, servidor.url, eva.caminho);
  await estaDentro(page, eva);
  const antes = pedidosDoCatalogo();
  await item(page, 'Catálogo').tap();
  await expect(cartao(page, nome)).toBeVisible();
  expect(pedidosDoCatalogo()).toBe(antes + 1);
  await page.reload();
  await expect(cartao(page, nome)).toBeVisible();
  await expect.poll(pedidosDoCatalogo).toBe(antes + 2);
  expect(erros).toEqual([]);
});
