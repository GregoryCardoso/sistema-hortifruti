// Fatia 1.6, critério 15 e o que ele pede nas telas: Notas, Nota, Editar item e Cancelar nota no celular do admin, e o efeito no do cliente, com banco de verdade.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { TEXTOS, esperarApp } = require('./helpers');
const { estaFora, voltarParaFrente } = require('./contas');
const { REVISAR, PEDIDO, EMITIR, LONGO, principal, alerta, campo, enviar, revisar, conferir, abrirLoja, irEmitir } = require('./loja');
const { estaNaTela, item, titulo } = require('./telas');

const PEDIDOS = ['Pedidos', '/equipe/pedidos/'];
const NOTAS = ['Notas', '/equipe/notas/'];
const NOTA = ['Nota', '/equipe/notas/ver/'];
const EDITAR = ['Editar item', '/equipe/notas/item/'];
const CANCELAR = ['Cancelar nota', '/equipe/notas/cancelar/'];
const ALTERAR = ['Alterar pedido', '/cliente/pedidos/alterar/'];
const INICIO = ['Início', '/cliente/inicio/'];
const CAIXA = 'Tomate italiano, Caixa';
const KG = 'Tomate italiano, Kg';
const MOLHO = 'Rúcula, Molho';
const ITEM_MUDOU = 'Este item mudou depois que você abriu. Veja como ficou antes de salvar.';
const NOTA_MUDOU = 'Esta nota mudou depois que você abriu. Veja como ficou antes de continuar.';

let loja;
let contas, servidor, sql, criarProduto, vinculo, novaPessoa, abrir;
let segundoAdmin;
test.beforeAll(async () => {
  loja = await abrirLoja();
  ({ contas, servidor, sql, criarProduto, vinculo, novaPessoa, abrir } = loja);
  await contas.criarPelaApi(servidor.url, { caminho: await contas.novoLinkDoAdmin() });
  segundoAdmin = await contas.convidar('Segundo admin', 'admin');
  await contas.criarPelaApi(servidor.url, segundoAdmin);
});
const outros = [];
test.afterEach(async ({ context }) => {
  await Promise.all([context, ...outros.splice(0)].map((c) => c.close()));
  servidor.antes = null;
});
test.afterAll(() => loja?.fechar());

async function outroCelular(browser, pessoa) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  outros.push(context);
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  return { context, page: await context.newPage() };
}
const mandar = (context, metodo, caminho, data) => context.request[metodo](`${servidor.url}/api${caminho}`, { headers: { Origin: servidor.url }, data });
const ler = async (context, caminho) => (await (await context.request.get(`${servidor.url}/api${caminho}`)).json()).data;
// Pedido pronto, com o cookie de quem entrou. A quarta data: o horário limite não chega no meio do teste.
async function pedirPelaApi(context, quantidades = { [CAIXA]: 4 }, { dia = 3, ...resto } = {}) {
  const { datas, enderecos } = await ler(context, '/opcoes-de-entrega');
  const { produtos } = await ler(context, '/catalogo');
  const precos = new Map(produtos.flatMap((p) => p.unidades.map((u) => [u.produtoUnidadeId, u.precoCentavos])));
  const itens = [];
  for (const [nome, quantidade] of Object.entries(quantidades)) {
    const produtoUnidadeId = await vinculo(...nome.split(', '));
    const precoCentavos = precos.get(produtoUnidadeId);
    itens.push({ produtoUnidadeId, quantidade, ...(precoCentavos !== null && { precoCentavos }) });
  }
  const res = await mandar(context, 'post', '/pedidos', { id: randomUUID(), dataEntrega: datas[dia].data, enderecoId: enderecos[0].id, itens, ...resto });
  expect(res.status()).toBe(201);
  return (await res.json()).data.pedido;
}
// Um cliente com um pedido, sem usar a tela. Devolve também o id da nota.
async function clienteComPedido(browser, nome, quantidades, opcoes) {
  const pessoa = await novaPessoa(nome);
  const celular = await outroCelular(browser, pessoa);
  const pedido = await pedirPelaApi(celular.context, quantidades, opcoes);
  return { ...celular, pessoa, pedido, notaId: await notaDe(pedido) };
}
const notaDe = async ({ id }) => (await sql('select nota_id from pedidos where id = $1', [id]))[0].nota_id;
const daApi = async (context, { id }) => (await ler(context, `/pedidos/${id}`)).pedido;
const naApi = async (admin, id) => (await ler(admin, `/notas/${id}`)).nota;
const acharItem = (nota, nome) => nota.pedidos.flatMap((p) => p.itens).find((i) => `${i.nome}, ${i.unidade}` === nome);
async function editarPelaApi(admin, notaId, nome, dados) {
  const visto = acharItem(await naApi(admin, notaId), nome);
  const res = await mandar(admin, 'put', `/notas/itens/${visto.id}`, {
    quantidade: visto.quantidade, quantidadeVista: visto.quantidade, ...(visto.precoCentavos !== null && { precoVistoCentavos: visto.precoCentavos }), motivo: 'Faltou na lavoura', ...dados,
  });
  expect([res.status(), (await res.json()).error]).toEqual([200, undefined]);
}
async function agirPelaApi(admin, notaId, acao, dados = {}) {
  const { marca } = await naApi(admin, notaId);
  const res = await mandar(admin, 'post', `/notas/${notaId}/${acao}`, acao === 'reabrir' ? {} : { marca, ...dados });
  expect([res.status(), (await res.json()).error]).toEqual([200, undefined]);
}
const statusDe = async (id) => (await sql('select status from notas where id = $1', [id]))[0].status;
const edicoesDe = async (id) => (await sql('select qtd_antes::float as de, qtd_depois::float as para, motivo from nota_edicoes where nota_id = $1 order by editado_em, id', [id])).map((e) => [e.de, e.para, e.motivo]);
const passosDe = async (id) => (await sql('select status_depois from nota_historico where nota_id = $1 order by feito_em, id', [id])).map((h) => h.status_depois);
const enviados = (metodo, fim) => servidor.pedidos.filter((p) => p.metodo === metodo && p.url.includes(fim)).length;
// As próximas respostas a esse endereço se perdem, com o servidor já tendo gravado.
function perderResposta(metodo, trecho) {
  servidor.antes = (req, res) => {
    if (req.method === metodo && req.url.includes(trecho)) res.end = () => res.destroy();
    return false;
  };
}

