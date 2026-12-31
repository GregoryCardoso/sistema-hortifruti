// Passada final: um dia inteiro pelas telas, com os números conferidos entre si, e a troca de pessoa que envolve o fornecedor, em 360 px e com banco de verdade.
const { test, expect } = require('@playwright/test');
const { criarSenha, estaDentro, entrar, sair, abrirConta } = require('./contas');
const { desenhar } = require('./fotos');
const { esperarApp, semIds } = require('./helpers');
const { principal, campo, montar, mais, revisar, enviar, REVISAR, PEDIDO, CATALOGO, EMITIR } = require('./loja');
const { MENUS, DENTRO_DE_MAIS, DO_FINANCEIRO, DO_ACESSO: [ACESSO, NOVA_PESSOA], DO_FORNECEDOR: [CONTA, PAGAR], DA_COMPRA: [PRECOS_DA_COMPRA], VENDA_NA_PEDRA, DE_PEDRA: [ADICIONAR], DE_ENTREGAS: [SAIR, ENTREGA], CADASTROS, DE_PEDIDOS, estaNaTela, anotarQuadros } = require('./telas');
const { COLETA, LANCAR, ENVIOS, CAIXA, abrirColetas, irLancar, lancar, escolherProduto, escolherFornecedor, lancarTudo, naFila, esperarFila } = require('./coletas');

const de = (lista, nome) => lista.find(([titulo]) => titulo === nome);
const mais_ = (nome) => de(DENTRO_DE_MAIS, nome);
const financeiro = (nome) => de(DO_FINANCEIRO, nome);
const [MINHAS] = MENUS.fornecedor;
const FINANCEIRO = mais_('Financeiro');

let tudo;
let contas, servidor, sql, rui, celular, gravar, novaPessoa;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, rui, celular, gravar, novaPessoa } = tudo);
});
test.beforeEach(() => tudo.preparar());
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const botao = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const link = (page, name) => page.getByRole('link', { name, exact: typeof name === 'string' });
const opcao = (page, nome) => page.locator('label', { has: page.getByRole('radio', { name: nome, exact: true }) });
const naPergunta = (page, name) => page.getByRole('dialog').getByRole('button', { name, exact: true });
const ir = (page, tela, busca = '') => page.goto(servidor.url + tela[1] + busca);
// Logo depois de a lista chegar, o toque nela é ignorado de propósito.
async function tocar(page, alvo) {
  await expect(alvo).toBeVisible();
  await page.waitForTimeout(600);
  await alvo.tap();
}
const texto = async (page) => (await principal(page).innerText()).replace(/\s+/g, ' ');
async function contem(page, ...partes) {
  for (const parte of partes) await expect.poll(() => texto(page), { message: parte }).toContain(parte);
}
const reais = (centavos) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\s/g, ' ');

