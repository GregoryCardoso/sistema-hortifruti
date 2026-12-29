// Fatia 1.3b, critérios 20 a 22d, 29 e 30: do catálogo ao pedido enviado, no celular do cliente e com banco de verdade.
const { test, expect } = require('@playwright/test');
const { esperarApp } = require('./helpers');
const { abrirConta, botaoSair, criarSenha, entrar, estaDentro, estaFora, sair, voltarParaFrente } = require('./contas');
const { CATALOGO, REVISAR, PEDIDO, LONGO, principal, alerta, mais, campo, irRevisar, enviar, rascunho, esperarItens, montar, revisar, conferir, abrirLoja } = require('./loja');
const { estaNaTela, item, titulo } = require('./telas');

let loja;
let contas, servidor, sql, criarProduto, precificar, vinculo, novaPessoa, abrir, notasDe;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, criarProduto, precificar, vinculo, novaPessoa, abrir, notasDe } = loja);
});
test.afterEach(async ({ context }) => {
  await context.close();
  servidor.antes = null;
  await sql("update produtos set disponivel = true");
});
test.afterAll(() => loja?.fechar());

test('29: três itens, um em Kg quebrado, um em caixa e um sem preço; o segundo pedido vai na mesma nota', async ({ page, context }) => {
  const ana = await novaPessoa('Ana');
  await abrir(page, context, ana);
  await montar(page, 2);
  await campo(page, 'Tomate italiano, Kg').fill('2,5');
  await mais(page, 'Rúcula, Molho').tap();
  await expect(irRevisar(page)).toHaveText('Revisar pedido (3 itens)');
  await conferir(page, 'catálogo com itens');
  await revisar(page);
  await expect(page.getByLabel('Endereço').locator('option:checked')).toHaveText('Rua das Flores, 10');
  await expect(principal(page)).toContainText('Total até agora R$ 161,25');
  await expect(principal(page)).toContainText('1 item com preço a confirmar');
  await page.getByLabel('Observação (opcional)').fill('Sem folha murcha');
  await conferir(page, 'revisar');
  await enviar(page).evaluate((b) => [b.click(), b.click()]);
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(page.getByText('Pedido enviado.')).toBeVisible();
  for (const texto of ['Enviado', 'Nota 0', 'Rua das Flores, 10', 'Kg: 2,5 × R$ 4,50', 'Caixa (20 kg): 2 × R$ 75,00', 'Molho: 1', 'Observação: Sem folha murcha', 'Total até agora R$ 161,25', 'Controle interno, sem valor fiscal']) {
    await expect(principal(page)).toContainText(texto);
  }
  await conferir(page, 'pedido');
  expect(await rascunho(page)).toBeNull();
  expect(await notasDe(ana)).toEqual([{ id: expect.any(String), pedidos: 1 }]);
  expect(await sql('select total::text from notas_resumo where cliente_id = $1', [ana.clienteId])).toEqual([{ total: '161.25' }]);

  // `replace`: voltar não abre de novo a revisão, já vazia.
  await page.goBack();
  await estaNaTela(page, 'cliente', CATALOGO);
  await montar(page);
  await revisar(page);
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(page.getByRole('heading', { name: 'Vai junto na mesma entrega:' })).toBeVisible();
  expect((await notasDe(ana)).map((n) => n.pedidos)).toEqual([2]);
  await principal(page).getByRole('link', { name: /^Pedido de / }).tap();
  await expect(principal(page)).toContainText('Observação: Sem folha murcha');
  await item(page, 'Pedidos').tap();
  await estaNaTela(page, 'cliente', ['Pedidos', '/cliente/pedidos/']);
  await expect(principal(page).getByRole('link')).toHaveCount(2);
  await expect(principal(page).getByRole('link').first()).toHaveText(/^Entrega .+, \d\d\/\d\dRua das Flores, 101 itemTotal R\$\s75,00Enviado$/);
  await conferir(page, 'lista de pedidos');

  // Outra loja não abre o pedido pelo endereço.
  const [{ id }] = await sql('select p.id from pedidos p join notas n on n.id = p.nota_id where n.cliente_id = $1 limit 1', [ana.clienteId]);
  await contas.entrarPelaApi(context, servidor.url, await novaPessoa('Beto'));
  await page.goto(`${servidor.url}${PEDIDO[1]}?id=${id}`);
  await expect(principal(page)).toHaveText('Pedido não encontrado.Ver pedidos');
});