const botao = (page, name) => page.getByRole('button', { name, exact: true });
const linkEmitir = (page) => page.getByRole('link', { name: 'Emitir nota', exact: true });
const pergunta = (page) => page.getByRole('dialog');
const motivo = (page) => page.getByLabel('Motivo');
const precoDoItem = (page) => page.getByLabel(/^Preço de 1 /);
const cartaoDe = (page, texto) => principal(page).getByRole('link').filter({ hasText: texto });
// A linha começa com o nome e a unidade, sem espaço entre os dois. Só "Kg" acharia também o "20 kg" da caixa.
const linha = (page, nome) => principal(page).getByRole('listitem').filter({ hasText: new RegExp(`^${nome.replace(', ', '')}`) });
const duasVezes = (alvo) => alvo.evaluate((b) => [b.click(), b.click()]);

async function abrirNota(page, id) {
  await page.goto(`${servidor.url}${NOTA[1]}?id=${id}`);
  await estaNaTela(page, 'admin', NOTA);
  await expect(principal(page)).toContainText('Controle interno, sem valor fiscal');
}
async function irEditar(page, nome) {
  await page.getByRole('link', { name: `Editar item: ${nome}`, exact: true }).tap();
  await estaNaTela(page, 'admin', EDITAR);
  await expect(botao(page, 'Salvar')).toBeVisible();
}
async function irCancelar(page) {
  await page.getByRole('link', { name: 'Cancelar nota', exact: true }).tap();
  await estaNaTela(page, 'admin', CANCELAR);
  await expect(botao(page, 'Cancelar nota')).toBeVisible();
}
async function voltouParaNota(page, aviso) {
  await estaNaTela(page, 'admin', NOTA);
  await expect(page.getByText(aviso, { exact: true })).toBeVisible();
}
async function verPedido(page, { id }) {
  await page.goto(`${servidor.url}${PEDIDO[1]}?id=${id}`);
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(principal(page)).toContainText('Controle interno');
}
// Com a pergunta aberta, só ela responde ao toque. Tamanhos normais e, depois, a letra a 200%.
async function conferirPergunta(page, onde) {
  for (const letra of ['', '200%']) {
    await page.evaluate((tamanho) => (document.documentElement.style.fontSize = tamanho), letra);
    const problemas = () =>
      pergunta(page).evaluate((d) => {
        const caixa = d.getBoundingClientRect();
        const achados = [];
        if (d.scrollWidth > d.clientWidth || caixa.left < 0 || caixa.right > innerWidth || document.documentElement.scrollWidth > innerWidth) achados.push('não cabe na largura');
        if (caixa.top < -1 || caixa.bottom > innerHeight + 1) achados.push('passa da altura da tela');
        for (const el of d.querySelectorAll('*')) if (parseFloat(getComputedStyle(el).fontSize) < 16) achados.push(`letra pequena: ${el.innerText}`);
        for (const b of d.querySelectorAll('button')) {
          b.scrollIntoView({ block: 'nearest' });
          const { width, height, top, bottom } = b.getBoundingClientRect();
          if (width < 48 || height < 48 || top < -1 || bottom > innerHeight + 1) achados.push(`botão: ${b.innerText}`);
        }
        return achados;
      });
    await expect.poll(problemas, `${onde} ${letra}`).toEqual([]);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
}

test('15: cliente pede; admin reduz, remove, põe preço e confirma; cliente vê; reabre, cliente diminui, confirma; outra nota é cancelada e pedido novo cria outra', async ({ page, context, browser }) => {
  const ana = await novaPessoa('Ana');
  await abrir(page, context, ana);
  await campo(page, CAIXA).fill('4');
  await campo(page, KG).fill('2,5');
  await campo(page, MOLHO).fill('3');
  await revisar(page);
  await page.getByLabel('Data da entrega').selectOption({ index: 3 });
  await enviar(page).tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  const id = new URL(page.url()).searchParams.get('id');
  const notaId = await notaDe({ id });

  const { page: admin, context: doAdmin } = await outroCelular(browser, contas.admin);
  await admin.goto(servidor.url);
  await item(admin, 'Notas').tap();
  await estaNaTela(admin, 'admin', NOTAS);
  await expect(admin.getByLabel('Situação')).toHaveValue('todas');
  await expect(cartaoDe(admin, 'Loja de Ana')).toHaveText(/^Loja de AnaNota \d{4,}Entrega .+, \d\d\/\d\dRua das Flores, 10Total até agora R\$\s311,25Aberta1 pendência$/);
  await conferir(admin, 'notas');
  await cartaoDe(admin, 'Loja de Ana').tap();
  await estaNaTela(admin, 'admin', NOTA);
  await expect(principal(admin)).toContainText('Para emitir, falta resolver ou pôr preço em 1 item.');
  await expect(linkEmitir(admin)).toHaveCount(0);
  await conferir(admin, 'nota com pendência');

  await irEditar(admin, CAIXA);
  await expect(principal(admin)).toContainText('Pedido: 4');
  const menos = botao(admin, `Diminuir ${CAIXA}`);
  await menos.tap();
  await menos.tap();
  await expect(campo(admin, CAIXA)).toHaveValue('2');
  await expect(principal(admin)).toContainText('Total do item: R$ 150,00');
  await motivo(admin).fill('Faltou na lavoura');
  await conferir(admin, 'editar item');
  await duasVezes(botao(admin, 'Salvar'));
  await voltouParaNota(admin, 'Item salvo.');
  await expect(linha(admin, CAIXA)).toContainText(/Pedido: 4\. Ficou: 2\.De 4 para 2\. Motivo: Faltou na lavoura\. Tio do Teste, \d\d\/\d\d, \d\d:\d\d/);

  await irEditar(admin, KG);
  await botao(admin, 'Remover item').tap();
  await expect(principal(admin)).toContainText('Este item vai sair da entrega e aparecer como removido.');
  await expect(botao(admin, 'Remover item')).toHaveCount(0);
  await motivo(admin).fill('Estragou no caminho');
  await conferir(admin, 'editar item, removendo');
  await botao(admin, 'Salvar').tap();
  await voltouParaNota(admin, 'Item salvo.');
  await expect(linha(admin, KG)).toContainText('RemovidoPedido: 2,5.');

  await irEditar(admin, MOLHO);
  await expect(principal(admin)).toContainText('Total do item: sem preço');
  await precoDoItem(admin).fill('3,5');
  await motivo(admin).fill('Preço combinado');
  await botao(admin, 'Salvar').tap();
  await voltouParaNota(admin, 'Item salvo.');
  await expect(principal(admin)).toContainText('Total R$ 160,50');
  await conferir(admin, 'nota editada');
  expect(enviados('PUT', '/api/notas/itens/')).toBe(3);
  expect(await edicoesDe(notaId)).toEqual([[4, 2, 'Faltou na lavoura'], [2.5, 0, 'Estragou no caminho'], [3, 3, 'Preço combinado']]);

  await irEmitir(admin);
  await expect(principal(admin)).toContainText(/Total\s*R\$\s160,50\s*Depois de emitir, o cliente não muda mais o pedido\./);
  await conferir(admin, 'emitir nota');
  await duasVezes(botao(admin, 'Emitir nota'));
  await estaNaTela(admin, 'admin', PEDIDOS);
  await expect(admin.getByText(/^Nota \d{4,} emitida para .+, \d\d\/\d\d\.$/)).toBeVisible();
  await item(admin, 'Notas').tap();
  await estaNaTela(admin, 'admin', NOTAS);
  await expect(cartaoDe(admin, 'Loja de Ana')).toHaveText(/Total R\$\s160,50Emitida$/);
  expect(enviados('POST', `/api/notas/${notaId}/confirmar`)).toBe(1);

  await voltarParaFrente(page);
  await expect(principal(page)).toContainText('Confirmado');
  await expect(linha(page, CAIXA)).toHaveText('Tomate italianoCaixa (20 kg): 2 × R$ 75,00R$ 150,00Você pediu 4. Ficou 2.De 4 para 2. Motivo: Faltou na lavoura.');
  await expect(linha(page, KG)).toHaveText('Tomate italianoKgRemovidoVocê pediu 2,5.De 2,5 para 0. Motivo: Estragou no caminho.');
  await expect(linha(page, MOLHO)).toHaveText('RúculaMolho: 3 × R$ 3,50R$ 10,50Preço de R$ 3,50. Motivo: Preço combinado.');
  await expect(principal(page)).toContainText('Total R$ 160,50');
  await expect(principal(page)).not.toContainText('Tio do Teste');
  await expect(page.getByRole('link', { name: 'Alterar pedido' })).toHaveCount(0);
  await expect(botao(page, 'Cancelar pedido')).toHaveCount(0);
  await conferir(page, 'pedido editado');
  expect(await daApi(context, { id })).toMatchObject({ totalCentavos: 16050, quantosItens: 2, itensSemPreco: 0 });
  expect(await sql('select total, pendencias::int, status from notas_resumo where id = $1', [notaId])).toEqual([{ total: '160.50', pendencias: 0, status: 'confirmada' }]);

  await cartaoDe(admin, 'Loja de Ana').tap();
  await estaNaTela(admin, 'admin', NOTA);
  await botao(admin, 'Reabrir nota').tap();
  await expect(pergunta(admin)).toHaveAccessibleDescription('O cliente volta a poder mudar o pedido, se ainda estiver no prazo.');
  await conferirPergunta(admin, 'reabrir');
  await duasVezes(botao(admin, 'Sim, reabrir'));
  await voltouParaNota(admin, 'Nota reaberta.');
  await expect(pergunta(admin)).toHaveCount(0);
  await expect(principal(admin).getByRole('heading', { name: /^Nota \d+$/ })).toBeFocused();
  await expect(linkEmitir(admin)).toBeVisible();
  expect(enviados('POST', `/api/notas/${notaId}/reabrir`)).toBe(1);

  await voltarParaFrente(page);
  await page.getByRole('link', { name: 'Alterar pedido' }).tap();
  await estaNaTela(page, 'cliente', ALTERAR);
  await expect(principal(page).getByText('Já ajustado por nós. Dá para diminuir ou tirar.')).toHaveCount(2);
  await expect(campo(page, KG)).toHaveCount(0);
  await conferir(page, 'alterar com item ajustado');
  await campo(page, CAIXA).fill('3');
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText('Já ajustado por nós: Tomate italiano. Dá para diminuir, mas não aumentar. Se precisar de mais, faça outro pedido.');
  await expect(campo(page, CAIXA)).toHaveValue('3');
  await conferir(page, 'aumento recusado');
  await irEmitir(admin);
  await campo(page, CAIXA).fill('1');
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(linha(page, CAIXA)).toContainText('Você pediu 4. Ficou 1.De 4 para 2. Motivo: Faltou na lavoura.De 2 para 1. Motivo: Diminuído pelo cliente.');

  // O admin ainda vê o total de antes: a recusa mostra que mudou, e "Ver como ficou" traz a nota nova.
  await botao(admin, 'Emitir nota').tap();
  await expect(alerta(admin)).toHaveText(NOTA_MUDOU);
  await expect(principal(admin)).toContainText(/Total\s*R\$\s160,50/);
  await conferir(admin, 'emitir, nota mudou');
  await botao(admin, 'Ver como ficou').tap();
  await expect(principal(admin)).toContainText(/Total\s*R\$\s85,50/);
  await expect(alerta(admin)).toHaveCount(0);
  await botao(admin, 'Emitir nota').tap();
  await estaNaTela(admin, 'admin', PEDIDOS);
  expect(await passosDe(notaId)).toEqual(['aberta', 'confirmada', 'aberta', 'confirmada']);
  expect(await sql('select total from notas_resumo where id = $1', [notaId])).toEqual([{ total: '85.50' }]);

  // Outra nota, de outro dia, cancelada pelo admin.
  const segundo = await pedirPelaApi(context, { [CAIXA]: 1 }, { dia: 4 });
  const outra = await notaDe(segundo);
  await abrirNota(admin, outra);
  await irCancelar(admin);
  await expect(principal(admin)).toContainText('Todos os pedidos desta nota serão cancelados. Não dá para desfazer.');
  await motivo(admin).fill('Faltou mercadoria');
  await conferir(admin, 'cancelar nota');
  await duasVezes(botao(admin, 'Cancelar nota'));
  await voltouParaNota(admin, 'Nota cancelada.');
  await expect(principal(admin)).toContainText('CanceladaNota');
  await expect(principal(admin)).toContainText('Motivo: Faltou mercadoria.');
  await expect(principal(admin).getByRole('link', { name: /Editar item|Cancelar nota/ })).toHaveCount(0);
  await conferir(admin, 'nota cancelada');
  expect(enviados('POST', `/api/notas/${outra}/cancelar`)).toBe(1);

  await verPedido(page, segundo);
  await expect(principal(page)).toContainText('CanceladoMotivo: Faltou mercadoria.');
  await conferir(page, 'pedido cancelado pelo admin');
  const novo = await pedirPelaApi(context, { [CAIXA]: 1 }, { dia: 4 });
  expect(await notaDe(novo)).not.toBe(outra);
  expect((await loja.notasDe(ana)).map((n) => n.pedidos)).toEqual([1, 1, 1]);
  expect(await naApi(doAdmin, outra)).toMatchObject({ status: 'cancelada', motivoCancelamento: 'Faltou mercadoria' });
});

test('1: 0,125 e 1,005 Kg dão o mesmo total na tela do admin, na do cliente, na API e em notas_resumo', async ({ browser }) => {
  const { page: cliente, context, pedido, notaId } = await clienteComPedido(browser, 'Bruna', { [KG]: 1, [CAIXA]: 1 });
  const { page, context: doAdmin } = await outroCelular(browser, contas.admin);
  await abrirNota(page, notaId);
  // 0,125 × 4,50 = 0,5625; 1,005 × 4,50 = 4,5225; 1,005 × 1,00 = 1,005.
  for (const [quantidade, preco, doItem, total, centavos] of [['0,125', '4,50', '0,56', '75,56', 7556], ['1,005', '4,50', '4,52', '79,52', 7952], ['1,005', '1', '1,01', '76,01', 7601]]) {
    await irEditar(page, KG);
    await campo(page, KG).fill(quantidade);
    await precoDoItem(page).fill(preco);
    await expect(principal(page)).toContainText(`Total do item: R$ ${doItem}`);
    await motivo(page).fill('Pesado de novo');
    await botao(page, 'Salvar').tap();
    await voltouParaNota(page, 'Item salvo.');
    await expect(principal(page)).toContainText(`Total R$ ${total}`);
    await verPedido(cliente, pedido);
    await expect(principal(cliente)).toContainText(`Total R$ ${total}`);
    expect([(await naApi(doAdmin, notaId)).totalCentavos, (await daApi(context, pedido)).totalCentavos]).toEqual([centavos, centavos]);
    expect(await sql('select total from notas_resumo where id = $1', [notaId])).toEqual([{ total: (centavos / 100).toFixed(2) }]);
  }
  await expect(linha(page, KG)).toContainText('Pedido: 1. Ficou: 1,005.');
});

test('15: o primeiro toque em "Salvar" e em "Cancelar nota" vale, com o campo errado ou certo, e o digitado fica', async ({ browser }) => {
  const { notaId } = await clienteComPedido(browser, 'Caio', { [CAIXA]: 4, [MOLHO]: 2 });
  const { page, context } = await outroCelular(browser, contas.admin);
  await editarPelaApi(context, notaId, MOLHO, { precoCentavos: 300 });
  await agirPelaApi(context, notaId, 'confirmar');
  await abrirNota(page, notaId);
  await irEditar(page, CAIXA);
  await motivo(page).fill('Faltou');
  await campo(page, CAIXA).fill('1,5');
  await botao(page, 'Salvar').tap();
  await expect(campo(page, CAIXA)).toBeFocused();
  await expect(principal(page)).toContainText('Use um número inteiro, como 2.');
  await conferir(page, 'editar com quantidade errada');
  await campo(page, CAIXA).fill('3');
  await precoDoItem(page).fill('abc');
  await botao(page, 'Salvar').tap();
  await expect(precoDoItem(page)).toBeFocused();
  await expect(precoDoItem(page)).toHaveAttribute('aria-invalid', 'true');
  await conferir(page, 'editar com preço errado');
  // Preço que havia não pode ficar vazio.
  await precoDoItem(page).fill('');
  await botao(page, 'Salvar').tap();
  await expect(precoDoItem(page)).toBeFocused();
  await expect(precoDoItem(page)).toHaveAttribute('aria-invalid', 'true');
  await precoDoItem(page).fill('80');
  await motivo(page).fill('   ');
  expect(enviados('PUT', `/api/notas/itens/${acharItem(await naApi(context, notaId), CAIXA).id}`)).toBe(0);
  await botao(page, 'Salvar').tap();
  await expect(motivo(page)).toBeFocused();
  await expect(principal(page)).toContainText('Preencha este campo.');
  await expect(campo(page, CAIXA)).toHaveValue('3');
  await expect(precoDoItem(page)).toHaveValue('80,00');
  await conferir(page, 'editar sem motivo');
  await motivo(page).fill('Faltou');
  await botao(page, 'Salvar').tap();
  await voltouParaNota(page, 'Item salvo.');
  expect((await edicoesDe(notaId)).at(-1)).toEqual([4, 3, 'Faltou']);
  await expect(principal(page)).toContainText('Emitida');

  // Sem mudança, e sem nenhum item em nota emitida: a mensagem aparece e nada é gravado.
  await irEditar(page, CAIXA);
  await motivo(page).fill('Nada');
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText('Mude a quantidade ou o preço.');
  await conferir(page, 'editar sem mudança');
  await editarPelaApi(context, notaId, MOLHO, { quantidade: 0 });
  await botao(page, 'Remover item').tap();
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText('A nota não tem nenhum item para entregar. Se for o caso, cancele a nota.');
  await expect(motivo(page)).toHaveValue('Nada');
  await conferir(page, 'nota sem itens recusada');
  expect(await edicoesDe(notaId)).toHaveLength(3);

  await abrirNota(page, notaId);
  await irCancelar(page);
  await botao(page, 'Cancelar nota').tap();
  await expect(motivo(page)).toBeFocused();
  await expect(principal(page)).toContainText('Preencha este campo.');
  await conferir(page, 'cancelar sem motivo');
  expect(await statusDe(notaId)).toBe('confirmada');
  await motivo(page).fill('Chuva');
  await botao(page, 'Cancelar nota').tap();
  await voltouParaNota(page, 'Nota cancelada.');
  expect(await statusDe(notaId)).toBe('cancelada');
});

test('15: nomes longos, valores altos e letra a 200% nas quatro telas, nas perguntas e no pedido do cliente', async ({ browser }) => {
  const [{ nome: unidade, id: unidadeId }] = await sql("insert into unidades (nome) values ('Caixote de madeira reforçado') returning nome, id");
  const produto = `${LONGO}${LONGO} italiano`;
  await criarProduto(produto, unidade, '99999.99', '30 bandejas de 500 g cada uma!');
  const lia = await novaPessoa('Lia', { ruas: [`${LONGO}${LONGO} ${'com nome comprido '.repeat(3)}`.trim()] });
  await sql('update clientes set nome = $2 where id = $1', [lia.clienteId, `Mercado ${LONGO}${LONGO}`]);
  await sql('update perfis set nome = $1 where telefone = $2', ['Q'.repeat(60), lia.telefone]);
  const { page: cliente, context } = await outroCelular(browser, lia);
  const nome = `${produto}, ${unidade}`;
  const pedido = await pedirPelaApi(context, { [nome]: 99999, [CAIXA]: 99999 }, {
    observacao: 'M'.repeat(200), itensDigitados: [{ nome: 'W'.repeat(80), unidadeId, quantidade: 99999, observacao: 'V'.repeat(200) }],
  });
  const notaId = await notaDe(pedido);
  const { page, context: doAdmin } = await outroCelular(browser, contas.admin);
  await page.goto(servidor.url + NOTAS[1]);
  await expect(cartaoDe(page, `Mercado ${LONGO}`)).toBeVisible();
  await conferir(page, 'notas com nome longo');
  await cartaoDe(page, `Mercado ${LONGO}`).tap();
  await estaNaTela(page, 'admin', NOTA);
  await expect(page.getByRole('link', { name: /^Resolver item: W/ })).toBeVisible();
  await conferir(page, 'nota com nome longo');
  await irEditar(page, nome);
  await conferir(page, 'editar com nome longo');
  await campo(page, nome).fill('88888');
  await precoDoItem(page).fill('88888,88');
  await motivo(page).fill('Z'.repeat(200));
  await botao(page, 'Salvar').tap();
  await voltouParaNota(page, 'Item salvo.');
  await irEditar(page, CAIXA);
  await botao(page, 'Remover item').tap();
  await motivo(page).fill('Y'.repeat(200));
  await botao(page, 'Salvar').tap();
  await voltouParaNota(page, 'Item salvo.');
  expect((await mandar(doAdmin, 'post', `/itens-aguardando/${pedido.itens.find((i) => i.nomeDigitado).id}/recusar`, { versao: 3, motivo: 'K'.repeat(200) })).status()).toBe(200);
  await abrirNota(page, notaId);
  await conferir(page, 'nota editada com nome longo');
  await irEmitir(page);
  await expect(principal(page)).toContainText(/Total\s*R\$\s7\.901\.154\.765,44/);
  await conferir(page, 'emitir com valor alto');
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await item(page, 'Notas').tap();
  await estaNaTela(page, 'admin', NOTAS);
  await conferir(page, 'notas com o aviso');
  await verPedido(cliente, pedido);
  await expect(principal(cliente)).toContainText('Removido');
  await conferir(cliente, 'pedido editado com nome longo');
  await abrirNota(page, notaId);
  await irCancelar(page);
  await motivo(page).fill('X'.repeat(200));
  await conferir(page, 'cancelar com nome longo');
  await botao(page, 'Cancelar nota').tap();
  await voltouParaNota(page, 'Nota cancelada.');
  await conferir(page, 'nota cancelada com motivo longo');
  await verPedido(cliente, pedido);
  await expect(principal(cliente)).toContainText('X'.repeat(200));
  await conferir(cliente, 'pedido cancelado com motivo longo');
});

test('sem internet em editar, emitir, reabrir e cancelar: avisa, o digitado fica, nada muda, e depois grava uma vez', async ({ browser }) => {
  const { notaId } = await clienteComPedido(browser, 'Davi');
  const { page, context } = await outroCelular(browser, contas.admin);
  await abrirNota(page, notaId);
  await esperarApp(page);
  await irEditar(page, CAIXA);
  await campo(page, CAIXA).fill('3');
  await precoDoItem(page).fill('70');
  await motivo(page).fill('Faltou');
  await context.setOffline(true);
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(campo(page, CAIXA)).toHaveValue('3');
  await expect(precoDoItem(page)).toHaveValue('70,00');
  await expect(motivo(page)).toHaveValue('Faltou');
  await conferir(page, 'editar sem internet');
  expect(await edicoesDe(notaId)).toEqual([]);
  await context.setOffline(false);
  await botao(page, 'Salvar').tap();
  await voltouParaNota(page, 'Item salvo.');
  await expect(principal(page)).toContainText('Total R$ 210,00');

  const naPergunta = async (abre, acao, antes) => {
    await botao(page, abre).tap();
    await context.setOffline(true);
    await botao(page, acao).tap();
    await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
    await conferirPergunta(page, `${acao} sem internet`);
    expect(await statusDe(notaId)).toBe(antes);
    await context.setOffline(false);
    await botao(page, acao).tap();
  };
  await irEmitir(page);
  await context.setOffline(true);
  await botao(page, 'Emitir nota').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await conferir(page, 'emitir sem internet');
  expect(await statusDe(notaId)).toBe('aberta');
  await context.setOffline(false);
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await abrirNota(page, notaId);
  await naPergunta('Reabrir nota', 'Sim, reabrir', 'confirmada');
  await voltouParaNota(page, 'Nota reaberta.');

  await irCancelar(page);
  await motivo(page).fill('Chuva');
  await context.setOffline(true);
  await botao(page, 'Cancelar nota').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(motivo(page)).toHaveValue('Chuva');
  await conferir(page, 'cancelar sem internet');
  expect(await statusDe(notaId)).toBe('aberta');
  await context.setOffline(false);
  await botao(page, 'Cancelar nota').tap();
  await voltouParaNota(page, 'Nota cancelada.');
  expect(await edicoesDe(notaId)).toEqual([[4, 3, 'Faltou']]);
  expect(await passosDe(notaId)).toEqual(['aberta', 'confirmada', 'aberta', 'cancelada']);

  // Abertas sem internet, as cinco avisam e oferecem tentar de novo.
  await context.setOffline(true);
  for (const caminho of [NOTAS[1], `${NOTA[1]}?id=${notaId}`, `${EDITAR[1]}?nota=${notaId}&id=${randomUUID()}`, `${CANCELAR[1]}?nota=${notaId}`, `${EMITIR[1]}?id=${notaId}`]) {
    await page.goto(servidor.url + caminho);
    await expect(principal(page)).toContainText(TEXTOS.semInternet);
    await expect(principal(page).getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  }
});

test('resposta perdida em editar, emitir, reabrir e cancelar: repetir não grava de novo e mostra o que vale', async ({ browser }) => {
  const { notaId } = await clienteComPedido(browser, 'Edu');
  const { page } = await outroCelular(browser, contas.admin);
  await abrirNota(page, notaId);
  await irEditar(page, CAIXA);
  await campo(page, CAIXA).fill('3');
  await motivo(page).fill('Faltou');
  perderResposta('PUT', '/api/notas/itens/');
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(ITEM_MUDOU);
  await conferir(page, 'editar, item mudou');
  await botao(page, 'Ver como ficou').tap();
  await expect(alerta(page)).toHaveCount(0);
  await expect(campo(page, CAIXA)).toHaveValue('3');
  await expect(motivo(page)).toHaveValue('Faltou');
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText('Mude a quantidade ou o preço.');
  expect(await edicoesDe(notaId)).toEqual([[4, 3, 'Faltou']]);
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'admin', NOTA);
  await expect(principal(page)).toContainText('Total R$ 225,00');

  await irEmitir(page);
  perderResposta('POST', '/api/notas/');
  await botao(page, 'Emitir nota').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);
  await expect(page.getByText(/^Nota \d+ emitida para /)).toBeVisible();

  // Desta vez a pessoa fecha a pergunta: a nota mostra que já reabriu.
  await abrirNota(page, notaId);
  await botao(page, 'Reabrir nota').tap();
  perderResposta('POST', '/api/notas/');
  await botao(page, 'Sim, reabrir').tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await botao(page, 'Voltar').tap();
  await expect(linkEmitir(page)).toBeVisible();
  await expect(botao(page, 'Reabrir nota')).toHaveCount(0);

  await irCancelar(page);
  await motivo(page).fill('Chuva');
  perderResposta('POST', '/api/notas/');
  await botao(page, 'Cancelar nota').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await botao(page, 'Cancelar nota').tap();
  await voltouParaNota(page, 'Nota cancelada.');
  expect(await passosDe(notaId)).toEqual(['aberta', 'confirmada', 'aberta', 'cancelada']);
});

