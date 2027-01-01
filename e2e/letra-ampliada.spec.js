// Etapa 4.5: com a letra a 200% em 360 px, valor e quantidade nunca quebram no meio, nem palavra de botão, e nada rola para o lado.
const { randomUUID } = require('crypto');
const { test, expect } = require('@playwright/test');
const { problemasDaMoldura } = require('./helpers');
const { campo, principal, LONGO } = require('./loja');
const { CAIXA, abrirColetas, escolherProduto } = require('./coletas');

let tudo;
let contas, servidor, sql, rui, celular, gravar;
let ana, vera;
test.beforeAll(async () => {
  tudo = await abrirColetas();
  ({ contas, servidor, sql, rui, celular, gravar } = tudo);
  ana = await tudo.novaPessoa('Ana');
  vera = await contas.convidar('Vera', 'fornecedor');
  await contas.criarPelaApi(servidor.url, vera);
  await sql('update clientes set nome = $2 where id = $1', [ana.clienteId, `Mercado ${LONGO}${LONGO}`]);
  await sql('update fornecedores set nome = $2 where id = $1', [vera.fornecedorId, `Horta ${LONGO}${LONGO}`]);
});
test.beforeEach(async () => {
  await sql('truncate notas, pagamentos, lancamentos, vendas_pedra, perdas, pagamentos_fornecedor cascade');
  await tudo.preparar();
});
test.afterEach(() => tudo.limpar());
test.afterAll(() => tudo?.fechar());

const HOJE = "(now() at time zone 'America/Sao_Paulo')::date";
const numeric = (centavos) => (centavos / 100).toFixed(2);

// Números e, nos botões, palavras que ocupam mais de uma linha, e o mês que não cabe no campo.
const quebrados = (page) =>
  page.evaluate(() => {
    const achados = [];
    const linhas = (no, inicio, fim) => {
      const parte = document.createRange();
      parte.setStart(no, inicio);
      parte.setEnd(no, fim);
      return new Set([...parte.getClientRects()].filter(({ width }) => width > 0).map(({ top }) => Math.round(top))).size;
    };
    const nos = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let valores = 0;
    while (nos.nextNode()) {
      const no = nos.currentNode;
      if (!no.parentElement.checkVisibility({ visibilityProperty: true }) || no.parentElement.closest('option')) continue;
      const partes = [...no.data.matchAll(/R\$\s[\d.]+,\d\d|\d[\d.,]*\d/g)];
      valores += partes.filter(([texto]) => texto.startsWith('R$')).length;
      if (no.parentElement.closest('button, a[class*=button]')) partes.push(...no.data.matchAll(/[^\s\d$]{2,}/g));
      for (const { 0: texto, index } of partes) if (linhas(no, index, index + texto.length) > 1) achados.push(texto);
    }
    for (const campo of document.querySelectorAll('select[name=mes]')) {
      const { font, paddingLeft, paddingRight } = getComputedStyle(campo);
      const papel = document.createElement('canvas').getContext('2d');
      papel.font = font;
      const cabe = campo.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      for (const nome of ['Dezembro de 2026', 'Fevereiro de 2026', 'Novembro de 2026']) if (papel.measureText(nome).width > cabe) achados.push(nome);
    }
    return { achados, valores };
  });