test('um dia inteiro com quatro pessoas: os mesmos números em todas as telas', async ({ browser }) => {
  test.setTimeout(240_000);
  // À mão: 3 caixas x 75,00 + 5 molhos x 2,50. Na pedra, 2 caixas x 80,00 e mais 50,00 só com o total. Compra: 8 x 40,50 + 12 x 1,25.
  const NOTA = 23750;
  const PEDRA = 21000;
  const COMPRA = 33900;
  const DESPESAS = 11000;
  const RECEBIDO = 10000;
  const PAGO = 20000;
  const { page: dono } = await celular(browser, contas.admin);

  await ir(dono, mais_('Estoque'));
  await link(dono, 'Contar produto').tap();
  await escolherProduto(dono, CAIXA);
  await campo(dono, CAIXA).fill('2');
  await botao(dono, 'Salvar contagem').tap();
  await contem(dono, 'No galpão: 2');

  // O fornecedor, a pessoa dele e a encomenda sem preço.
  await ir(dono, de(CADASTROS, 'Novo fornecedor'));
  await dono.getByLabel('Nome do fornecedor').fill('Sítio do Vale');
  await botao(dono, 'Salvar').tap();
  await estaNaTela(dono, 'admin', mais_('Fornecedores'));
  await tocar(dono, link(dono, /^Sítio do Vale/));
  await estaNaTela(dono, 'admin', CONTA);
  const conta = dono.url();
  await tocar(dono, link(dono, 'Acesso ao sistema'));
  await estaNaTela(dono, 'admin', ACESSO);
  await link(dono, 'Adicionar pessoa').tap();
  await estaNaTela(dono, 'admin', NOVA_PESSOA);
  await dono.getByLabel('Nome').fill('Vítor');
  await dono.getByLabel('Telefone com DDD').fill('10922223333');
  const resposta = dono.waitForResponse((res) => res.url().endsWith('/api/convites'));
  await botao(dono, 'Salvar e gerar link').tap();
  const { caminho } = (await (await resposta).json()).data;
  await ir(dono, de(DE_PEDIDOS, 'Nova encomenda'));
  await escolherProduto(dono, CAIXA);
  await campo(dono, CAIXA).fill('10');
  await escolherFornecedor(dono, 'Sítio do Vale');
  await botao(dono, 'Encomendar').tap();
  await contem(dono, 'Sítio do Vale');

  // O funcionário coleta, e o dono põe o preço da compra.
  const { page: campoDoRui } = await celular(browser, rui);
  await ir(campoDoRui, COLETA);
  await contem(campoDoRui, 'A buscar Sítio do Vale 10 Caixa de Tomate italiano');
  for (const [nome, quantidade] of [[CAIXA, '8'], ['Rúcula, Molho', '12']]) {
    await irLancar(campoDoRui).tap();
    await escolherProduto(campoDoRui, nome);
    await lancarTudo(campoDoRui, 'funcionario', { nome, quantidade, fornecedor: 'Sítio do Vale' });
  }
  await contem(campoDoRui, '2 Caixa de Tomate italiano');
  await ir(dono, PRECOS_DA_COMPRA);
  await dono.getByLabel(/^Preço em R\$ de Tomate/).fill('40,5');
  await dono.getByLabel(/^Preço em R\$ de Rúcula/).fill('1,25');
  await botao(dono, 'Salvar preços').tap();
  await naPergunta(dono, 'Salvar').tap();
  await expect(dono.getByText('2 preços salvos.')).toBeVisible();

  // A cliente pede para outro dia; a rúcula ainda não tem preço de venda.
  const ana = await novaPessoa('Ana');
  const { page: cliente } = await celular(browser, ana);
  await ir(cliente, CATALOGO);
  await montar(cliente, 3);
  await mais(cliente, 'Rúcula, Molho').tap();
  await campo(cliente, 'Rúcula, Molho').fill('5');
  await revisar(cliente);
  await estaNaTela(cliente, 'cliente', REVISAR);
  await enviar(cliente).tap();
  await expect(cliente).toHaveURL((url) => [PEDIDO[1], '/cliente/pedidos/'].includes(url.pathname));
  await ir(cliente, ['Pedidos', '/cliente/pedidos/']);
  await tocar(cliente, principal(cliente).getByRole('link').first());
  await contem(cliente, 'Preço a confirmar');

  // O dono põe o preço que falta e emite para hoje.
  await ir(dono, mais_('Preços do dia'));
  await dono.getByLabel('Preço em R$ de Rúcula, Molho', { exact: true }).fill('2,5');
  await botao(dono, 'Salvar preços').tap();
  await naPergunta(dono, 'Salvar').tap();
  await expect(dono.getByText(/1 item recebeu preço/)).toBeVisible();
  const [{ numero, id: notaId }] = await sql("select lpad(numero::text, 4, '0') as numero, id from notas where cliente_id = $1", [ana.clienteId]);
  await ir(dono, ['Pedidos', '/equipe/pedidos/']);
  await tocar(dono, link(dono, `Emitir nota ${numero}`));
  await estaNaTela(dono, 'admin', EMITIR);
  await dono.getByLabel('Data da entrega').fill(await tudo.diaDaqui(0));
  await botao(dono, 'Emitir nota').tap();
  await estaNaTela(dono, 'admin', ['Pedidos', '/equipe/pedidos/']);

  // Rota, entrega com foto e uma parte do dinheiro.
  await ir(campoDoRui, SAIR);
  await campoDoRui.getByRole('checkbox', { name: 'Loja de Ana', exact: true }).check();
  await botao(campoDoRui, 'Sair com 1 nota').tap();
  await expect(campoDoRui.getByText('1 nota saiu para a rota.')).toBeVisible();
  await tocar(campoDoRui, principal(campoDoRui).getByRole('link').filter({ hasText: 'Loja de Ana' }));
  await estaNaTela(campoDoRui, 'funcionario', ENTREGA);
  await contem(campoDoRui, `Total ${reais(NOTA)}`);
  await campoDoRui.getByLabel('Foto da entrega').and(campoDoRui.locator('input')).setInputFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await desenhar(campoDoRui, { largura: 1200, altura: 900 }) });
  await botao(campoDoRui, 'Entregar').tap();
  await esperarFila(campoDoRui);
  await ir(campoDoRui, mais_('Receber'));
  await tocar(campoDoRui, link(campoDoRui, /Loja de Ana/));
  await expect(campoDoRui.getByRole('checkbox')).toBeChecked();
  await campoDoRui.getByLabel('Valor recebido, em R$').fill('100');
  await campoDoRui.getByRole('radio', { name: 'Dinheiro' }).check();
  await botao(campoDoRui, 'Lançar pagamento').tap();
  await naPergunta(campoDoRui, 'Lançar').tap();
  await estaNaTela(campoDoRui, 'funcionario', mais_('Receber'));

  // Na pedra: o funcionário com itens, o dono só com o total.
  await ir(campoDoRui, VENDA_NA_PEDRA);
  await opcao(campoDoRui, 'Com itens').tap();
  await link(campoDoRui, /Adicionar produto/).tap();
  await estaNaTela(campoDoRui, 'funcionario', ADICIONAR);
  await escolherProduto(campoDoRui, CAIXA);
  await campo(campoDoRui, CAIXA).fill('2');
  await campoDoRui.getByLabel('Preço de 1 Caixa, em R$').fill('80');
  await botao(campoDoRui, 'Adicionar').tap();
  await campoDoRui.getByLabel('Pix, em R$').fill('60');
  await botao(campoDoRui, 'Dinheiro: pôr o que falta').tap();
  await botao(campoDoRui, 'Salvar').tap();
  await esperarFila(campoDoRui);
  await ir(dono, VENDA_NA_PEDRA);
  await dono.getByLabel('Total da venda, em R$').fill('50');
  await botao(dono, 'Cartão: pôr o que falta').tap();
  await botao(dono, 'Salvar').tap();
  await esperarFila(dono);

  // Uma despesa paga, outra a pagar, e parte do que se deve ao fornecedor.
  for (const [valor, categoria, pago] of [['80', 'Combustível', true], ['30', 'Taxas do Ceasa', false]]) {
    await ir(dono, financeiro('Lançar'));
    await opcao(dono, 'Despesa').tap();
    await dono.getByLabel('Valor, em R$').fill(valor);
    await dono.getByLabel('Categoria').selectOption(categoria);
    await opcao(dono, pago ? 'Sim' : 'Não').tap();
    if (pago) await opcao(dono, 'Pix').tap();
    await botao(dono, 'Lançar').tap();
    await naPergunta(dono, 'Lançar').tap();
    await estaNaTela(dono, 'admin', financeiro('Lançamentos'));
  }
  await dono.goto(conta);
  await tocar(dono, link(dono, 'Lançar pagamento'));
  await estaNaTela(dono, 'admin', PAGAR);
  await dono.getByLabel('Valor pago, em R$').fill('200');
  await opcao(dono, 'Pix').tap();
  await botao(dono, 'Lançar pagamento').tap();
  await naPergunta(dono, 'Lançar').tap();
  await estaNaTela(dono, 'admin', CONTA);

  // O fim do dia.
  await contem(dono, `Falta pagar ${reais(COMPRA - PAGO)}`);
  await ir(dono, FINANCEIRO);
  await contem(
    dono, `Prejuízo −${reais(COMPRA + DESPESAS - NOTA - PEDRA)}`, `Notas entregues ${reais(NOTA)}`, `Vendas na pedra ${reais(PEDRA)}`, `Compras da coleta ${reais(COMPRA)}`, `Despesas ${reais(DESPESAS)}`,
    `Entrou ${reais(RECEBIDO + PEDRA)}`, `Saiu ${reais(8000 + PAGO)}`, `Movimento ${reais(RECEBIDO + PEDRA - 8000 - PAGO)}`,
    `A receber ${reais(NOTA - RECEBIDO)}`, `A pagar ${reais(3000 + COMPRA - PAGO)}`
  );
  await ir(dono, financeiro('A receber'));
  await contem(dono, 'Loja de Ana', reais(NOTA - RECEBIDO));
  await ir(dono, financeiro('A pagar'));
  await contem(dono, `Total a pagar ${reais(3000 + COMPRA - PAGO)}`, reais(3000), reais(COMPRA - PAGO));
  await ir(dono, financeiro('Recebido por pessoa'));
  const pessoa = (nome) => principal(dono).getByRole('listitem').filter({ hasText: nome });
  await expect(pessoa('Rui')).toContainText(/Pix\s*R\$\s60,00\s*Dinheiro\s*R\$\s200,00/);
  await expect(pessoa('Tio do Teste')).toContainText(/Cartão\s*R\$\s50,00/);
  await ir(dono, financeiro('Mais vendidos'));
  await expect(principal(dono).getByRole('listitem')).toHaveText([/1\. Tomate italiano, Caixa \(20 kg\)\s*5\s*R\$\s385,00/, /2\. Rúcula, Molho\s*5\s*R\$\s12,50/]);
  await contem(dono, 'R$ 50,00, ficam fora.');
  await ir(dono, mais_('Estoque'));
  // 2 contadas + 8 coletadas − 3 da nota − 2 da pedra.
  await contem(dono, 'No galpão: 5', 'A chegar: 2');

  const { page: doVitor } = await celular(browser, rui);
  await doVitor.context().clearCookies();
  await criarSenha(doVitor, servidor.url, caminho);
  await estaDentro(doVitor, { papel: 'fornecedor' });
  await contem(doVitor, `A receber ${reais(COMPRA - PAGO)}`, `Entregue ${reais(COMPRA)}`, `Recebido ${reais(PAGO)}`, '8 x R$ 40,50 R$ 324,00', '12 x R$ 1,25 R$ 15,00');
  expect(await texto(doVitor)).not.toMatch(/Rui|Ana|75,00|80,00|237,50/);
  await ir(cliente, ['Nota', '/cliente/notas/ver/'], `?id=${notaId}`);
  await contem(cliente, 'Parcial', reais(NOTA), `Falta ${reais(NOTA - RECEBIDO)}`, 'R$ 100,00, dinheiro');
  await expect(botao(cliente, /^Foto da entrega/)).toBeVisible();
  expect(await texto(cliente)).not.toMatch(/Rui|Tio|40,50|Sítio/);
});

