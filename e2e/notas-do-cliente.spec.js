// Etapa 2.5: o histórico do cliente no celular, com banco de verdade: cada passo da nota até o estorno, os filtros, as mais antigas e a troca de conta.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { sair, voltarParaFrente } = require('./contas');
const { principal, conferir, abrirLoja, LONGO } = require('./loja');
const { desenhar } = require('./fotos');
const { estaNaTela } = require('./telas');

const NOTAS = ['Notas', '/cliente/notas/'];
const NOTA = ['Nota', '/cliente/notas/ver/'];
let loja;
let contas, servidor, sql, vinculo, novaPessoa;
let rui;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, vinculo, novaPessoa } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  rui = await contas.convidar('Rui Entregador', 'funcionario');
  await contas.criarPelaApi(servidor.url, rui);
});
const outros = [];
test.afterEach(() => Promise.all(outros.splice(0).map((c) => c.close())));
test.afterAll(() => loja?.fechar());

async function celular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
// A API pelo aparelho de quem está dentro.
async function chamar({ context }, metodo, caminho, data, headers = {}) {
  const res = await context.request.fetch(`${servidor.url}/api${caminho}`, { method: metodo, data, headers: { Origin: servidor.url, ...headers } });
  expect([caminho, res.status() < 300, res.ok() ? '' : await res.text()]).toEqual([caminho, true, '']);
  return (await res.json()).data;
}
// Uma nota com um pedido de uma caixa.
async function nota(pessoa, { reais = 100, dia = -1, status = 'entregue', nome = 'Tomate italiano' } = {}) {
  const entregue = status === 'entregue';
  const [{ id, numero }] = await sql(
    `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_em, entregue_por, endereco_entregue)
     select $1, e.id, (now() at time zone 'America/Sao_Paulo')::date + $2::int, $3::status_nota, case when $4 then now() end, case when $4 then p.id end, case when $4 then e.descricao end
     from enderecos e, perfis p where e.cliente_id = $1 and p.telefone = $5 limit 1 returning id, numero::int`,
    [pessoa.clienteId, dia, status, entregue, rui.telefone]
  );
  const pedido = randomUUID();
  await sql('insert into pedidos (id, nota_id, criado_por) select $1, $2, id from perfis where telefone = $3', [pedido, id, pessoa.telefone]);
  await sql("insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario) values ($1, $2, $3, 'Caixa', 1, 1, $4)", [pedido, await vinculo('Tomate italiano', 'Caixa'), nome, reais]);
  return { id, pedido, nome: `Nota ${String(numero).padStart(4, '0')}` };
}
const cartao = (page, nome) => principal(page).getByRole('link', { name: new RegExp(`^${nome}`) });
const cartoes = (page) => principal(page).getByRole('link', { name: /^Nota \d/ });
const mostrar = (page, opcao) => page.getByLabel('Mostrar').selectOption({ label: opcao });

