// Critério 29: depois da troca, o nome da pessoa anterior não aparece em nenhum quadro desenhado na tela.
const { test, expect } = require('@playwright/test');
const { abrirServidor, conferirTamanhos, esperarApp } = require('./helpers');
const { SENHA, abrirContas, campoSenha, botaoSalvar, botaoSair, estaDentro, estaFora, voltarParaFrente, criarSenha, entrar } = require('./contas');

// O Playwright não deixa o navegador guardar a página para o botão voltar. Esse caso está em TrocaDeConta.test.tsx.
let contas;
let servidor;
let vistos;
test.beforeAll(async () => {
  contas = await abrirContas();
});
test.afterAll(() => contas.banco.apagar());
test.beforeEach(async ({ context }) => {
  servidor = await abrirServidor({ pool: contas.banco.pool });
  vistos = [];
  await context.exposeBinding('anotar', (_origem, texto) => void vistos.push(texto));
  // Anota o que está visível a cada quadro.
  await context.addInitScript(() => {
    let ultimo;
    const olhar = () => {
      const { body, documentElement } = document;
      const texto = body && getComputedStyle(documentElement).visibility !== 'hidden' ? body.innerText : '';
      if (texto !== ultimo) window.anotar((ultimo = texto));
      requestAnimationFrame(olhar);
    };
    requestAnimationFrame(olhar);
  });
});
test.afterEach(async ({ context }) => {
  await context.close();
  await servidor.fechar();
});
const tudo = () => vistos.join('\n---\n');

test('na mesma aba: sair, entrar com outra pessoa e voltar pelo histórico', async ({ page }) => {
  const [ana, bento] = [await contas.convidar('Antônia', 'funcionario'), await contas.convidar('Bento', 'cliente')];
  await criarSenha(page, servidor.url, bento.caminho);
  await estaDentro(page, bento);
  await botaoSair(page).tap();
  await estaFora(page);
  await criarSenha(page, servidor.url, ana.caminho);
  await estaDentro(page, ana);
  await conferirTamanhos(page);
  expect(tudo()).toContain('Antônia');

  await botaoSair(page).tap();
  await estaFora(page);
  vistos.length = 0;
  await entrar(page, bento.telefone);
  await estaDentro(page, bento);
  for (let i = 0; i < 3; i += 1) {
    await page.goBack({ timeout: 5000 }).catch(() => {});
    if (page.url().startsWith(servidor.url)) await page.waitForTimeout(150);
  }
  await page.goto(servidor.url);
  await estaDentro(page, bento);
  expect(tudo()).toContain('Bento');
  expect(tudo()).not.toContain('Antônia');
});

test('quem está dentro abre o link de outra pessoa; o botão voltar não mostra o nome anterior', async ({ page }) => {
  const [carla, dora] = [await contas.convidar('Carla', 'funcionario'), await contas.convidar('Dora', 'cliente')];
  await criarSenha(page, servidor.url, carla.caminho);
  await estaDentro(page, carla);
  const cookieDaCarla = (await page.context().cookies()).find((c) => c.name === 'sessao').value;

  await page.goto(servidor.url + dora.caminho);
  await expect(page.getByRole('heading', { name: 'Olá, Dora' })).toBeVisible();
  await campoSenha(page).fill(SENHA);
  vistos.length = 0;
  await botaoSalvar(page).tap();
  await estaDentro(page, dora);
  await page.goBack({ waitUntil: 'commit' });
  await estaDentro(page, dora);
  expect(tudo()).not.toContain('Carla');
  // A sessão anterior foi encerrada no servidor, e não só na tela.
  const res = await page.request.fetch(`${servidor.url}/api/sessao`, { headers: { Cookie: `sessao=${cookieDaCarla}` } });
  expect((await res.json()).data.usuario).toBeNull();
});

test('em outra aba: sair e trocar de pessoa atualizam as duas', async ({ page, context }) => {
  const [elisa, fred] = [await contas.convidar('Elisa', 'cliente'), await contas.convidar('Fred', 'funcionario')];
  await criarSenha(page, servidor.url, fred.caminho);
  await estaDentro(page, fred);
  await botaoSair(page).tap();
  await estaFora(page);
  await criarSenha(page, servidor.url, elisa.caminho);
  await estaDentro(page, elisa);
  const outra = await context.newPage();
  await outra.goto(servidor.url);
  await estaDentro(outra, elisa);

  await botaoSair(outra).tap();
  await estaFora(outra);
  await estaFora(page);
  vistos.length = 0;
  await entrar(outra, fred.telefone);
  await estaDentro(outra, fred);
  await estaDentro(page, fred);
  expect(tudo()).not.toContain('Elisa');
});

test('reabrir o app depois da troca, com e sem internet, não mostra a pessoa anterior', async ({ page, context }) => {
  const [gina, heitor] = [await contas.convidar('Gina', 'cliente'), await contas.convidar('Heitor', 'funcionario')];
  await criarSenha(page, servidor.url, gina.caminho);
  await estaDentro(page, gina);
  await esperarApp(page);
  vistos.length = 0;
  await criarSenha(page, servidor.url, heitor.caminho);
  await estaDentro(page, heitor);
  await page.close();

  const denovo = await context.newPage();
  await denovo.goto(servidor.url);
  await estaDentro(denovo, heitor);
  await denovo.close();
  await context.setOffline(true);
  const semRede = await context.newPage();
  await semRede.goto(servidor.url);
  await expect(semRede.getByText('Sem conexão com o sistema. Confira sua internet.')).toBeVisible();
  expect(tudo()).toContain('Heitor');
  expect(tudo()).not.toContain('Gina');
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
  expect(tudo()).not.toContain('Ivo');
});