test('20: o rascunho continua ao fechar o app e perder a sessão, e vale entre duas abas', async ({ page, context }) => {
  const caio = await novaPessoa('Caio');
  await abrir(page, context, caio);
  await montar(page);
  await esperarItens(page, 1);
  const { id } = (await rascunho(page)).valor;
  await page.close();
  let app = await context.newPage();
  await app.goto(servidor.url + CATALOGO[1]);
  await expect(campo(app, 'Tomate italiano, Caixa')).toHaveValue('1');
  const outra = await context.newPage();
  await outra.goto(servidor.url + CATALOGO[1]);
  await mais(outra, 'Tomate italiano, Caixa').tap();
  await expect(campo(app, 'Tomate italiano, Caixa')).toHaveValue('2');
  await revisar(app);
  await revisar(outra);
  await outra.getByLabel('Observação (opcional)').fill('Da outra aba');
  await expect(app.getByLabel('Observação (opcional)')).toHaveValue('Da outra aba');
  await outra.close();

  await sql('update sessoes set revogada_em = now()');
  await app.bringToFront();
  await voltarParaFrente(app);
  await estaFora(app);
  await entrar(app, caio.telefone);
  await estaDentro(app, caio);
  await item(app, 'Catálogo').tap();
  await expect(campo(app, 'Tomate italiano, Caixa')).toHaveValue('2');
  expect((await rascunho(app)).valor.id).toBe(id);
});

test('20: "Sair" sem internet mantém o rascunho; se a saída valeu sem resposta, ele some; confirmada, também', async ({ page, context }) => {
  const dora = await novaPessoa('Dora');
  await abrir(page, context, dora);
  await montar(page);
  await esperarApp(page);
  await abrirConta(page, dora, { comRascunho: true });
  await conferir(page, 'conta com rascunho');
  await context.setOffline(true);
  await botaoSair(page).tap();
  await expect(alerta(page)).toHaveText('Não foi possível sair. Confira sua internet e tente de novo.');
  expect(await rascunho(page)).toMatchObject({ saindo: true, valor: { itens: [{ quantidade: 1 }] } });
  // Continua dentro, montando. O catálogo saiu do aparelho, mas não da memória.
  await item(page, 'Catálogo').tap();
  await mais(page, 'Tomate italiano, Caixa').tap();
  await expect(campo(page, 'Tomate italiano, Caixa')).toHaveValue('2');
  expect(await rascunho(page)).toMatchObject({ saindo: true, valor: { itens: [{ quantidade: 2 }] } });
  await context.setOffline(false);
  await expect.poll(async () => (await rascunho(page))?.saindo).toBeUndefined();
  expect((await rascunho(page)).valor.itens).toMatchObject([{ quantidade: 2 }]);

  // O servidor encerra a sessão, mas a resposta não chega, e o app fecha antes de saber.
  await page.goto(servidor.url + CATALOGO[1]);
  await abrirConta(page, dora, { comRascunho: true });
  servidor.antes = (req, res) => {
    if (req.url === '/api/sessao' && req.method === 'DELETE') res.end = () => res.destroy();
    return false;
  };
  await botaoSair(page).tap();
  await expect(alerta(page)).toBeVisible();
  expect((await rascunho(page)).saindo).toBe(true);
  await page.close();
  servidor.antes = null;
  const app = await context.newPage();
  await app.goto(servidor.url);
  await estaFora(app);
  expect(await rascunho(app)).toBeNull();

  await entrar(app, dora.telefone);
  await estaDentro(app, dora);
  await item(app, 'Catálogo').tap();
  await montar(app);
  await sair(app, dora, { comRascunho: true });
  expect(await app.evaluate(() => localStorage.length)).toBe(0);
});

