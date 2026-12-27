// Fatia 0.3 no navegador: os três papéis de ponta a ponta, todos os estados das telas, toque duplo, sem internet e o caminho do token.
const { test, expect } = require('@playwright/test');
const { TEXTOS, abrirServidor, conferirTamanhos, esperarApp, situacao, faixa, quemEntrou, botaoTentar } = require('./helpers');
const {
  SENHA, abrirContas, telefoneNaTela, campoSenha, botaoEntrar, botaoSalvar, botaoSair, estaDentro, estaFora, abrirConta, sair,
  voltarParaFrente, criarSenha, entrar,
} = require('./contas');

const INVALIDO = 'Este link não vale mais. Peça um novo para quem enviou.';
const USADO = 'Este link já foi usado. Entre com seu telefone e senha.';
const alerta = (page) => page.getByRole('main').getByRole('alert');
const telefoneDigitado = (page) => page.getByLabel('Telefone com DDD');

let contas;
let servidor;
test.beforeAll(async () => {
  contas = await abrirContas();
});
test.afterAll(() => contas.banco.apagar());
test.beforeEach(async () => {
  servidor = await abrirServidor({ pool: contas.banco.pool });
});
test.afterEach(async ({ context }) => {
  await context.close();
  await servidor.fechar();
});
const pedidosDe = (metodo, url) => servidor.pedidos.filter((p) => p.metodo === metodo && p.url === url);

for (const papel of ['admin', 'funcionario', 'cliente']) {
  test(`${papel}: abre o link, cria a senha, sai e entra com telefone e senha`, async ({ page }) => {
    const pessoa = papel === 'admin'
      ? { ...contas.admin, caminho: await contas.novoLinkDoAdmin() }
      : await contas.convidar(`Pessoa ${papel}`, papel);
    await page.goto(servidor.url + pessoa.caminho);
    await expect(page.getByRole('heading', { name: `Olá, ${pessoa.nome}` })).toBeVisible();
    await expect(page.getByText('Crie uma senha para entrar no sistema.')).toBeVisible();
    const telefone = page.getByLabel('Seu telefone para entrar:');
    await expect(telefone).toHaveValue(telefoneNaTela(pessoa.telefone));
    await expect(telefone).toHaveAttribute('autocomplete', 'username');
    await expect(telefone).toHaveJSProperty('readOnly', true);
    await expect(campoSenha(page)).toHaveAttribute('autocomplete', 'new-password');
    await expect(campoSenha(page)).toHaveAccessibleDescription('Pelo menos 8 caracteres.');
    await conferirTamanhos(page);

    await campoSenha(page).fill(SENHA);
    await botaoSalvar(page).tap();
    await estaDentro(page, pessoa);
    await conferirTamanhos(page);

    await abrirConta(page, pessoa);
    await conferirTamanhos(page);
    await botaoSair(page).tap();
    await estaFora(page);
    // Do jeito que a pessoa vê o próprio telefone.
    await entrar(page, telefoneNaTela(pessoa.telefone));
    await estaDentro(page, pessoa);
    await page.reload();
    await estaDentro(page, pessoa);
    // Quem já está dentro não vê a tela de entrar.
    await page.goto(`${servidor.url}/entrar/`);
    await estaDentro(page, pessoa);
    await abrirConta(page, pessoa);
  });
}

test('/entrar: campos vazios, telefone sem DDD e senha errada, sem perder o que foi digitado', async ({ page }) => {
  await page.goto(`${servidor.url}/entrar/`);
  await expect(telefoneDigitado(page)).toHaveAttribute('type', 'tel');
  await expect(telefoneDigitado(page)).toHaveAttribute('autocomplete', 'username');
  await expect(campoSenha(page)).toHaveAttribute('autocomplete', 'current-password');
  await expect(page.getByText('Esqueceu a senha? Peça um novo link para quem cuida dos seus pedidos.')).toBeVisible();

  await botaoEntrar(page).tap();
  await expect(page.getByText('Preencha este campo.')).toHaveCount(2);
  await expect(telefoneDigitado(page)).toHaveAccessibleDescription('Preencha este campo.');
  await expect(campoSenha(page)).toHaveAccessibleDescription('Preencha este campo.');
  await conferirTamanhos(page);
  expect(pedidosDe('POST', '/api/sessao')).toHaveLength(0);

  await entrar(page, '90000-0001', 'errada');
  await expect(telefoneDigitado(page)).toHaveAccessibleDescription('Digite o telefone com DDD.');
  await telefoneDigitado(page).fill('(10) 98888-7777');
  await campoSenha(page).press('Enter');
  await expect(alerta(page)).toHaveText('Telefone ou senha errados.');
  await conferirTamanhos(page);
  // O erro geral fica acima do botão.
  expect((await alerta(page).boundingBox()).y).toBeLessThan((await botaoEntrar(page).boundingBox()).y);
  await expect(telefoneDigitado(page)).toHaveValue('(10) 98888-7777');
  await expect(campoSenha(page)).toHaveValue('errada');

  await page.getByRole('button', { name: 'Mostrar senha' }).tap();
  await expect(campoSenha(page)).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Esconder senha' }).tap();
  await expect(campoSenha(page)).toHaveAttribute('type', 'password');
});

