// 1.10c: os avisos que chegam com a pessoa já na tela não movem nada, ao entrar e ao sair, para cliente, funcionário e admin, e não cobrem o fim da lista nem o campo em foco.
const { test, expect } = require('@playwright/test');
const { TEXTOS, aviso, esperarApp, faixa, problemasDaMoldura, publicarVersao } = require('./helpers');
const { voltarParaFrente } = require('./contas');
const { principal, campo } = require('./loja');
const { estaNaTela, MENUS } = require('./telas');
const { COLETA, LANCAR, ENVIOS, CAIXA, abrirColetas, lancar, escolherProduto, escolherFornecedor, esperarFila } = require('./coletas');

let tudo;
let contas, servidor, sql, criarProduto, novaPessoa, rui, celular, gravar;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, criarProduto, novaPessoa, rui, celular, gravar } = tudo);
  for (let i = 10; i < 30; i += 1) await criarProduto(`Verdura ${i}`, 'Caixa', '10.00');
});
test.beforeEach(() => tudo.preparar());
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const foraDoAr = () =>
  (servidor.antes = (req, res) => {
    if (!req.url.startsWith('/api/')) return false;
    res.destroy();
    return true;
  });
const guardarOutrasLinhas = async () => {
  for (let i = 10; i < 30; i += 1) await gravar(rui, { produto: `Verdura ${i}`, quantidade: 3 });
};
const letra = (page, tamanho) => page.evaluate((t) => (document.documentElement.style.fontSize = t), tamanho);
// Onde está o que se toca: no conteúdo, na ação e no menu. O que está nos avisos não conta.
const lugares = (page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('main li :is(a, button), main :is(input, select), nav a, nav a, header a, nav')].filter((el) => !el.closest('[role=status]')).map((el, i) => [`${i} ${el.innerText?.slice(0, 30)}`, Math.round(el.getBoundingClientRect().top)])
    )
  );
const noFim = (page) => page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));

for (const [papel, [nome, caminho]] of [['cliente', MENUS.cliente[1]], ['funcionario', COLETA], ['admin', ['Produtos', '/equipe/mais/produtos/']], ['admin', COLETA]]) {
  for (const onde of ['no começo', 'no fim']) {
    test(`${papel}, ${nome}, página ${onde}: a faixa e o aviso da lista entram e saem sem mover nada`, async ({ browser }) => {
      test.setTimeout(60_000);
      await guardarOutrasLinhas();
      const { page } = await celular(browser, papel === 'cliente' ? await novaPessoa(`Iara ${onde}`) : { admin: contas.admin, funcionario: rui }[papel]);
      await page.goto(servidor.url + caminho);
      await estaNaTela(page, papel, [nome, caminho]);
      await expect(principal(page).getByRole('listitem').nth(15)).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(400);
      const fim = onde === 'no fim';
      if (fim) await noFim(page);
      const antes = await lugares(page);
      foraDoAr();
      await voltarParaFrente(page);
      await expect(faixa(page)).toContainText(TEXTOS.semInternet);
      await expect(principal(page).getByRole('alert')).toBeVisible();
      expect(await lugares(page)).toEqual(antes);
      await expect(principal(page).getByRole('alert')).toBeInViewport({ ratio: fim ? 0 : 1 });
      await page.screenshot({ path: test.info().outputPath('com-avisos.png') });
      // Rolada até o fim já com os avisos, o último item aparece inteiro.
      if (fim) await noFim(page);
      const comAvisos = await lugares(page);
      servidor.antes = null;
      await voltarParaFrente(page);
      await expect(faixa(page)).toHaveCount(0);
      await expect(principal(page).getByRole('alert')).toHaveCount(0);
      expect(await lugares(page)).toEqual(comAvisos);
    });
  }
}