test('do pedido ao estorno: o cliente vê cada passo, sem o nome de ninguém da equipe', async ({ browser }) => {
  test.slow();
  const ana = await novaPessoa('Ana');
  const [cliente, admin, funcionario] = [await celular(browser, ana), await celular(browser, contas.admin), await celular(browser, rui)];
  const { datas, enderecos } = await chamar(cliente, 'GET', '/opcoes-de-entrega');
  const { pedido } = await chamar(cliente, 'POST', '/pedidos', {
    id: randomUUID(), dataEntrega: datas[0].data, enderecoId: enderecos[0].id, itens: [{ produtoUnidadeId: await vinculo('Tomate italiano', 'Caixa'), quantidade: 3, precoCentavos: 7500 }],
  });
  const { page } = cliente;
  await page.goto(servidor.url + NOTAS[1]);
  await expect(principal(page)).toContainText('Você ainda não tem nota.');
  await conferir(page, 'Notas, vazia');

  const [{ id }] = await sql('select nota_id as id from pedidos where id = $1', [pedido.id]);
  const [{ item }] = await sql('select id as item from pedido_itens where pedido_id = $1', [pedido.id]);
  await chamar(admin, 'PUT', `/notas/itens/${item}`, { quantidade: 2, quantidadeVista: 3, precoVistoCentavos: 7500, motivo: 'Faltou na lavoura' });
  await chamar(admin, 'POST', `/notas/${id}/confirmar`, { marca: (await chamar(admin, 'GET', `/notas/${id}`)).nota.marca });
  // A entrega pode ser de um dia que o funcionário ainda não alcança.
  await sql("update notas set data_entrega = (now() at time zone 'America/Sao_Paulo')::date where id = $1", [id]);
  const aberta = (await chamar(funcionario, 'GET', `/entregas/${id}`)).nota;
  const [{ quem }] = await sql('select id as quem from perfis where telefone = $1', [rui.telefone]);
  await chamar(
    funcionario, 'PUT', `/entregas/${id}/fotos/${randomUUID()}?${new URLSearchParams({ marca: aberta.marca, pessoaId: quem, haSegundos: '0' })}`,
    await desenhar(page, { largura: 800, altura: 600 }), { 'Content-Type': 'image/jpeg' }
  );
  const pagamento = randomUUID();
  await chamar(funcionario, 'POST', '/pagamentos', { id: pagamento, clienteId: ana.clienteId, valorCentavos: 11000, metodo: 'pix', notas: [{ id, saldoVistoCentavos: 15000 }] });

  // Do Início até a nota.
  await page.goto(`${servidor.url}/cliente/inicio/`);
  await expect(page.getByRole('region', { name: 'Pagamentos' })).toContainText(/Em aberto R\$\s40,00/);
  await conferir(page, 'Início');
  await page.getByRole('link', { name: 'Ver notas' }).tap();
  await estaNaTela(page, 'cliente', NOTAS);
  await expect(cartoes(page)).toHaveText([/Total R\$\s150,00\s*Falta R\$\s40,00\s*Parcial/]);
  await expect(principal(page)).toContainText('Controle interno, sem valor fiscal');
  await conferir(page, 'Notas');
  await cartoes(page).tap();
  await estaNaTela(page, 'cliente', NOTA);
  for (const texto of ['Você pediu 3. Ficou 2.', 'De 3 para 2. Motivo: Faltou na lavoura.', /Pagamentos\s*R\$\s110,00, Pix, \d\d\/\d\d/, /Entregue em \d\d\/\d\d, \d\d:\d\d/, 'Controle interno, sem valor fiscal']) await expect(principal(page)).toContainText(texto);
  await expect(page.getByRole('button', { name: /^Foto da entrega/ })).toBeVisible();
  await expect(principal(page)).not.toContainText(/Rui|Tio/);
  await conferir(page, 'Nota');

  const { aplicacoes } = (await chamar(admin, 'GET', `/pagamentos/${pagamento}`)).pagamento;
  await chamar(admin, 'POST', `/pagamentos/${pagamento}/estornar`, { motivo: 'O dinheiro não caiu', aplicacoesVistas: aplicacoes.map((a) => a.id) });
  await voltarParaFrente(page);
  await expect(principal(page)).toContainText(/Estornado em \d\d\/\d\d\. Motivo: O dinheiro não caiu\./);
  await expect(principal(page)).toContainText(/^Pendente/);
  await expect(principal(page)).toContainText(/Falta\s*R\$\s150,00/);

  // Do pedido entregue também se chega à nota.
  await page.goto(`${servidor.url}/cliente/pedidos/ver/?id=${pedido.id}`);
  await page.getByRole('link', { name: 'Ver a nota' }).tap();
  await estaNaTela(page, 'cliente', NOTA);
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'cliente', NOTAS);

  // Outra pessoa, no mesmo aparelho: nada da nota anterior, nem pelo endereço.
  await sair(page, ana);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/Rua das Flores|15000|Nota/);
  const bia = await novaPessoa('Bia');
  await contas.entrarPelaApi(cliente.context, servidor.url, bia);
  await page.goto(`${servidor.url}${NOTA[1]}?id=${id}`);
  await expect(principal(page)).toHaveText('Nota não encontrada.Ver notas');
  await page.getByRole('link', { name: 'Ver notas' }).tap();
  await expect(principal(page)).toContainText('Você ainda não tem nota.');
});

test('filtros, valores e nomes grandes cabem em 360 px', async ({ browser }) => {
  const caio = await novaPessoa('Caio', { ruas: [`Rua ${LONGO} ${LONGO}, 10`] });
  const grande = await nota(caio, { reais: 999999.99, nome: `${LONGO} ${LONGO}` });
  const { page } = await celular(browser, caio);
  await page.goto(servidor.url + NOTAS[1]);
  await expect(cartao(page, grande.nome)).toContainText(/Falta R\$\s999\.999,99/);
  await conferir(page, 'Notas');
  for (const [opcao, vazia] of [['Parciais', 'Nenhuma nota parcial.'], ['Pagas', 'Nenhuma nota paga.']]) {
    await mostrar(page, opcao);
    await expect(principal(page)).toContainText(vazia);
  }
  await mostrar(page, 'Pendentes');
  await cartao(page, grande.nome).tap();
  await estaNaTela(page, 'cliente', NOTA);
  await expect(principal(page)).toContainText('Nenhum pagamento ainda.');
  await conferir(page, 'Nota');
  // O filtro continua ao voltar.
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await expect(page.getByLabel('Mostrar')).toHaveValue('pendente');
});

test('"Ver mais antigas" não move o que está à vista; nota que entra em cima no meio do toque não abre a errada', async ({ browser }) => {
  const dora = await novaPessoa('Dora');
  const criadas = [];
  for (let i = 0; i < 53; i += 1) criadas.push(await nota(dora, { dia: -1 - i }));
  const { page } = await celular(browser, dora);
  await page.goto(servidor.url + NOTAS[1]);
  await expect(cartoes(page)).toHaveCount(50);
  // Sem a correção de rolagem do Chrome, que o iPhone não tem.
  await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
  const ultima = cartao(page, criadas[49].nome);
  const mais = page.getByRole('button', { name: 'Ver mais antigas' });
  await mais.scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  const antes = (await ultima.boundingBox()).y;
  await mais.tap();
  await expect(cartoes(page)).toHaveCount(53);
  expect(Math.abs((await ultima.boundingBox()).y - antes)).toBeLessThan(1);
  await expect(mais).toHaveCount(0);

  const alvo = cartao(page, criadas[1].nome);
  await alvo.scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  const { x, y, width, height } = await alvo.boundingBox();
  const nova = await nota(dora, { dia: 0 });
  await voltarParaFrente(page);
  await expect(cartao(page, nova.nome)).toHaveCount(1);
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await page.waitForTimeout(900);
  await estaNaTela(page, 'cliente', NOTAS);
  await alvo.tap();
  await estaNaTela(page, 'cliente', NOTA);
  await expect(principal(page)).toContainText(criadas[1].nome);
});