test('20: outra pessoa no mesmo aparelho, da mesma loja, não vê o rascunho', async ({ page, context }) => {
  const elisa = await novaPessoa('Elisa');
  const fabio = await novaPessoa('Fábio', { loja: elisa });
  await abrir(page, context, elisa);
  await montar(page);
  await criarSenha(page, servidor.url, await contas.novoLink(fabio));
  await estaDentro(page, fabio);
  expect(await rascunho(page)).toBeNull();
  await item(page, 'Catálogo').tap();
  await expect(campo(page, 'Tomate italiano, Caixa')).toHaveValue('');
  await expect(irRevisar(page)).toHaveCount(0);
});

test('21: resposta perdida e nova tentativa dão um pedido só; com mudança no meio, avisa', async ({ page, context }) => {
  const gil = await novaPessoa('Gil');
  await abrir(page, context, gil);
  for (const mudar of [false, true]) {
    await montar(page);
    await revisar(page);
    // O servidor grava, mas a resposta não chega.
    servidor.antes = (req, res) => {
      if (req.url === '/api/pedidos' && req.method === 'POST') res.end = () => res.destroy();
      return false;
    };
    await enviar(page).tap();
    await expect(alerta(page)).toHaveText('Sem conexão com o sistema. Confira sua internet.Seu pedido continua salvo neste aparelho.');
    await conferir(page, 'falha ao enviar');
    servidor.antes = null;
    if (mudar) {
      await mais(page, 'Tomate italiano, Caixa').tap();
      await expect(campo(page, 'Tomate italiano, Caixa')).toHaveValue('2');
    }
    await enviar(page).tap();
    await estaNaTela(page, 'cliente', PEDIDO);
    await expect(principal(page)).toContainText('Caixa (20 kg): 1 × R$ 75,00');
    const aviso = page.getByText('Este pedido já tinha sido enviado, sem as últimas mudanças. Confira como ficou.');
    await expect(aviso).toHaveCount(mudar ? 1 : 0);
    await expect(page.getByText('Pedido enviado.')).toHaveCount(mudar ? 0 : 1);
    expect((await notasDe(gil)).map((n) => n.pedidos)).toEqual([mudar ? 2 : 1]);
    if (mudar) {
      await page.getByRole('button', { name: 'Entendi' }).tap();
      await expect(aviso).toHaveCount(0);
    } else {
      await item(page, 'Catálogo').tap();
    }
  }
});

test('preço que mudou e produto em falta: avisa, marca, não tira sozinho, e envia com o novo', async ({ page, context }) => {
  const hugo = await novaPessoa('Hugo');
  const caixa = await vinculo('Tomate italiano', 'Caixa');
  await precificar(caixa, '60.00', hugo.clienteId, new Date(Date.now() - 60_000));
  await abrir(page, context, hugo);
  await montar(page);
  await mais(page, 'Rúcula, Molho').tap();
  await revisar(page);
  await expect(principal(page)).toContainText('Total até agora R$ 60,00');
  await precificar(caixa, '80.00', hugo.clienteId);
  await enviar(page).tap();
  await expect(alerta(page)).toHaveText('O preço mudou: Tomate italiano. Confira o valor e envie de novo.');
  await expect(principal(page)).toContainText('Preço novo: R$ 80,00');
  await sql("update produtos set disponivel = false where nome = 'Rúcula'");
  await enviar(page).tap();
  await expect(alerta(page)).toHaveText('Rúcula não está disponível agora. Tire do pedido para enviar.');
  await expect(principal(page)).toContainText('Não disponível. Tire do pedido.');
  await conferir(page, 'itens marcados');
  expect(await notasDe(hugo)).toEqual([]);
  await page.getByRole('button', { name: 'Tirar Rúcula, Molho' }).tap();
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(principal(page)).toContainText('Total R$ 80,00');
});