// Uma pessoa de um fornecedor, com uma compra que só ele tem.
async function fornecedor(nome, horta, quantidade, preco) {
  const pessoa = await contas.convidar(nome, 'fornecedor');
  await sql('update fornecedores set nome = $2 where id = $1', [pessoa.fornecedorId, horta]);
  await contas.criarPelaApi(servidor.url, pessoa);
  const id = await gravar(rui, { quantidade, fornecedor: horta });
  await sql('insert into coleta_precos (coleta_id, preco_unitario, definido_por) select $1, $2, id from perfis where telefone = $3', [id, preco, contas.admin.telefone]);
  return pessoa;
}

test('fila do funcionário sem internet: o fornecedor entra no mesmo celular, não vê nem envia; o funcionário volta, e ela vai', async ({ browser }) => {
  test.setTimeout(120_000);
  const vera = await fornecedor('Vera', 'Horta da Vera', 4, 10);
  const { page, context } = await celular(browser, rui);
  await ir(page, COLETA);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('opcoes-da-coleta'))).not.toBeNull();
  await esperarApp(page);
  await context.setOffline(true);
  await ir(page, LANCAR);
  await escolherProduto(page, CAIXA);
  await campo(page, CAIXA).fill('777');
  await escolherFornecedor(page, 'João');
  await lancar(page).tap();
  await estaNaTela(page, 'funcionario', COLETA);
  await ir(page, VENDA_NA_PEDRA);
  await page.getByLabel('Pix, em R$').fill('888');
  await botao(page, 'Salvar e nova venda').tap();
  await esperarFila(page, 2);

  // Sair precisa de internet: ela volta, mas tão fraca que os envios não passam.
  const envios = () => servidor.pedidos.filter(({ metodo, url }) => metodo === 'POST' && /lancamentos|pedra/.test(url)).length;
  servidor.antes = (req, res) => req.method === 'POST' && /lancamentos|pedra/.test(req.url) && Boolean(res.destroy());
  await context.setOffline(false);
  await sair(page, rui, { naoEnviados: 2 });
  await page.waitForTimeout(500);
  servidor.antes = null;
  const antes = envios();
  const vistos = await anotarQuadros(context);
  await entrar(page, vera.telefone);
  await estaNaTela(page, 'fornecedor', MINHAS);
  await contem(page, 'Horta da Vera', 'A receber R$ 40,00');
  for (const tela of [ENVIOS, COLETA, VENDA_NA_PEDRA, MINHAS]) {
    await ir(page, tela);
    await estaNaTela(page, 'fornecedor', MINHAS);
    await page.waitForTimeout(700);
  }
  // `sair` confere o texto inteiro de Conta: sem aviso de pendência.
  await sair(page, vera);
  expect(vistos.length).toBeGreaterThan(3);
  expect(vistos.filter((t) => /777|888|Rui|aguardando envio|ainda não fo/i.test(semIds(t)))).toEqual([]);
  expect(envios() - antes).toBe(0);
  expect(await naFila(page)).toHaveLength(2);

  await entrar(page, rui.telefone);
  await estaDentro(page, rui);
  await esperarFila(page, 0, 30_000);
  expect(await sql('select k.quantidade::int as qtd, p.nome as por from coletas k join perfis p on p.id = k.lancado_por where k.quantidade = 777')).toEqual([{ qtd: 777, por: 'Rui' }]);
  expect(await sql('select v.valor_total::int as total, p.nome as por from vendas_pedra v join perfis p on p.id = v.vendido_por where v.valor_total = 888')).toEqual([{ total: 888, por: 'Rui' }]);
});