for (const centavos of [13_750, 99_999_999]) {
  test(`com valores de ${numeric(centavos)}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const valor = numeric(centavos);
    const metade = numeric(Math.floor(centavos / 2));
    const [{ id: admin }] = await sql('select id from perfis where telefone = $1', [contas.admin.telefone]);
    const [{ id: doRui }] = await sql('select id from perfis where telefone = $1', [rui.telefone]);
    const entregue = async (total, dias) => {
      const [{ id }] = await sql(
        `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_em, entregue_por)
         select $1, e.id, ${HOJE} - $3::int, 'entregue', now(), $2 from enderecos e where e.cliente_id = $1 limit 1 returning id`, [ana.clienteId, admin, dias]
      );
      const pedido = randomUUID();
      await sql('insert into pedidos (id, nota_id, criado_por) values ($1, $2, $3)', [pedido, id, admin]);
      await sql("insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario) values ($1, $2, $3, 'Caixa', 1, 1, $4)", [pedido, await tudo.vinculo('Tomate italiano', 'Caixa'), LONGO, total]);
      return id;
    };
    // Uma parte de uma nota, com sobra de crédito.
    const outra = await entregue(valor, 40);
    const parcial = await entregue(valor, 0);
    const pagamento = randomUUID();
    await sql("insert into pagamentos (id, cliente_id, valor, metodo, recebido_por) values ($1, $2, $3, 'dinheiro', $4)", [pagamento, ana.clienteId, valor, admin]);
    await sql('insert into pagamento_notas (pagamento_id, nota_id, valor_aplicado, aplicado_por) values ($1, $2, $3, $4)', [pagamento, parcial, metade, admin]);
    const venda = randomUUID();
    await sql(`insert into vendas_pedra (id, data, valor_dinheiro, vendido_por) values ($1, ${HOJE}, $2, $3)`, [venda, valor, doRui]);
    // A que se corrige, com produto.
    const comItem = randomUUID();
    await sql(`insert into vendas_pedra (id, data, valor_dinheiro, vendido_por) values ($1, ${HOJE}, $2, $3)`, [comItem, valor, doRui]);
    await sql("insert into venda_pedra_itens (venda_id, unidade_digitada_id, nome, unidade, quantidade, preco_unitario) select $1, id, $2, nome, 1, $3 from unidades where nome = 'Caixa'", [comItem, LONGO, valor]);
    const perda = randomUUID();
    await sql("insert into perdas (id, unidade_digitada_id, nome, unidade, quantidade, motivo, lancado_por) select $1, id, $2, nome, 1234.125, 'Caiu da carroceria na subida', $3 from unidades where nome = 'Caixa'", [perda, LONGO, admin]);
    const despesa = randomUUID();
    await sql(`insert into lancamentos (id, tipo, categoria_id, valor, data, criado_por) select $1, 'despesa', id, $2, ${HOJE}, $3 from categorias_financeiras where nome = 'Manutenção do veículo'`, [despesa, valor, admin]);
    const [{ nome }] = await sql('select nome from fornecedores where id = $1', [vera.fornecedorId]);
    const coleta = await gravar(rui, { quantidade: 1234.125, fornecedor: nome });
    await sql('insert into coleta_precos (coleta_id, preco_unitario, definido_por) values ($1, $2, $3)', [coleta, numeric(Math.floor(centavos / 1234.125)), admin]);
    const pago = randomUUID();
    await sql(`insert into pagamentos_fornecedor (id, fornecedor_id, valor, metodo, pago_em, lancado_por) values ($1, $2, $3, 'dinheiro', ${HOJE}, $4)`, [pago, vera.fornecedorId, metade, admin]);

    const { page } = await celular(browser, contas.admin);
    const { page: doFornecedor } = await celular(browser, vera);
    const F = '/equipe/mais/financeiro';
    const V = '/equipe/mais/fornecedores';
    const dela = vera.fornecedorId;
    const erros = [];
    // `minimo` é quantos valores a tela mostra ao menos: sem eles, nada seria conferido.
    for (const [onde, caminho, minimo, antes] of [
      ['Financeiro', `${F}/`, 10], ['A receber', `${F}/a-receber/`, 4], ['A pagar', `${F}/a-pagar/`, 3], ['Recebido por pessoa', `${F}/recebido/`, 8], ['Mais vendidos', `${F}/mais-vendidos/`, 1],
      ['Lançamento', `${F}/lancamento/?id=${despesa}`, 1], ['Anular lançamento financeiro', `${F}/anular/?lancamento=${despesa}`, 1], ['Anular lançamento', `/equipe/coleta/anular/?lancamento=${coleta}&data=${await tudo.diaDaqui(0)}`, 0],
      ['Lançar coleta com Corrigir', `/equipe/coleta/lancar/?id=${coleta}`, 0, () => page.getByRole('button', { name: nome }).tap()], ['Corrigir lançamento', `/equipe/coleta/corrigir/?lancamento=${coleta}&data=${await tudo.diaDaqui(0)}`, 0],
      ['Vendas do dia', '/equipe/pedra/vendas/', 7], ['Anular venda', `/equipe/pedra/anular/?venda=${venda}`, 1],
      ['Corrigir venda', `/equipe/pedra/corrigir/?venda=${venda}`, 1], ['Corrigir venda com itens', `/equipe/pedra/corrigir/?venda=${comItem}`, 5],
      ['Produto da correção', `/equipe/pedra/corrigir/?venda=${comItem}`, 1, async () => {
        await page.getByRole('link', { name: 'Adicionar produto' }).tap();
        await escolherProduto(page, CAIXA);
        await campo(page, CAIXA).fill('1');
        await page.getByLabel('Preço de 1 Caixa, em R$').fill(centavos > 9_999_999 ? '99999,99' : valor.replace('.', ','));
      }],
      ['Perdas', '/equipe/mais/perdas/', 0], ['Corrigir perda', `/equipe/mais/perdas/corrigir/?id=${perda}`, 0],
      ['Fornecedor', `${V}/ver/?id=${dela}`, 4], ['Fornecedores', `${V}/`, 1], ['Pagar fornecedor', `${V}/pagar/?fornecedor=${dela}`, 1],
      ['Receber', '/equipe/receber/', 2], ['Usar crédito', `/equipe/receber/credito/?cliente=${ana.clienteId}`, 2], ['Recebidos', '/equipe/receber/recebidos/', 1],
      ['Receber do cliente', `/equipe/receber/cliente/?id=${ana.clienteId}`, 3, () => page.getByRole('button', { name: 'Marcar todas' }).tap()],
      ['Pagamento', `/equipe/receber/pagamento/?id=${pagamento}`, 3], ['Nota', `/equipe/notas/ver/?id=${parcial}`, 3], ['Outra nota', `/equipe/notas/ver/?id=${outra}`, 2],
      ['Minhas entregas', '/fornecedor/entregas/', 4],
    ]) {
      const tela = onde === 'Minhas entregas' ? doFornecedor : page;
      await tela.goto(servidor.url + caminho);
      await tela.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      if (antes) await antes();
      await expect.poll(async () => (await quebrados(tela)).valores, onde).toBeGreaterThanOrEqual(minimo);
      await expect(principal(tela)).not.toContainText('Carregando');
      if (/\/(coleta|perdas)\/(anular|lancar|corrigir)\//.test(caminho)) await expect(principal(tela)).toContainText('1234,125');
      const { achados } = await quebrados(tela);
      const moldura = await problemasDaMoldura(tela);
      if (achados.length + moldura.length > 0) erros.push([onde, achados, moldura]);
      await tela.screenshot({ path: test.info().outputPath(`${onde}.png`), fullPage: true });
      if (onde === 'Nota') {
        // A etiqueta tem o tamanho do texto.
        await tela.evaluate(() => (document.documentElement.style.fontSize = ''));
        expect((await tela.getByText('Parcial', { exact: true }).boundingBox()).width).toBeLessThan(100);
        await tela.screenshot({ path: test.info().outputPath('nota-normal.png'), fullPage: true });
      }
    }
    expect(erros).toEqual([]);
  });
}