test('nota fechada e horário que passou: o erro fica na data, e nada do que foi digitado some', async ({ page, context }) => {
  const iara = await novaPessoa('Iara', { ruas: ['Rua A', 'Rua B'] });
  await abrir(page, context, iara);
  await montar(page);
  await revisar(page);
  const data = page.getByLabel('Data da entrega');
  const endereco = page.getByLabel('Endereço');
  await expect(endereco.locator('option:checked')).toHaveText('Escolha o endereço');
  await enviar(page).tap();
  await expect(endereco).toBeFocused();
  await expect(principal(page)).toContainText('Escolha o endereço.');
  await endereco.selectOption('Rua B');
  await page.getByLabel('Observação (opcional)').fill('Bem maduro');
  const escolhida = await data.inputValue();
  const [{ id }] = await sql('insert into notas (cliente_id, endereco_id, data_entrega, status) select $1, id, $2, $3 from enderecos where cliente_id = $1 and descricao = $4 returning id', [
    iara.clienteId, escolhida, 'em_rota', 'Rua B',
  ]);
  await enviar(page).tap();
  await expect(data).toBeFocused();
  await expect(principal(page)).toContainText(/A entrega de \d\d\/\d\d neste endereço já foi fechada\. Escolha outra data\./);
  await conferir(page, 'nota fechada');
  await expect(page.getByLabel('Observação (opcional)')).toHaveValue('Bem maduro');

  await page.evaluate(() => {
    const guardado = JSON.parse(localStorage.getItem('rascunho'));
    guardado.valor.dataEntrega = '2020-01-02';
    localStorage.setItem('rascunho', JSON.stringify(guardado));
  });
  await page.reload();
  await expect(principal(page)).toContainText('O horário para 02/01 acabou.');
  await expect(data).toHaveValue('');
  await expect(page.getByLabel('Observação (opcional)')).toHaveValue('Bem maduro');
  await data.selectOption({ index: 2 });
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  expect((await notasDe(iara)).find((n) => n.id === id).pedidos).toBe(0);
});

test('22a: quantidade errada não segue nem some; no catálogo e na revisão', async ({ page, context }) => {
  await abrir(page, context, await novaPessoa('Júlia'));
  const caixa = campo(page, 'Tomate italiano, Caixa');
  await montar(page);
  await caixa.fill('2,5');
  await irRevisar(page).tap();
  await expect(caixa).toBeFocused();
  await expect(principal(page)).toContainText('Use um número inteiro, como 2.');
  await expect(titulo(page)).toHaveText('Catálogo');
  await expect(caixa).toHaveValue('2,5');
  await conferir(page, 'quantidade errada');
  // A busca esconde o campo, e o menu troca de tela: o erro continua.
  await page.getByLabel('Buscar produto').fill('rucula');
  await expect(caixa).toHaveCount(0);
  await irRevisar(page).tap();
  await expect(caixa).toBeFocused();
  await expect(caixa).toHaveValue('2,5');
  await expect(titulo(page)).toHaveText('Catálogo');
  await item(page, 'Pedidos').tap();
  await estaNaTela(page, 'cliente', ['Pedidos', '/cliente/pedidos/']);
  await item(page, 'Catálogo').tap();
  await expect(caixa).toHaveValue('2,5');
  await expect(principal(page)).toContainText('Use um número inteiro, como 2.');
  await caixa.fill('2,0');
  await revisar(page);
  await expect(caixa).toHaveValue('2');
  await caixa.fill('');
  await enviar(page).tap();
  await expect(caixa).toBeFocused();
  await expect(principal(page)).toContainText('Use um número inteiro, como 2.');
  await mais(page, 'Tomate italiano, Caixa').tap();
  await expect(caixa).toHaveValue('1');
  await page.getByRole('button', { name: 'Diminuir Tomate italiano, Caixa' }).tap();
  await expect(principal(page)).toHaveText('Seu pedido está vazio.Ver catálogo');
  await conferir(page, 'vazio');
});