test('sem conexão e com fila, uma faixa só, com letra normal e a 200%: não cobre o fim da lista nem o que está em foco, e a ação e o menu ficam no lugar', async ({ browser }) => {
  test.setTimeout(120_000);
  await guardarOutrasLinhas();
  const { page, context } = await celular(browser, rui);
  await page.goto(servidor.url + COLETA[1]);
  await expect(page.getByRole('link', { name: /^Verdura 29/ })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await esperarApp(page);
  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('6');
  await escolherFornecedor(page, 'João');
  await context.setOffline(true);
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  await expect(page.getByText('1 aguardando envio')).toBeVisible();
  await expect(faixa(page)).toBeVisible();
  await expect(faixa(page).getByRole('link', { name: 'Ver envios' })).toBeVisible();
  await expect(faixa(page)).toContainText('Sem conexão com o sistema. 1 aguardando envio.');
  for (const [tela, pronto] of [[null, page.getByRole('link', { name: /^Verdura 29/ })], [COLETA, page.getByRole('link', { name: /^Verdura 29/ })], [LANCAR, page.getByRole('button', { name: 'Verdura 29, Caixa' })], [ENVIOS, page.getByRole('button', { name: /^Desfazer/ })]]) {
    if (tela) await page.goto(servidor.url + tela[1]);
    await expect(pronto).toBeVisible();
    await expect(faixa(page)).toBeVisible();
    if (tela !== ENVIOS) await expect(page.getByText('1 aguardando envio')).toBeVisible();
    for (const tamanho of ['', '200%']) {
      const onde = `${tela?.[0] ?? 'Coleta, depois de lançar'} ${tamanho}`;
      await letra(page, tamanho);
      await expect(async () => expect(await problemasDaMoldura(page)).toEqual([]), onde).toPass({ timeout: 5000 });
      await page.screenshot({ path: test.info().outputPath(`${onde.replace(/\W+/g, '-')}.png`) });
      // A faixa deixa ver o conteúdo.
      const sobra = await page.evaluate(() => document.querySelector('[data-faixas]').getBoundingClientRect().top);
      expect([onde, sobra > (tamanho ? 180 : 400), sobra]).toEqual([onde, true, sobra]);
      // Pelo teclado, ida e volta: nada em foco no conteúdo fica atrás das faixas ou do aviso preso.
      for (const tecla of ['Tab', 'Shift+Tab']) {
        await page.evaluate((ida) => (scrollTo(0, 0), (ida ? document.querySelector('h1') : document.querySelector('nav a')).focus()), tecla === 'Tab');
        const escondidos = [];
        for (let i = 0; i < 70; i += 1) {
          await page.keyboard.press(tecla);
          const foco = await page.evaluate(() => {
            const el = document.activeElement;
            if (!el.closest('main')) return el.closest('nav') || el === document.body ? 'fim' : null;
            const { top, bottom } = el.getBoundingClientRect();
            const alto = Math.min(24, bottom - top);
            // Um ponto do elemento à vista, sem nada por cima.
            const visivel = [top + alto / 2, (top + bottom) / 2, bottom - alto / 2].some((y) => {
              const em = document.elementFromPoint(180, y);
              return em && (el.contains(em) || em.contains(el) || em === el.closest('label'));
            });
            return visivel ? null : `${el.innerText?.slice(0, 30)} ${Math.round(top)} a ${Math.round(bottom)}`;
          });
          if (foco === 'fim' && i > 3) break;
          if (foco && foco !== 'fim') escondidos.push(foco);
        }
        expect([onde, tecla, escondidos]).toEqual([onde, tecla, []]);
      }
    }
    await letra(page, '');
  }
});

// Em cada tamanho de tela, com letra normal e a 200%: o que sobra de conteúdo e se tudo do aviso é alcançado.
const TAMANHOS = [[360, 740, ''], [360, 740, '200%'], [360, 640, '200%'], [360, 560, '200%'], [740, 360, '']];
async function conferirSobra(page, onde, avisos = '[data-faixas]') {
  for (const [largura, altura, tamanho] of TAMANHOS) {
    await page.setViewportSize({ width: largura, height: altura });
    await letra(page, tamanho);
    const medida = () =>
      page.evaluate(async (qual) => {
        scrollTo(0, 500);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        // Em main, só o aviso preso. O que veio com a lista rola com ela.
        const preso = (el) => getComputedStyle(el.parentElement.parentElement.parentElement).position === 'sticky';
        const caixas = [...document.querySelectorAll(qual), ...[...document.querySelectorAll('main [role=alert]')].filter(preso).map((el) => el.parentElement)];
        const visiveis = caixas.map((el) => el.getBoundingClientRect()).filter(({ height, top }) => height > 0 && top < innerHeight);
        const base = document.querySelector('nav').parentElement.getBoundingClientRect();
        const caixa = [...document.querySelectorAll(qual)].find((el) => el.offsetHeight > 0);
        // Rolando por dentro, a última ação aparece.
        caixa.scrollTop = caixa.scrollHeight;
        const acao = [...caixa.querySelectorAll('a, button')].at(-1).getBoundingClientRect();
        const dentro = caixa.getBoundingClientRect();
        caixa.scrollTop = 0;
        const emCima = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--altura-em-cima')) || 0;
        return {
          quantos: [...document.querySelectorAll('[data-faixas], [data-ha-versao]')].filter((el) => el.offsetHeight > 0).length,
          livre: Math.round(Math.min(base.top, ...visiveis.map(({ top }) => top)) - emCima),
          alcanca: acao.bottom <= dentro.bottom + 1 && acao.top >= dentro.top - 1,
          caixas: `${visiveis.map(({ top, bottom }) => `${Math.round(top)} a ${Math.round(bottom)}`).join(', ')}; menu em ${Math.round(base.top)}; rolou ${scrollY}`,
          fora: base.bottom > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth,
        };
      }, avisos);
    const minimo = altura === 360 ? 0 : 180;
    await expect(async () => {
      const { livre, caixas, ...resto } = await medida();
      expect([onde, largura, altura, tamanho, livre, resto]).toEqual([onde, largura, altura, tamanho, expect.any(Number), { quantos: 1, alcanca: true, fora: false }]);
      expect(livre, `${onde} ${largura}x${altura} ${tamanho} ${caixas}`).toBeGreaterThanOrEqual(minimo);
    }).toPass({ timeout: 5000 });
    await page.screenshot({ path: test.info().outputPath(`${onde}-${largura}x${altura}${tamanho && '-200'}.png`.replace(/ /g, '-')) });
  }
  await page.setViewportSize({ width: 360, height: 740 });
  await letra(page, '');
}

test('embaixo, um aviso por vez: falha, conexão com a fila e versão nova; em telas baixas e a 200% sobra conteúdo, e nada se move ao trocar', async ({ browser }) => {
  test.setTimeout(120_000);
  await gravar(rui, { quantidade: 1 });
  await guardarOutrasLinhas();
  const { page } = await celular(browser, rui);
  await page.goto(servidor.url + COLETA[1]);
  await expect(page.getByRole('link', { name: /^Verdura 29/ })).toBeVisible();
  await esperarApp(page);
  await page.waitForLoadState('networkidle');
  await noFim(page);
  const antes = await lugares(page);
  publicarVersao(servidor.pasta, 'no-lugar');
  await voltarParaFrente(page);
  await expect(aviso(page)).toBeVisible();
  expect(await lugares(page)).toEqual(antes);
  await conferirSobra(page, 'versao', '[data-ha-versao]');

  // Anular com a resposta presa e sair: a falha chega em outra tela.
  let recusar;
  servidor.antes = (req, res) => {
    if (req.method !== 'POST' || !req.url.endsWith('/anular')) return false;
    recusar = () => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: { code: 'ERRO', message: 'Algo deu errado. Tente de novo.' } }));
    };
    return true;
  };
  await page.getByRole('link', { name: /^Verdura 29/ }).tap();
  await page.getByRole('link', { name: /^Anular/ }).first().tap();
  await page.getByRole('radio', { name: 'Quantidade errada' }).check();
  await page.getByRole('button', { name: /^Anular/ }).tap();
  await expect.poll(() => typeof recusar).toBe('function');
  await page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: 'Coleta' }).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  await expect(page.getByRole('link', { name: /^Verdura 29/ })).toBeVisible();
  await page.waitForTimeout(400);
  await noFim(page);
  const semFalha = await lugares(page);
  recusar();
  const entendi = page.getByRole('button', { name: 'Entendi' });
  await expect(entendi).toBeVisible();
  await expect(aviso(page)).toBeHidden();
  expect(await lugares(page)).toEqual(semFalha);
  foraDoAr();
  await voltarParaFrente(page);
  await expect(principal(page).getByRole('alert')).toBeAttached();
  await expect(faixa(page)).toHaveCount(0);
  await conferirSobra(page, 'falha');
  await noFim(page);
  const comFalha = await lugares(page);
  await entendi.tap();
  await expect(faixa(page)).toBeVisible();
  expect(await lugares(page)).toEqual(comFalha);

  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('6');
  await escolherFornecedor(page, 'João');
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  await expect(faixa(page)).toContainText('Sem conexão com o sistema. 1 aguardando envio.');
  await expect(aviso(page)).toBeHidden();
  await conferirSobra(page, 'conexao e fila');
  await noFim(page);
  const comFaixa = await lugares(page);
  servidor.antes = null;
  await voltarParaFrente(page);
  await expect(faixa(page)).toHaveCount(0);
  await expect(page.getByText(/aguardando envio/)).toHaveCount(0);
  await expect(aviso(page)).toBeVisible();
  // O seletor de dia ganha as datas que só o servidor diz: aqui valem só as posições.
  expect(Object.values(await lugares(page))).toEqual(Object.values(comFaixa));
});