test('/entrar: limite de tentativas, sistema ocupado, fora do ar e sem internet', async ({ page, context }) => {
  await page.goto(`${servidor.url}/entrar/`);
  const digitado = ['(10) 97777-6666', 'minha senha'];
  const conferirDigitado = async () =>
    expect([await telefoneDigitado(page).inputValue(), await campoSenha(page).inputValue()]).toEqual(digitado);
  // Dez falhas de verdade contra a API, com a mesma origem e o mesmo IP da tela.
  await page.evaluate(async () => {
    for (let i = 0; i < 10; i += 1) {
      await fetch('/api/sessao', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telefone: '10977776666', senha: 'x' }),
      });
    }
  });
  await entrar(page, ...digitado);
  await expect(alerta(page)).toHaveText('Muitas tentativas. Espere 15 minutos e tente de novo.');
  await conferirDigitado();
  await conferirTamanhos(page);

  for (const [status, json, texto] of [
    [503, { success: false, error: { code: 'SISTEMA_OCUPADO', message: 'O sistema está ocupado. Tente de novo em instantes.' } }, 'O sistema está ocupado. Tente de novo em instantes.'],
    [500, { success: false, error: { code: 'ERRO_INTERNO', message: 'Algo deu errado. Tente de novo.' } }, 'Algo deu errado. Tente de novo.'],
  ]) {
    await page.route('**/api/sessao', (route) => (route.request().method() === 'POST' ? route.fulfill({ status, json }) : route.continue()));
    await botaoEntrar(page).tap();
    await expect(alerta(page)).toHaveText(texto);
    await conferirDigitado();
    await page.unroute('**/api/sessao');
  }
  await context.setOffline(true);
  await botaoEntrar(page).tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await conferirDigitado();
  await expect(botaoEntrar(page)).not.toHaveAttribute('aria-busy', 'true');
});

test('/convite: senha recusada fica no campo e a troca de senha explica que a antiga deixa de valer', async ({ page }) => {
  const pessoa = await contas.convidar('Bia', 'funcionario');
  await page.goto(servidor.url + pessoa.caminho);
  for (const [senha, texto] of [
    ['', 'Preencha este campo.'],
    ['1234567', 'Use pelo menos 8 caracteres.'],
    ['12345678', 'Esta senha é fácil de adivinhar. Escolha outra.'],
    [pessoa.telefone, 'Esta senha é fácil de adivinhar. Escolha outra.'],
    ['ab'.repeat(64) + 'c', 'Use no máximo 128 caracteres.'],
  ]) {
    await campoSenha(page).fill(senha);
    await botaoSalvar(page).tap();
    await expect(campoSenha(page)).toHaveAccessibleDescription(`${texto} Pelo menos 8 caracteres.`);
    await expect(campoSenha(page)).toHaveValue(senha);
  }
  await conferirTamanhos(page);
  await campoSenha(page).fill(SENHA);
  await botaoSalvar(page).tap();
  await estaDentro(page, pessoa);

  await criarSenha(page, servidor.url, await contas.novoLink(pessoa), 'outra senha boa');
  await estaDentro(page, pessoa);
  await page.goto(servidor.url + (await contas.novoLink(pessoa)));
  await expect(page.getByRole('heading', { name: 'Olá, Bia' })).toBeVisible();
  await expect(page.getByText('Crie uma nova senha. A antiga deixa de valer.')).toBeVisible();
  await conferirTamanhos(page);
});