test('sessão encerrada com a tela aberta: vai para Entrar e nada é gravado, nas quatro ações', async ({ browser }) => {
  const { notaId } = await clienteComPedido(browser, 'Fábio');
  const { page, context } = await outroCelular(browser, contas.admin);
  const encerrar = () => sql("delete from sessoes where perfil_id in (select id from perfis where papel = 'admin')");
  const entrar = () => contas.entrarPelaApi(context, servidor.url, contas.admin);
  await abrirNota(page, notaId);
  await irEditar(page, CAIXA);
  await campo(page, CAIXA).fill('3');
  await motivo(page).fill('Faltou');
  await encerrar();
  await botao(page, 'Salvar').tap();
  await estaFora(page);
  await entrar();
  await abrirNota(page, notaId);
  await irEmitir(page);
  await encerrar();
  await botao(page, 'Emitir nota').tap();
  await estaFora(page);
  await entrar();
  await abrirNota(page, notaId);
  await irCancelar(page);
  await motivo(page).fill('Chuva');
  await encerrar();
  await botao(page, 'Cancelar nota').tap();
  await estaFora(page);
  expect([await edicoesDe(notaId), await passosDe(notaId)]).toEqual([[], ['aberta']]);
  await entrar();
  await agirPelaApi(context, notaId, 'confirmar');
  await abrirNota(page, notaId);
  await botao(page, 'Reabrir nota').tap();
  await encerrar();
  await botao(page, 'Sim, reabrir').tap();
  await estaFora(page);
  expect(await statusDe(notaId)).toBe('confirmada');
});