test('dois fornecedores no mesmo aparelho: saindo, pelo link, em outra aba e no botão voltar, nenhum quadro mostra o anterior', async ({ browser }) => {
  test.setTimeout(120_000);
  const [bruno, celia] = [await fornecedor('Bruno', 'Horta do Bruno', 611, 10), await fornecedor('Célia', 'Horta da Célia', 722, 10)];
  const { page, context } = await celular(browser, bruno);
  const vistos = await anotarQuadros(context);
  const nadaDe = (outro) => {
    const regras = { Bruno: /Bruno|611|6\.110/, Célia: /Célia|722|7\.220/ };
    expect(vistos.length).toBeGreaterThan(0);
    expect(vistos.filter((t) => regras[outro].test(semIds(t)))).toEqual([]);
  };
  await ir(page, MINHAS);
  await contem(page, 'Horta do Bruno', 'A receber R$ 6.110,00');
  await esperarApp(page);
  const guardado = () => page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(semIds(await guardado())).not.toMatch(/611|Horta/);

  // Saindo e entrando, e voltando no histórico.
  await sair(page, bruno);
  vistos.length = 0;
  await entrar(page, celia.telefone);
  await contem(page, 'Horta da Célia', 'A receber R$ 7.220,00');
  for (let i = 0; i < 3; i += 1) {
    await page.goBack({ timeout: 5000 }).catch(() => {});
    if (page.url().startsWith(servidor.url)) await page.waitForTimeout(300);
  }
  await ir(page, MINHAS);
  await contem(page, 'Horta da Célia');
  nadaDe('Bruno');

  // Sem sair: outra aba aberta na conta dela, e uma resposta dela que só chega depois da troca.
  const outra = await context.newPage();
  await outra.goto(servidor.url + MINHAS[1]);
  await contem(outra, 'Horta da Célia');
  await abrirConta(page, celia);
  const novoLink = await contas.novoLink(bruno);
  await page.goto(servidor.url + novoLink);
  await page.getByLabel(/^(Nova senha|Senha)$/).fill('feira de sábado');
  let presas = 0;
  await outra.route('**/api/minhas-entregas**', async (route) => {
    if (presas > 0) return route.continue();
    presas += 1;
    const resposta = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return route.fulfill({ response: resposta }).catch(() => {});
  });
  await outra.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  await expect.poll(() => presas).toBe(1);
  vistos.length = 0;
  await botao(page, 'Salvar e entrar').tap();
  await contem(page, 'Horta do Bruno', 'A receber R$ 6.110,00');
  await contem(outra, 'Horta do Bruno');
  await page.waitForTimeout(1600);
  await contem(outra, 'Horta do Bruno');
  await page.goBack({ waitUntil: 'commit' });
  await abrirConta(page, bruno);
  // Sem internet, só quem entrou por último, sem dinheiro guardado de ninguém.
  await context.setOffline(true);
  await ir(outra, MINHAS);
  await expect(outra.getByText('Sem conexão com o sistema. Confira sua internet.').first()).toBeVisible();
  await context.setOffline(false);
  nadaDe('Célia');
});