test('/entrar e /convite: letra a 200% não corta nem rola de lado, com a senha escondida ou à mostra', async ({ page }) => {
  const pessoa = await contas.convidar('Lia', 'funcionario');
  for (const caminho of ['/entrar/', pessoa.caminho]) {
    await page.goto(servidor.url + caminho);
    await expect(campoSenha(page)).toBeVisible();
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await conferirTamanhos(page, { semRolar: false });
    await page.getByRole('button', { name: 'Mostrar senha' }).tap();
    await expect(page.getByRole('button', { name: 'Esconder senha' })).toBeVisible();
    await conferirTamanhos(page, { semRolar: false });
  }
});

test('/convite: abrindo, usado, inválido, sem token e outro link na mesma aba', async ({ page }) => {
  const pessoa = await contas.convidar('Caio', 'funcionario');
  await criarSenha(page, servidor.url, pessoa.caminho);
  await estaDentro(page, pessoa);
  await sair(page, pessoa);

  for (const [caminho, texto] of [[pessoa.caminho, USADO], ['/convite/#inventado', INVALIDO], ['/convite/', INVALIDO]]) {
    await page.goto(servidor.url + caminho);
    await expect(situacao(page)).toHaveText(texto);
    await conferirTamanhos(page);
    await page.getByRole('link', { name: 'Ir para Entrar' }).tap();
    await estaFora(page);
  }

  let soltar;
  const espera = new Promise((resolve) => (soltar = resolve));
  await page.route('**/api/convites/abrir', async (route) => {
    await espera;
    await route.continue();
  });
  const [um, dois] = [await contas.convidar('Davi', 'cliente'), await contas.convidar('Eva', 'cliente')];
  await page.goto(servidor.url + um.caminho);
  await expect(situacao(page)).toHaveText('Abrindo o link...');
  await conferirTamanhosSemBotao(page);
  soltar();
  await expect(page.getByRole('heading', { name: 'Olá, Davi' })).toBeVisible();
  await campoSenha(page).fill('digitada para o Davi');
  await page.goto(servidor.url + dois.caminho);
  await expect(page.getByRole('heading', { name: 'Olá, Eva' })).toBeVisible();
  await expect(campoSenha(page)).toHaveValue('');
});
async function conferirTamanhosSemBotao(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
}

test('/convite: sem internet e fora do ar avisam e "Tentar de novo" recupera; ao salvar sem internet, nada se perde', async ({ page, context }) => {
  const pessoa = await contas.convidar('Fábio', 'cliente');
  // O navegador repete sozinho um envio cortado: a falha vale até o teste trocar.
  let falhar = (res) => res.destroy();
  servidor.antes = (req, res) => {
    if (req.url !== '/api/convites/abrir' || !falhar) return false;
    falhar(res);
    return true;
  };
  await page.goto(servidor.url + pessoa.caminho);
  await expect(situacao(page)).toHaveText(TEXTOS.semInternet);
  await conferirTamanhos(page);
  falhar = (res) => res.writeHead(502).end('<h1>x</h1>');
  await botaoTentar(page).tap();
  await expect(situacao(page)).toHaveText('O sistema respondeu de um jeito inesperado. Tente de novo.');
  falhar = null;
  await botaoTentar(page).tap();
  await campoSenha(page).fill(SENHA);

  await context.setOffline(true);
  await botaoSalvar(page).tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(campoSenha(page)).toHaveValue(SENHA);
  await context.setOffline(false);
  // O link continua no endereço: recarregar funciona.
  await page.reload();
  await campoSenha(page).fill(SENHA);
  await botaoSalvar(page).tap();
  await estaDentro(page, pessoa);
});

test('resposta perdida ao criar a senha: a nova tentativa manda entrar, e a senha criada vale', async ({ page }) => {
  const pessoa = await contas.convidar('Gil', 'cliente');
  // O servidor grava, mas a resposta não chega.
  let perder = true;
  servidor.antes = (req, res) => {
    if (perder && req.url === '/api/convites/usar') res.end = () => res.destroy();
    return false;
  };
  await criarSenha(page, servidor.url, pessoa.caminho);
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  perder = false;
  await botaoSalvar(page).tap();
  await expect(situacao(page)).toHaveText(USADO);
  await page.getByRole('link', { name: 'Ir para Entrar' }).tap();
  await page.waitForURL('**/entrar/');
  await entrar(page, pessoa.telefone);
  await estaDentro(page, pessoa);
});