test('dois admins: o segundo não sobrescreve, vê como ficou com o motivo guardado, e salva; nota fechada pelo outro avisa', async ({ browser }) => {
  const { notaId } = await clienteComPedido(browser, 'Gina');
  const { page } = await outroCelular(browser, contas.admin);
  const { context: doOutro } = await outroCelular(browser, segundoAdmin);
  await abrirNota(page, notaId);
  await irEditar(page, CAIXA);
  await campo(page, CAIXA).fill('1');
  await motivo(page).fill('Só tenho uma');
  await editarPelaApi(doOutro, notaId, CAIXA, { quantidade: 3, precoCentavos: 7000, motivo: 'Faltou' });
  // Voltar para o app não troca o que está sendo digitado.
  await voltarParaFrente(page);
  await expect(campo(page, CAIXA)).toHaveValue('1');
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(ITEM_MUDOU);
  await botao(page, 'Ver como ficou').tap();
  await expect(campo(page, CAIXA)).toHaveValue('3');
  await expect(precoDoItem(page)).toHaveValue('70,00');
  await expect(motivo(page)).toHaveValue('Só tenho uma');
  await campo(page, CAIXA).fill('1');
  await botao(page, 'Salvar').tap();
  await voltouParaNota(page, 'Item salvo.');
  await expect(linha(page, CAIXA)).toContainText(/De 4 para 3\. Preço de R\$\s75,00 para R\$\s70,00\. Motivo: Faltou\. Segundo admin, .+De 3 para 1\. Motivo: Só tenho uma\. Tio do Teste, /);
  expect(await edicoesDe(notaId)).toEqual([[4, 3, 'Faltou'], [3, 1, 'Só tenho uma']]);

  // Cancelar com a nota mudada pelo outro.
  await irCancelar(page);
  await motivo(page).fill('Chuva');
  await editarPelaApi(doOutro, notaId, CAIXA, { quantidade: 2 });
  await botao(page, 'Cancelar nota').tap();
  await expect(alerta(page)).toHaveText(NOTA_MUDOU);
  await conferir(page, 'cancelar, nota mudou');
  await botao(page, 'Ver como ficou').tap();
  await expect(principal(page)).toContainText('Total R$ 140,00');
  await expect(motivo(page)).toHaveValue('Chuva');
  expect(await statusDe(notaId)).toBe('aberta');

  // Editar uma nota que o outro cancelou.
  await abrirNota(page, notaId);
  await irEditar(page, CAIXA);
  await campo(page, CAIXA).fill('1');
  await motivo(page).fill('Tarde demais');
  await agirPelaApi(doOutro, notaId, 'cancelar', { motivo: 'O outro cancelou' });
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText('O pedido foi cancelado ou a nota já foi fechada.');
  await expect(motivo(page)).toHaveValue('Tarde demais');
  await page.reload();
  await expect(principal(page)).toHaveText('Este item não pode ser mudado.Ver nota');
  await conferir(page, 'item que não pode ser mudado');
  await page.getByRole('link', { name: 'Ver nota' }).tap();
  await estaNaTela(page, 'admin', NOTA);
  await expect(principal(page)).toContainText('Motivo: O outro cancelou.');
});

