// Critério 29 da 0.3 e 22 da 0.4: depois da troca, nem o nome nem o menu da pessoa anterior aparecem em nenhum quadro desenhado.
// O nome só aparece em Conta, por isso os testes passam por lá. Quem troca tem sempre outro papel, para o menu denunciar.
const { test, expect } = require('@playwright/test');
const { abrirServidor, conferirTamanhos, esperarApp } = require('./helpers');
const { SENHA, abrirContas, campoSenha, botaoSalvar, estaDentro, estaFora, abrirConta, sair, voltarParaFrente, criarSenha, entrar } = require('./contas');
const { anotarQuadros, item } = require('./telas');

// O Playwright não deixa o navegador guardar a página para o botão voltar. Esse caso está em TrocaDeConta.test.tsx.
let contas;
let servidor;
let vistos;
test.beforeAll(async () => {
  contas = await abrirContas();
  await contas.banco.pool.query(
    `with p as (insert into produtos (nome) values ($1) returning id)
     insert into produto_unidades (produto_id, unidade_id, principal) select p.id, u.id, true from p, unidades u where u.nome = 'Molho'`,
    [VERDURA]
  );
});
test.afterAll(() => contas.banco.apagar());
test.beforeEach(async ({ context }) => {
  servidor = await abrirServidor({ pool: contas.banco.pool });
  vistos = await anotarQuadros(context);
});
test.afterEach(async ({ context }) => {
  await context.close();
  await servidor.fechar();
});
const tudo = () => vistos.join('\n---\n');
// Um item que só o menu daquele papel tem.
const SO_DO_MENU = { cliente: 'Catálogo', funcionario: 'Receber' };
const VERDURA = 'Couve do catálogo';
// O catálogo e o pedido que estava sendo montado.
const catalogoSalvo = (page) => page.evaluate(() => localStorage.getItem('catalogo'));
const rascunhoSalvo = (page) => page.evaluate(() => localStorage.getItem('rascunho'));
async function semNadaSalvo(page) {
  await expect.poll(async () => [await catalogoSalvo(page), await rascunhoSalvo(page)]).toEqual([null, null]);
}
// Abre o catálogo, que fica salvo no aparelho.
async function verCatalogo(page) {
  await item(page, 'Catálogo').tap();
  await expect(page.getByRole('heading', { name: VERDURA })).toBeVisible();
  expect(await catalogoSalvo(page)).toContain(VERDURA);
  await page.getByRole('button', { name: `Aumentar ${VERDURA}, Molho` }).tap();
  await expect.poll(() => rascunhoSalvo(page)).toContain(VERDURA);
}
const sairComRascunho = (page, pessoa) => sair(page, pessoa, { comRascunho: true });
function nadaDe({ nome, papel }) {
  expect(tudo()).not.toContain(nome);
  expect(tudo()).not.toContain(VERDURA);
  expect(tudo()).not.toContain(SO_DO_MENU[papel]);
}

test('na mesma aba: sair, entrar com outra pessoa e voltar pelo histórico', async ({ page }) => {
  const [ana, bento] = [await contas.convidar('Antônia', 'funcionario'), await contas.convidar('Bento', 'cliente')];
  await criarSenha(page, servidor.url, bento.caminho);
  await estaDentro(page, bento);
  await verCatalogo(page);
  await sairComRascunho(page, bento);
  await semNadaSalvo(page);
  await criarSenha(page, servidor.url, ana.caminho);
  await estaDentro(page, ana);
  await conferirTamanhos(page);
  await item(page, 'Receber').tap();
  await sair(page, ana);
  expect(tudo()).toContain('Antônia');
  vistos.length = 0;
  await entrar(page, bento.telefone);
  await estaDentro(page, bento);
  for (let i = 0; i < 3; i += 1) {
    await page.goBack({ timeout: 5000 }).catch(() => {});
    if (page.url().startsWith(servidor.url)) await page.waitForTimeout(150);
  }
  await page.goto(servidor.url);
  await estaDentro(page, bento);
  await abrirConta(page, bento);
  expect(tudo()).toContain('Bento');
  nadaDe(ana);
});

test('quem está dentro abre o link de outra pessoa; o botão voltar não mostra o nome anterior', async ({ page }) => {
  const [carla, dora] = [await contas.convidar('Carla', 'funcionario'), await contas.convidar('Dora', 'cliente')];
  await criarSenha(page, servidor.url, carla.caminho);
  await estaDentro(page, carla);
  await abrirConta(page, carla);
  const cookieDaCarla = (await page.context().cookies()).find((c) => c.name === 'sessao').value;

  await page.goto(servidor.url + dora.caminho);
  await expect(page.getByRole('heading', { name: 'Olá, Dora' })).toBeVisible();
  await campoSenha(page).fill(SENHA);
  vistos.length = 0;
  await botaoSalvar(page).tap();
  await estaDentro(page, dora);
  // A página anterior no histórico é a Conta da Carla: agora mostra a da Dora.
  await page.goBack({ waitUntil: 'commit' });
  await expect(page).toHaveURL(`${servidor.url}/conta/`);
  await abrirConta(page, dora);
  nadaDe(carla);
  // A sessão anterior foi encerrada no servidor, e não só na tela.
  const res = await page.request.fetch(`${servidor.url}/api/sessao`, { headers: { Cookie: `sessao=${cookieDaCarla}` } });
  expect((await res.json()).data.usuario).toBeNull();
});