test('dois celulares usam o mesmo link ao mesmo tempo: um entra e o outro é avisado', async ({ page, browser }) => {
  const pessoa = await contas.convidar('Hugo', 'cliente');
  const outroCelular = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  try {
    const paginas = [page, await outroCelular.newPage()];
    for (const p of paginas) {
      await p.goto(servidor.url + pessoa.caminho);
      await campoSenha(p).fill(SENHA);
    }
    await Promise.all(paginas.map((p) => botaoSalvar(p).tap()));
    const avisado = (p) => p.getByText(USADO);
    await Promise.all(paginas.map((p) => expect(avisado(p).or(p.getByRole('heading', { name: 'Início' }))).toBeVisible()));
    const avisados = await Promise.all(paginas.map((p) => avisado(p).count()));
    expect([...avisados].sort()).toEqual([0, 1]);
    const dentro = paginas[avisados.indexOf(0)];
    await estaDentro(dentro, pessoa);
    await abrirConta(dentro, pessoa);
    const { rows } = await contas.banco.pool.query(
      `select count(*)::int as perfis, (select count(*)::int from sessoes s where s.perfil_id = min(p.id::text)::uuid) as sessoes
       from perfis p where telefone = $1`, [pessoa.telefone]);
    expect(rows).toEqual([{ perfis: 1, sessoes: 1 }]);
  } finally {
    await outroCelular.close();
  }
});

test('toque duplo e Enter repetido enviam uma vez só: criar senha, sair e entrar', async ({ page }) => {
  const pessoa = await contas.convidar('Iara', 'funcionario');
  // Segura a resposta para dar tempo de repetir.
  await page.route('**/api/**', async (route) => {
    if (route.request().method() !== 'GET') await new Promise((resolve) => setTimeout(resolve, 400));
    await route.continue();
  });
  const repetir = async (botao) => {
    const { x, y, width, height } = await botao.boundingBox();
    const tocar = () => page.touchscreen.tap(x + width / 2, y + height / 2);
    await botao.evaluate((b) => {
      b.click();
      b.click();
    });
    await expect(botao).toHaveAttribute('aria-busy', 'true');
    await tocar();
    // Com o cursor no campo ou no botão, conforme a tela.
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
  };
  await page.goto(servidor.url + pessoa.caminho);
  await campoSenha(page).fill(SENHA);
  await repetir(botaoSalvar(page));
  await estaDentro(page, pessoa);
  await abrirConta(page, pessoa);
  await repetir(botaoSair(page));
  await estaFora(page);
  await telefoneDigitado(page).fill(pessoa.telefone);
  await campoSenha(page).fill(SENHA);
  await repetir(botaoEntrar(page));
  await estaDentro(page, pessoa);
  expect([pedidosDe('POST', '/api/convites/usar'), pedidosDe('DELETE', '/api/sessao'), pedidosDe('POST', '/api/sessao')].map((l) => l.length)).toEqual([1, 1, 1]);
});

test('sair sem internet avisa e mantém dentro; reabrir sem internet abre o menu e, com a internet de volta, dá para sair', async ({ page, context }) => {
  const pessoa = await contas.convidar('Júlia', 'cliente');
  await criarSenha(page, servidor.url, pessoa.caminho);
  await estaDentro(page, pessoa);
  await esperarApp(page);
  await context.setOffline(true);
  await abrirConta(page, pessoa);
  await botaoSair(page).tap();
  await expect(alerta(page)).toHaveText('Não foi possível sair. Confira sua internet e tente de novo.');
  await expect(page.getByRole('main')).toContainText(pessoa.nome);
  expect((await quemEntrou(page)).usuario.nome).toBe(pessoa.nome);
  await conferirTamanhos(page);

  await page.close();
  const outra = await context.newPage();
  await outra.goto(servidor.url);
  await estaDentro(outra, pessoa);
  await expect(faixa(outra)).toContainText(TEXTOS.semInternet);
  await conferirTamanhos(outra);
  // Reconectado, o app consulta sozinho.
  await context.setOffline(false);
  await expect(faixa(outra)).toHaveCount(0);
  await sair(outra, pessoa);
  expect(await quemEntrou(outra)).toBeNull();
});