test('nota que muda com "Emitir nota" aberta: o total visto não troca, e a emissão é recusada; cancelada pelo outro, a pergunta de reabrir sai e a tela responde', async ({ browser }) => {
  const { context: cliente, notaId } = await clienteComPedido(browser, 'Hugo');
  const { page } = await outroCelular(browser, contas.admin);
  const { context: doOutro } = await outroCelular(browser, segundoAdmin);
  await abrirNota(page, notaId);
  await irEmitir(page);
  await pedirPelaApi(cliente, { [CAIXA]: 1 });
  await voltarParaFrente(page);
  await expect(principal(page)).toContainText(/Total\s*R\$\s300,00/);
  await botao(page, 'Emitir nota').tap();
  await expect(alerta(page)).toHaveText(NOTA_MUDOU);
  await expect(principal(page)).toContainText(/Total\s*R\$\s300,00/);
  expect(await statusDe(notaId)).toBe('aberta');
  await botao(page, 'Ver como ficou').tap();
  await expect(principal(page)).toContainText(/Total\s*R\$\s375,00/);
  await botao(page, 'Emitir nota').tap();
  await estaNaTela(page, 'admin', PEDIDOS);

  await abrirNota(page, notaId);
  await botao(page, 'Reabrir nota').tap();
  await expect(pergunta(page)).toBeVisible();
  await agirPelaApi(doOutro, notaId, 'cancelar', { motivo: 'Chuva' });
  await voltarParaFrente(page);
  await expect(principal(page)).toContainText('Motivo: Chuva.');
  await expect(pergunta(page)).toHaveCount(0);
  await expect(principal(page).getByRole('button')).toHaveCount(0);
  await item(page, 'Pedidos').tap();
  await expect(titulo(page)).toHaveText('Pedidos');
  expect(await passosDe(notaId)).toEqual(['aberta', 'confirmada', 'cancelada']);
});