test('22d: com a resposta demorando 5 s, "Atualizando" aparece com a data certa e some; rápida, não aparece', async ({ page, context }) => {
  await abrir(page, context, await novaPessoa('Kátia'));
  await montar(page);
  const aviso = page.getByText(/^Atualizando\. Preços de/);
  await page.evaluate(() => {
    const guardado = JSON.parse(localStorage.getItem('catalogo'));
    localStorage.setItem('catalogo', JSON.stringify({ ...guardado, em: Date.now() - 86_400_000 }));
  });
  const ontem = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' }).format(Date.now() - 86_400_000);
  let demora = 5000;
  servidor.antes = (req, res) => {
    if (req.url !== '/api/catalogo') return false;
    setTimeout(() => servidor.responder(req, res), demora);
    return true;
  };
  await page.goto(servidor.url + REVISAR[1]);
  await expect(aviso).toHaveText(new RegExp(`^Atualizando\\. Preços de ${ontem}, \\d\\d:\\d\\d\\.$`), { timeout: 4000 });
  await expect(enviar(page)).toBeVisible();
  await conferir(page, 'atualizando');
  await expect(aviso).toHaveCount(0, { timeout: 8000 });
  demora = 0;
  await page.goto(servidor.url + CATALOGO[1]);
  await expect(campo(page, 'Tomate italiano, Caixa')).toHaveValue('1');
  await page.waitForTimeout(1500);
  await expect(aviso).toHaveCount(0);
});

test('30: nomes longos e letra a 200% em todas as telas do pedido', async ({ page, context }) => {
  const lia = await novaPessoa('Lia', { ruas: [`${LONGO}${LONGO} ${'com nome comprido '.repeat(3)}`.trim()] });
  const [{ nome: unidade }] = await sql("insert into unidades (nome) values ('Caixote de madeira reforçado') returning nome");
  const nome = `${LONGO}${LONGO} italianíssimo`;
  await criarProduto(nome, unidade, '99999999.99', '30 bandejas de 500 g cada uma!');
  await abrir(page, context, lia);
  await campo(page, `${nome}, ${unidade}`).fill('9999');
  await campo(page, 'Tomate italiano, Kg').fill('1,2345');
  await campo(page, 'Tomate italiano, Kg').blur();
  await conferir(page, 'catálogo');
  await campo(page, 'Tomate italiano, Kg').fill('12345,678');
  await revisar(page);
  await page.getByLabel('Observação (opcional)').fill('x'.repeat(200));
  await conferir(page, 'revisar');
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(principal(page)).toContainText(nome);
  await conferir(page, 'pedido');
  await item(page, 'Pedidos').tap();
  await expect(principal(page).getByRole('link')).toHaveCount(1);
  await conferir(page, 'pedidos');
  await sql("update produtos set ativo = false where nome = $1", [nome]);
});

test('22: sem endereço e sem internet na revisão; escrita sem Origin é recusada', async ({ page, context }) => {
  await abrir(page, context, await novaPessoa('Mauro', { ruas: [] }));
  await montar(page);
  await irRevisar(page).tap();
  await expect(principal(page)).toContainText('Você ainda não tem endereço cadastrado. Peça para cadastrarem.');
  await expect(enviar(page)).toHaveCount(0);
  await conferir(page, 'sem endereço');
  await esperarApp(page);
  const { status } = await fetch(`${servidor.url}/api/pedidos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  expect(status).toBe(403);
  await context.setOffline(true);
  await page.reload();
  await expect(principal(page)).toContainText('Para escolher data e endereço, conecte à internet.');
  await expect(principal(page)).toContainText('Total R$ 75,00');
  await conferir(page, 'sem internet');
});