test('em outra aba: sair e trocar de pessoa atualizam as duas', async ({ page, context }) => {
  const [elisa, fred] = [await contas.convidar('Elisa', 'cliente'), await contas.convidar('Fred', 'funcionario')];
  await criarSenha(page, servidor.url, fred.caminho);
  await estaDentro(page, fred);
  await sair(page, fred);
  await criarSenha(page, servidor.url, elisa.caminho);
  await estaDentro(page, elisa);
  const outra = await context.newPage();
  await outra.goto(servidor.url);
  await estaDentro(outra, elisa);
  await verCatalogo(outra);
  await abrirConta(page, elisa, { comRascunho: true });

  await sairComRascunho(outra, elisa);
  await estaFora(page);
  await semNadaSalvo(page);
  vistos.length = 0;
  await entrar(outra, fred.telefone);
  await estaDentro(outra, fred);
  await estaDentro(page, fred);
  await abrirConta(page, fred);
  nadaDe(elisa);
});

test('reabrir o app depois da troca, com e sem internet, não mostra a pessoa anterior', async ({ page, context }) => {
  const [gina, heitor] = [await contas.convidar('Gina', 'cliente'), await contas.convidar('Heitor', 'funcionario')];
  await criarSenha(page, servidor.url, gina.caminho);
  await estaDentro(page, gina);
  await verCatalogo(page);
  await abrirConta(page, gina, { comRascunho: true });
  await esperarApp(page);
  vistos.length = 0;
  await criarSenha(page, servidor.url, heitor.caminho);
  await estaDentro(page, heitor);
  await semNadaSalvo(page);
  await page.close();

  const denovo = await context.newPage();
  await denovo.goto(servidor.url);
  await estaDentro(denovo, heitor);
  await denovo.close();
  await context.setOffline(true);
  const semRede = await context.newPage();
  await semRede.goto(servidor.url);
  await expect(semRede.getByText('Sem conexão com o sistema. Confira sua internet.')).toBeVisible();
  await estaDentro(semRede, heitor);
  await abrirConta(semRede, heitor);
  nadaDe(gina);
});

test('resposta atrasada da consulta da sessão não traz a pessoa anterior de volta', async ({ page }) => {
  const [ivo, jade] = [await contas.convidar('Ivo', 'cliente'), await contas.convidar('Jade', 'funcionario')];
  await criarSenha(page, servidor.url, ivo.caminho);
  await estaDentro(page, ivo);
  await page.goto(servidor.url + jade.caminho);
  await campoSenha(page).fill(SENHA);
  // Uma consulta sai com a sessão do Ivo e só responde depois da troca.
  let atrasadas = 0;
  await page.route('**/api/sessao', async (route) => {
    if (atrasadas > 0) return route.continue();
    atrasadas += 1;
    const resposta = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return route.fulfill({ response: resposta }).catch(() => {});
  });
  await voltarParaFrente(page);
  await expect.poll(() => atrasadas).toBe(1);
  vistos.length = 0;
  await botaoSalvar(page).tap();
  await estaDentro(page, jade);
  await page.waitForTimeout(1300);
  await estaDentro(page, jade);
  await abrirConta(page, jade);
  nadaDe(ivo);
});

test('sem internet, no botão voltar e em outra aba, só aparece quem entrou por último', async ({ page, context }) => {
  const [lia, nico] = [await contas.convidar('Lia', 'cliente'), await contas.convidar('Nico', 'funcionario')];
  await criarSenha(page, servidor.url, lia.caminho);
  await estaDentro(page, lia);
  await esperarApp(page);
  await verCatalogo(page);
  await abrirConta(page, lia, { comRascunho: true });
  const outra = await context.newPage();
  await outra.goto(`${servidor.url}/cliente/pedidos/`);
  await expect(outra.getByRole('heading', { name: 'Pedidos' })).toBeVisible();

  await page.goto(servidor.url + nico.caminho);
  await campoSenha(page).fill(SENHA);
  await expect(outra.getByRole('heading', { name: 'Pedidos' })).toBeVisible();
  vistos.length = 0;
  await botaoSalvar(page).tap();
  await estaDentro(page, nico);
  await estaDentro(outra, nico);
  await context.setOffline(true);
  // Volta para a Conta e para o Catálogo que eram da Lia.
  await page.goBack({ waitUntil: 'commit' });
  await abrirConta(page, nico);
  await page.goto(`${servidor.url}/cliente/catalogo/`);
  await estaDentro(page, nico);
  await outra.reload();
  await abrirConta(outra, nico);
  await semNadaSalvo(outra);
  nadaDe(lia);
});

test('resposta do login perdida: sem internet, não aparece quem estava antes nem quem tentou', async ({ page, context }) => {
  const [olga, paulo] = [await contas.convidar('Olga', 'cliente'), await contas.convidar('Paulo', 'funcionario')];
  await criarSenha(page, servidor.url, olga.caminho);
  await estaDentro(page, olga);
  await esperarApp(page);
  await page.goto(servidor.url + paulo.caminho);
  await campoSenha(page).fill(SENHA);
  // O servidor grava, mas a resposta não chega.
  servidor.antes = (req, res) => {
    if (req.url === '/api/convites/usar') res.end = () => res.destroy();
    return false;
  };
  vistos.length = 0;
  await botaoSalvar(page).tap();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Sem conexão com o sistema. Confira sua internet.');
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await context.setOffline(true);
  await page.goto(servidor.url);
  await expect(page.getByText('Sem conexão com o sistema. Confira sua internet.')).toBeVisible();
  expect(tudo()).not.toContain('Olga');
  for (const nome of Object.values(SO_DO_MENU)) expect(tudo()).not.toContain(nome);
});