test('quem sai de "Editar item" antes da resposta não é puxado de volta, e fica sabendo que salvou', async ({ browser }) => {
  const { notaId } = await clienteComPedido(browser, 'Iara');
  const { page } = await outroCelular(browser, contas.admin);
  await abrirNota(page, notaId);
  await irEditar(page, CAIXA);
  await campo(page, CAIXA).fill('3');
  await motivo(page).fill('Faltou');
  let soltar;
  servidor.antes = (req, res) => {
    if (req.method !== 'PUT') return false;
    soltar = () => servidor.responder(req, res);
    return true;
  };
  await botao(page, 'Salvar').tap();
  await expect.poll(() => typeof soltar).toBe('function');
  await item(page, 'Notas').tap();
  await expect(cartaoDe(page, 'Loja de Iara')).toContainText('R$ 300,00');
  soltar();
  await expect(page.getByText('O item Tomate italiano foi salvo.')).toBeVisible();
  await estaNaTela(page, 'admin', NOTAS);
  await expect(cartaoDe(page, 'Loja de Iara')).toContainText('R$ 225,00');
});

test('11: cliente com item editado e removido: o removido não aparece em Alterar, tirar guarda a linha, e repetir usa a quantidade final', async ({ browser }) => {
  const { page, context, pedido, notaId } = await clienteComPedido(browser, 'Júlia', { [CAIXA]: 4, [KG]: 2.5, [MOLHO]: 3 });
  const { context: doAdmin } = await outroCelular(browser, contas.admin);
  await editarPelaApi(doAdmin, notaId, CAIXA, { quantidade: 2 });
  await editarPelaApi(doAdmin, notaId, MOLHO, { quantidade: 0, motivo: 'Murchou' });

  await page.goto(servidor.url + INICIO[1]);
  await estaNaTela(page, 'cliente', INICIO);
  await expect(principal(page)).toContainText('Total R$ 161,25');
  await botao(page, 'Repetir último pedido').tap();
  await estaNaTela(page, 'cliente', REVISAR);
  await expect(page.getByText('Ficaram de fora: Rúcula.')).toBeVisible();
  await expect(campo(page, CAIXA)).toHaveValue('2');
  await expect(campo(page, KG)).toHaveValue('2,5');
  await expect(campo(page, MOLHO)).toHaveCount(0);

  await verPedido(page, pedido);
  await page.getByRole('link', { name: 'Alterar pedido' }).tap();
  await estaNaTela(page, 'cliente', ALTERAR);
  await expect(campo(page, MOLHO)).toHaveCount(0);
  await expect(principal(page).getByText('Já ajustado por nós. Dá para diminuir ou tirar.')).toHaveCount(1);
  await botao(page, `Tirar ${CAIXA}`).tap();
  await duasVezes(botao(page, 'Salvar'));
  await estaNaTela(page, 'cliente', PEDIDO);
  await expect(linha(page, CAIXA)).toHaveText('Tomate italianoCaixa (20 kg)RemovidoVocê pediu 4.De 4 para 2. Motivo: Faltou na lavoura.De 2 para 0. Motivo: Tirado pelo cliente.');
  await expect(linha(page, MOLHO)).toContainText('RemovidoVocê pediu 3.De 3 para 0. Motivo: Murchou.');
  await expect(principal(page)).toContainText('Total R$ 11,25');
  await conferir(page, 'pedido com dois removidos');
  expect(await edicoesDe(notaId)).toEqual([[4, 2, 'Faltou na lavoura'], [3, 0, 'Murchou'], [2, 0, 'Tirado pelo cliente.']]);
  expect(await daApi(context, pedido)).toMatchObject({ quantosItens: 1, totalCentavos: 1125 });

  // Tudo removido: não há o que alterar, e ainda dá para cancelar.
  await editarPelaApi(doAdmin, notaId, KG, { quantidade: 0 });
  await page.reload();
  await expect(botao(page, 'Cancelar pedido')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Alterar pedido' })).toHaveCount(0);
  const { page: admin } = await outroCelular(browser, contas.admin);
  await abrirNota(admin, notaId);
  await expect(principal(admin)).toContainText('Nenhum item para entregar. Se for o caso, cancele a nota.');
  await expect(linkEmitir(admin)).toHaveCount(0);
  await conferir(admin, 'nota sem itens');
});

test('13: filtros em 360 px: número sozinho, situação, data e cliente, nada encontrado, e continuam ao voltar', async ({ browser }) => {
  const { pessoa, pedido, notaId } = await clienteComPedido(browser, 'Kátia');
  await clienteComPedido(browser, 'Luan');
  const { page, context } = await outroCelular(browser, contas.admin);
  await agirPelaApi(context, notaId, 'cancelar', { motivo: 'Chuva' });
  await page.goto(servidor.url + NOTAS[1]);
  // Abre com todas, também a cancelada. Em andamento, ela some.
  await expect(cartaoDe(page, 'Loja de Luan')).toBeVisible();
  await expect(cartaoDe(page, 'Loja de Kátia')).toContainText('Cancelada');
  await page.getByLabel('Situação').selectOption('andamento');
  await expect(cartaoDe(page, 'Loja de Kátia')).toHaveCount(0);
  await expect(cartaoDe(page, 'Loja de Luan')).toBeVisible();
  await page.getByLabel('Número da nota').fill(`00${pedido.notaNumero}`);
  await expect(principal(page)).toContainText('Procurando só pelo número.');
  await expect(principal(page).getByRole('listitem')).toHaveCount(1);
  await expect(cartaoDe(page, 'Loja de Kátia')).toContainText('Cancelada');
  await page.getByLabel('Número da nota').fill('');
  await page.getByLabel('Situação').selectOption('Cancelada');
  await page.getByLabel('Cliente').selectOption(pessoa.clienteId);
  await page.getByLabel('Data da entrega').fill(pedido.dataEntrega);
  await expect(principal(page).getByRole('listitem')).toHaveCount(1);
  await conferir(page, 'notas com filtros');
  await cartaoDe(page, 'Loja de Kátia').tap();
  await estaNaTela(page, 'admin', NOTA);
  await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
  await estaNaTela(page, 'admin', NOTAS);
  await expect(page.getByLabel('Situação')).toHaveValue('cancelada');
  await expect(page.getByLabel('Cliente')).toHaveValue(pessoa.clienteId);
  await expect(page.getByLabel('Data da entrega')).toHaveValue(pedido.dataEntrega);
  await page.getByLabel('Situação').selectOption('Entregue');
  await expect(principal(page)).toContainText('Nenhuma nota encontrada.');
  await conferir(page, 'nenhuma nota');
});

test('14: cliente e funcionário não abrem as telas da nota, a API recusa os dois, e sem login vai para Entrar', async ({ browser }) => {
  const dono = await clienteComPedido(browser, 'Mara');
  const funcionario = await contas.convidar('Nilo', 'funcionario');
  await contas.criarPelaApi(servidor.url, funcionario);
  const telas = [NOTAS[1], `${NOTA[1]}?id=${dono.notaId}`, `${EDITAR[1]}?nota=${dono.notaId}&id=${dono.pedido.itens[0].id}`, `${CANCELAR[1]}?nota=${dono.notaId}`];
  const doFuncionario = await outroCelular(browser, funcionario);
  for (const [{ page, context }, papel, inicio] of [[dono, 'cliente', INICIO], [doFuncionario, 'funcionario', ['Hoje', '/equipe/hoje/']]]) {
    for (const caminho of telas) {
      await page.goto(servidor.url + caminho);
      await estaNaTela(page, papel, inicio);
    }
    const res = [
      await context.request.get(`${servidor.url}/api/notas`), await context.request.get(`${servidor.url}/api/notas/${dono.notaId}`),
      await mandar(context, 'put', `/notas/itens/${dono.pedido.itens[0].id}`, { quantidade: 1, quantidadeVista: 4, precoVistoCentavos: 7500, motivo: 'x' }),
      await mandar(context, 'post', `/notas/${dono.notaId}/confirmar`, { marca: 'x' }), await mandar(context, 'post', `/notas/${dono.notaId}/reabrir`, {}), await mandar(context, 'post', `/notas/${dono.notaId}/cancelar`, { marca: 'x', motivo: 'x' }),
    ];
    expect(res.map((r) => r.status())).toEqual(Array(6).fill(403));
  }
  await dono.context.clearCookies();
  await dono.page.goto(servidor.url + telas[1]);
  await expect(dono.page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  expect([await edicoesDe(dono.notaId), await passosDe(dono.notaId)]).toEqual([[], ['aberta']]);

  // Outra loja, pelo endereço do pedido, não vê a mudança nem o motivo.
  const { page: admin, context: doAdmin } = await outroCelular(browser, contas.admin);
  await editarPelaApi(doAdmin, dono.notaId, CAIXA, { quantidade: 1, motivo: 'Segredo' });
  await admin.close();
  const outra = await outroCelular(browser, await novaPessoa('Olga'));
  await outra.page.goto(`${servidor.url}${PEDIDO[1]}?id=${dono.pedido.id}`);
  await expect(principal(outra.page)).toContainText('Pedido não encontrado.');
  await expect(principal(outra.page)).not.toContainText('Segredo');
});