test('sem internet, "Ir para Entrar" abre a tela de entrar guardada no aparelho', async ({ page, context }) => {
  await page.goto(`${servidor.url}/convite/`);
  await esperarApp(page);
  // Aberta de novo, já pelo service worker, e com as buscas adiantadas do Next recusadas pela falta de internet.
  await context.setOffline(true);
  await page.goto(`${servidor.url}/convite/`);
  await expect(situacao(page)).toHaveText(INVALIDO);
  await page.getByRole('link', { name: 'Ir para Entrar' }).tap();
  await estaFora(page);
});

test('pessoa desativada e novo link tiram da tela quem estava dentro, ao voltar para o app', async ({ page, browser }) => {
  const [ana, leo] = [await contas.convidar('Kátia', 'funcionario'), await contas.convidar('Léo', 'cliente')];
  const outro = await browser.newContext({ viewport: { width: 360, height: 740 } });
  try {
    const segunda = await outro.newPage();
    await criarSenha(page, servidor.url, ana.caminho);
    await segunda.goto(servidor.url + leo.caminho);
    await campoSenha(segunda).fill(SENHA);
    await botaoSalvar(segunda).click();
    await estaDentro(page, ana);
    await estaDentro(segunda, leo);

    await contas.desativar(ana);
    await contas.novoLink(leo);
    await voltarParaFrente(page);
    await voltarParaFrente(segunda);
    await estaFora(page);
    await estaFora(segunda);
    await entrar(page, ana.telefone);
    await expect(alerta(page)).toHaveText('Telefone ou senha errados.');
  } finally {
    await outro.close();
  }
});

test('o token não sai do aparelho por endereço, Referer, histórico nem cache, com o service worker ativo', async ({ page }) => {
  const pessoa = await contas.convidar('Mara', 'cliente');
  const token = pessoa.caminho.split('#')[1];
  // Deixa o service worker no comando antes de abrir o link.
  await page.goto(servidor.url);
  await esperarApp(page);
  await page.reload();
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

  const daPagina = [];
  page.on('request', (req) => daPagina.push(req.url().split('#')[0], JSON.stringify(req.headers())));
  const console_ = [];
  page.on('console', (msg) => console_.push(msg.text()));
  await criarSenha(page, servidor.url, pessoa.caminho);
  await estaDentro(page, pessoa);
  await abrirConta(page, pessoa);

  expect(pedidosDe('POST', '/api/convites/abrir').length).toBeGreaterThan(0);
  expect(JSON.stringify(servidor.pedidos)).not.toContain(token);
  expect(JSON.stringify([daPagina, console_])).not.toContain(token);
  expect(page.url()).not.toContain(token);
  const guardado = await page.evaluate(async () => {
    const nomes = await window.caches.keys();
    const { 'quem-entrou': quem, ...outros } = { ...localStorage };
    const partes = [JSON.stringify(outros), JSON.stringify(await indexedDB.databases()), JSON.stringify({ ...sessionStorage }), JSON.stringify(history.state), document.cookie];
    let respostas = 0;
    for (const nome of nomes) {
      const cache = await window.caches.open(nome);
      for (const req of await cache.keys()) {
        respostas += 1;
        partes.push(req.url, req.referrer, await (await cache.match(req)).text());
      }
    }
    return { respostas, quem: JSON.parse(quem), texto: partes.join('\n') };
  });
  expect(guardado.respostas).toBeGreaterThan(10);
  const { rows: [{ id }] } = await contas.banco.pool.query('select id from perfis where telefone = $1', [pessoa.telefone]);
  const sessao = (await page.context().cookies()).find((c) => c.name === 'sessao').value;
  for (const segredo of [token, SENHA, sessao, pessoa.nome, pessoa.telefone, id]) expect(guardado.texto).not.toContain(segredo);
  // Nome, id e papel ficam só aqui, e mais nada.
  expect(guardado.quem).toEqual({ usuario: { id, nome: pessoa.nome, papel: 'cliente' }, em: expect.any(Number) });
  // O cookie da sessão não é visível para a página.
  expect((await page.context().cookies()).filter((c) => c.name === 'sessao')).toMatchObject([{ httpOnly: true, sameSite: 'Lax', secure: false, path: '/' }]);
  // Voltar não reabre o link.
  await page.goBack().catch(() => {});
  expect(page.url()).not.toContain(token);
});