test('a resposta que demora: "Atualizando..." entra e sai sem mover a lista rolada até o fim', async ({ browser }) => {
  test.setTimeout(60_000);
  const { page } = await celular(browser, await novaPessoa('Iara demora'));
  await page.goto(servidor.url + MENUS.cliente[1][1]);
  await expect(principal(page).getByRole('listitem').nth(15)).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
  let soltar;
  servidor.antes = (req, res) => {
    if (!req.url.startsWith('/api/catalogo')) return false;
    const fim = res.end.bind(res);
    res.end = (...dados) => ((soltar = () => fim(...dados)), res);
    return false;
  };
  await voltarParaFrente(page);
  const texto = principal(page).getByText(/^Atualizando/);
  await expect(texto).toBeVisible();
  await noFim(page);
  const antes = await lugares(page);
  servidor.antes = null;
  soltar();
  await expect(texto).toHaveCount(0);
  expect(await lugares(page)).toEqual(antes);
});

for (const [nome, preparar] of [
  ['cliente aberto, com as pessoas', async () => [contas.admin, `/equipe/mais/clientes/ver/?id=${(await novaPessoa('Nilo')).clienteId}`, 'Adicionar pessoa']],
  ['Início do cliente', async () => [await novaPessoa('Olga'), '/cliente/inicio/', 'Próxima entrega']],
]) {
  test(`${nome}: um aviso só, no fim, sem mover o que está abaixo da lista`, async ({ browser }) => {
    const [quem, caminho, pronto] = await preparar();
    const { page } = await celular(browser, quem);
    await page.goto(servidor.url + caminho);
    await expect(principal(page)).toContainText(pronto);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(400);
    const topos = () => page.evaluate(() => [...document.querySelectorAll('main :is(a, button, h2)')].filter((el) => el.innerText !== 'Tentar de novo').map((el) => [el.innerText, Math.round(el.getBoundingClientRect().top)]));
    const antes = await topos();
    foraDoAr();
    await voltarParaFrente(page);
    await expect(principal(page).getByRole('alert')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(principal(page).getByRole('alert')).toHaveCount(1);
    expect(await topos()).toEqual(antes);
    servidor.antes = null;
    await voltarParaFrente(page);
    await expect(principal(page).getByRole('alert')).toHaveCount(0);
    expect(await topos()).toEqual(antes);
  });
}

test('o que espera chega ao servidor com a pessoa olhando a lista: a seção some, e as linhas não se movem', async ({ browser }) => {
  test.setTimeout(60_000);
  await gravar(rui, { quantidade: 1 });
  await guardarOutrasLinhas();
  const { page } = await celular(browser, rui);
  servidor.antes = (req, res) => {
    if (req.method !== 'POST') return false;
    res.writeHead(503).end();
    return true;
  };
  await page.goto(servidor.url + LANCAR[1]);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('6');
  await escolherFornecedor(page, 'João');
  await lancar(page).tap();
  await expect(page.getByText('1 aguardando envio')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await noFim(page);
  const topos = () => page.evaluate(() => [...document.querySelectorAll('main li a')].map((a) => Math.round(a.getBoundingClientRect().top)));
  const antes = await topos();
  servidor.antes = null;
  await voltarParaFrente(page);
  await esperarFila(page);
  await expect(page.getByRole('region', { name: /^Aguardando/ })).toHaveCount(0);
  await expect(principal(page)).toContainText('7, de João');
  await expect(page.getByText(/aguardando envio/)).toHaveCount(0);
  expect(await topos()).toEqual(antes);
  expect(await sql('select count(*)::int as n from coletas')).toEqual([{ n: 22 }]);
  // O vazio do fim sai assim que não está à vista, também sem mover nada.
  const altura = () => page.evaluate(() => document.documentElement.scrollHeight);
  const comVazio = await altura();
  await page.evaluate(() => scrollBy(0, -600));
  await expect.poll(altura).toBeLessThan(comVazio - 100);
  const soltou = await topos();
  await page.waitForTimeout(200);
  expect(await topos()).toEqual(soltou);
  expect(soltou[0] - antes[0]).toBe(600);
});
