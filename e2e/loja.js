// Apoio dos testes do pedido do cliente: uma loja com produtos e preço, e o que se toca em Catálogo e em Revisar pedido.
const { expect } = require('@playwright/test');
const { abrirServidor, conferirTamanhos, problemasDaMoldura } = require('./helpers');
const { abrirContas } = require('./contas');
const { estaNaTela, DE_PEDIDOS } = require('./telas');

const CATALOGO = ['Catálogo', '/cliente/catalogo/'];
const REVISAR = ['Revisar pedido', '/cliente/catalogo/revisar/'];
const PEDIDO = ['Pedido', '/cliente/pedidos/ver/'];
const [, , EMITIR] = DE_PEDIDOS;
const LONGO = 'Superextraordinariamentecomprido';

// Banco e servidor de um arquivo de teste. Cada teste cria o próprio cliente, com `novaPessoa`.
async function abrirLoja({ now } = {}) {
  const contas = await abrirContas();
  const { pool } = contas.banco;
  const servidor = await abrirServidor({ pool, now });
  const sql = async (texto, valores) => (await pool.query(texto, valores)).rows;
  const adminId = (await sql("select id from perfis where papel = 'admin'"))[0].id;

  const precificar = (id, valor, clienteId = null, em = new Date(Date.now() - 1000)) =>
    sql('insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por) values ($1, $2, $3, $4, $5)', [id, clienteId, valor, em, adminId]);
  async function criarProduto(nome, unidade, preco, conteudo) {
    await sql('insert into produtos (nome) values ($1) on conflict do nothing', [nome]);
    const [{ id }] = await sql(
      'insert into produto_unidades (produto_id, unidade_id, conteudo) select p.id, u.id, $3 from produtos p, unidades u where p.nome = $1 and u.nome = $2 returning id',
      [nome, unidade, conteudo]
    );
    if (preco) await precificar(id, preco, null, new Date(Date.now() - 3_600_000));
    return id;
  }
  const vinculo = async (nome, unidade) =>
    (await sql('select v.id from produto_unidades v join produtos p on p.id = v.produto_id join unidades u on u.id = v.unidade_id where p.nome = $1 and u.nome = $2', [nome, unidade]))[0].id;
  async function novaPessoa(nome, { ruas = ['Rua das Flores, 10'], loja } = {}) {
    const pessoa = await contas.convidar(nome, 'cliente', loja);
    await contas.criarPelaApi(servidor.url, pessoa);
    if (!loja) for (const rua of ruas) await sql('insert into enderecos (cliente_id, descricao, referencia) values ($1, $2, $3)', [pessoa.clienteId, rua, 'Portão azul']);
    return pessoa;
  }
  async function abrir(page, context, pessoa, tela = CATALOGO) {
    await contas.entrarPelaApi(context, servidor.url, pessoa);
    await page.goto(servidor.url + tela[1]);
    await estaNaTela(page, 'cliente', tela);
  }
  const notasDe = ({ clienteId }) => sql('select n.id, count(p.id)::int as pedidos from notas n left join pedidos p on p.nota_id = n.id where n.cliente_id = $1 group by 1', [clienteId]);
  async function fechar() {
    await servidor.fechar();
    await contas.banco.apagar();
  }

  for (const [nome, unidade, preco, conteudo] of [['Tomate italiano', 'Kg', '4.50'], ['Tomate italiano', 'Caixa', '75.00', '20 kg'], ['Rúcula', 'Molho', null]]) {
    await criarProduto(nome, unidade, preco, conteudo);
  }
  return { contas, servidor, sql, criarProduto, precificar, vinculo, novaPessoa, abrir, notasDe, fechar };
}

const principal = (page) => page.getByRole('main');
const alerta = (page) => principal(page).getByRole('alert');
const mais = (page, nome) => page.getByRole('button', { name: `Aumentar ${nome}`, exact: true });
const campo = (page, nome) => page.getByLabel(`Quantidade de ${nome}`, { exact: true });
const irRevisar = (page) => page.getByRole('link', { name: /^Revisar pedido \(/ });
const enviar = (page) => page.getByRole('button', { name: 'Enviar pedido' });
const rascunho = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('rascunho')));
const esperarItens = (page, n) => expect.poll(async () => (await rascunho(page))?.valor.itens.length).toBe(n);
async function montar(page, quantas = 1) {
  for (let i = 1; i <= quantas; i += 1) {
    await mais(page, 'Tomate italiano, Caixa').tap();
    await expect(campo(page, 'Tomate italiano, Caixa')).toHaveValue(String(i));
  }
}
async function revisar(page) {
  await irRevisar(page).tap();
  await estaNaTela(page, 'cliente', REVISAR);
  await expect(enviar(page)).toBeVisible();
  await expect(page.getByLabel('Data da entrega')).not.toHaveValue('');
}
// Tamanhos normais e, depois, a letra a 200%.
async function conferir(page, onde) {
  const moldura = () => expect(async () => expect(await problemasDaMoldura(page)).toEqual([]), onde).toPass({ timeout: 5000 });
  await expect(() => conferirTamanhos(page, { semRolar: false }), onde).toPass({ timeout: 5000 });
  await moldura();
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await moldura();
  const pequenos = await page.locator('button, a, input, select').evaluateAll((els) =>
    // Na caixa de marcar, a área de toque é o rótulo.
    els.map((el) => [el.getAttribute('aria-label') ?? el.innerText, (el.type === 'checkbox' ? el.closest('label') : el).getBoundingClientRect()]).filter(([, c]) => c.height && (c.height < 48 || c.width < 48 || c.left < 0 || c.right > 360)).map(([n]) => n)
  );
  expect([onde, pequenos]).toEqual([onde, []]);
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
}
// Com a pergunta aberta, só ela responde ao toque. Tamanhos normais e, depois, a letra a 200%.
async function conferirPergunta(page, onde) {
  for (const letra of ['', '200%']) {
    await page.evaluate((tamanho) => (document.documentElement.style.fontSize = tamanho), letra);
    const problemas = () =>
      page.getByRole('dialog').evaluate((d) => {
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

// Da tela Nota até a de emitir, e a emissão inteira, que acaba em Pedidos.
async function irEmitir(page) {
  await page.getByRole('link', { name: 'Emitir nota', exact: true }).tap();
  await estaNaTela(page, 'admin', EMITIR);
  await expect(page.getByLabel('Data da entrega')).toBeVisible();
}
async function emitirNota(page) {
  await irEmitir(page);
  await page.getByRole('button', { name: 'Emitir nota', exact: true }).tap();
  await estaNaTela(page, 'admin', ['Pedidos', '/equipe/pedidos/']);
}

module.exports = {
  CATALOGO, REVISAR, PEDIDO, EMITIR, LONGO, irEmitir, emitirNota, abrirLoja, principal, alerta, mais, campo, irRevisar, enviar, rascunho, esperarItens, montar, revisar, conferir, conferirPergunta,
};
