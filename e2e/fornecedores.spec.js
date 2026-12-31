// Etapa 1.10a: fornecedores e o aviso de CPF ou CNPJ, também em clientes, no celular do admin, com banco de verdade.
const { test, expect } = require('@playwright/test');
const { TEXTOS, abrirServidor, conferirTamanhos, problemasDaMoldura, esperarApp } = require('./helpers');
const { abrirContas, voltarParaFrente } = require('./contas');
const { estaNaTela, estaNoInicio, item, anotarQuadros } = require('./telas');

const FORNECEDORES = '/equipe/mais/fornecedores/';
const CLIENTES = '/equipe/mais/clientes/';
const TELA = { lista: ['Fornecedores', FORNECEDORES], novo: ['Novo fornecedor', `${FORNECEDORES}novo/`], ver: ['Fornecedor', `${FORNECEDORES}ver/`], editar: ['Editar fornecedor', `${FORNECEDORES}editar/`] };
const MUDOU = 'Este cadastro mudou depois que você abriu. Veja como ficou antes de salvar.';
const PARECE_ERRADO = 'Este CPF ou CNPJ parece errado. Confira. Você pode salvar assim mesmo.';

let contas;
let servidor;
const pessoas = {};
const sql = async (texto, valores) => (await contas.banco.pool.query(texto, valores)).rows;
test.beforeAll(async () => {
  contas = await abrirContas();
  servidor = await abrirServidor({ pool: contas.banco.pool });
  pessoas.admin = { ...contas.admin, caminho: await contas.novoLinkDoAdmin() };
  pessoas.socio = await contas.convidar('Sócio', 'admin');
  pessoas.funcionario = await contas.convidar('Ana', 'funcionario');
  pessoas.cliente = await contas.convidar('Bento', 'cliente');
  for (const pessoa of Object.values(pessoas)) await contas.criarPelaApi(servidor.url, pessoa);
});
test.afterEach(async ({ context }) => {
  await context.setOffline(false);
  servidor.antes = null;
});
test.afterAll(async () => {
  await servidor?.fechar();
  await contas?.banco.apagar();
});

// Nome que nenhum outro teste deste arquivo usa.
let ultimo = 0;
const novo = (nome) => `${nome} ${String((ultimo += 1)).padStart(3, '0')}`;
const criar = async (nome, { telefone = null, documento = null, ativo = true } = {}) =>
  (await sql('insert into fornecedores (nome, telefone, documento, ativo) values ($1, $2, $3, $4) returning id, nome', [nome, telefone, documento, ativo]))[0];
const criarCliente = async (nome, documento) => (await sql("insert into clientes (nome, telefone, documento) values ($1, '10900001234', $2) returning id, nome", [nome, documento]))[0];
const noBanco = async ({ id }) => (await sql('select nome, telefone, documento, ativo, versao from fornecedores where id = $1', [id]))[0];
const urlDe = ({ id }) => `${FORNECEDORES}editar/?fornecedor=${id}`;

async function abrir(page, context, caminho, pessoa = pessoas.admin) {
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  await page.goto(servidor.url + caminho);
}
// A outra região, a primeira, é do aviso de versão nova.
const regiao = (page) => page.getByRole('status').last();
const principal = (page) => page.getByRole('main');
const alerta = (page) => principal(page).getByRole('alert');
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const cartao = (page, nome) => principal(page).getByRole('link').filter({ has: page.getByText(nome, { exact: true }) });
const campo = (page, rotulo) => page.getByLabel(rotulo, { exact: true });
const nomeDele = (page) => campo(page, 'Nome do fornecedor');
const telefone = (page) => campo(page, 'Telefone (opcional)');
const documento = (page) => campo(page, 'CPF ou CNPJ (opcional)');
const busca = (page) => campo(page, 'Buscar fornecedor');
const pergunta = (page) => page.getByRole('dialog');
const parece = (page) => principal(page).getByText(PARECE_ERRADO, { exact: true });
const desativados = (page) => page.getByRole('heading', { name: 'Desativados', exact: true });
// Letra, toque, rolagem lateral e menu. Não serve com a pergunta aberta.
async function conferir(page, onde) {
  await conferirTamanhos(page, { semRolar: false });
  expect([onde, await problemasDaMoldura(page)]).toEqual([onde, []]);
}
async function naLista(page, aviso) {
  await estaNaTela(page, 'admin', TELA.lista);
  await expect(regiao(page)).toHaveText(aviso);
}
// Salvar, desativar e reativar voltam para o fornecedor.
async function noFornecedor(page, aviso) {
  await estaNaTela(page, 'admin', TELA.ver);
  await expect(regiao(page)).toHaveText(aviso);
}
// Da lista, passando pelo fornecedor.
async function editar(page, nome) {
  await cartao(page, nome).tap();
  await estaNaTela(page, 'admin', TELA.ver);
  await link(page, 'Editar dados').tap();
  await estaNaTela(page, 'admin', TELA.editar);
}
async function irParaALista(page) {
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', TELA.lista);
}
async function errou(page, alvo, texto) {
  await expect(alvo).toHaveAccessibleDescription(new RegExp(`^${texto}`));
  await expect(alvo).toBeFocused();
  await conferir(page, texto);
}

test('1 e 2: o caminho completo, do menu até desativar e reativar, sem tocar no vizinho', async ({ page, context }) => {
  const erros = [];
  page.on('pageerror', (err) => erros.push(err.message));
  page.on('console', (msg) => msg.type() === 'error' && erros.push(msg.text()));
  const vizinho = await criar(novo('Vizinho'), { telefone: '10955550000', documento: '529.982.247-25' });
  await abrir(page, context, '/');
  await estaNoInicio(page, 'admin');
  await item(page, 'Mais').tap();
  await link(page, 'Fornecedores').tap();
  await estaNaTela(page, 'admin', TELA.lista);
  await expect(cartao(page, vizinho.nome)).toHaveText(`${vizinho.nome}(10) 95555-0000Nada a pagar`);
  await conferir(page, 'lista');

  // Só com o nome.
  await link(page, 'Novo fornecedor').tap();
  await estaNaTela(page, 'admin', TELA.novo);
  await conferir(page, 'novo');
  const nome = novo('Seu João do Açaí');
  await nomeDele(page).fill(`  ${nome} `);
  await botao(page, 'Salvar').tap();
  await naLista(page, 'Fornecedor salvo.');
  await expect(cartao(page, nome)).toHaveText(`${nome}Nada a pagar`);
  const [joao] = await sql('select id from fornecedores where nome = $1', [nome]);
  expect(await noBanco(joao)).toEqual({ nome, telefone: null, documento: null, ativo: true, versao: 1 });

  await busca(page).fill('seu joao do ACAI');
  await expect(principal(page).getByRole('link', { name: 'Seu' })).toHaveCount(1);
  await expect(cartao(page, vizinho.nome)).toHaveCount(0);
  await editar(page, nome);
  await expect(page).toHaveURL(servidor.url + urlDe(joao));
  await expect(nomeDele(page)).toHaveValue(nome);
  await telefone(page).fill('(10) 3456-7890');
  await documento(page).fill('12.abc.345/01de-35');
  await conferir(page, 'editar');
  await botao(page, 'Salvar').tap();
  await noFornecedor(page, 'Fornecedor salvo.');
  await expect(principal(page)).toContainText('(10) 3456-7890');
  await expect(principal(page)).not.toContainText('12.abc.345');
  await irParaALista(page);
  expect(await noBanco(joao)).toEqual({ nome, telefone: '1034567890', documento: '12.abc.345/01de-35', ativo: true, versao: 2 });
  // A busca continua ao voltar, e o documento não aparece na lista.
  await expect(busca(page)).toHaveValue('seu joao do ACAI');
  await expect(cartao(page, nome)).toHaveText(`${nome}(10) 3456-7890Nada a pagar`);
  await busca(page).fill('3456 7890');
  await expect(cartao(page, nome)).toBeVisible();
  await busca(page).fill('xuxu');
  await expect(principal(page)).toContainText('Nenhum fornecedor encontrado para “xuxu”.');
  await busca(page).fill('');

  await editar(page, nome);
  await expect(telefone(page)).toHaveValue('(10) 3456-7890');
  await botao(page, 'Desativar fornecedor').tap();
  await expect(page.getByRole('dialog', { name: `Desativar ${nome}?` })).toBeVisible();
  await conferirTamanhos(page, { semRolar: false });
  await pergunta(page).getByRole('button', { name: 'Voltar' }).tap();
  await expect(pergunta(page)).toBeHidden();
  expect((await noBanco(joao)).ativo).toBe(true);
  await botao(page, 'Desativar fornecedor').tap();
  await pergunta(page).getByRole('button', { name: 'Desativar' }).tap();
  await noFornecedor(page, 'Fornecedor desativado.');
  await expect(principal(page)).toContainText('Este fornecedor está desativado.');
  await irParaALista(page);
  await expect(desativados(page)).toBeVisible();
  await conferir(page, 'lista com desativado');
  await editar(page, nome);
  await botao(page, 'Reativar fornecedor').tap();
  await noFornecedor(page, 'Fornecedor reativado.');
  await irParaALista(page);
  await expect(desativados(page)).toHaveCount(0);
  expect(await noBanco(joao)).toEqual({ nome, telefone: '1034567890', documento: '12.abc.345/01de-35', ativo: true, versao: 2 });
  expect(await noBanco(vizinho)).toEqual({ nome: vizinho.nome, telefone: '10955550000', documento: '529.982.247-25', ativo: true, versao: 1 });
  expect(erros).toEqual([]);
});

test('1: nome repetido, também de um desativado, e outros erros aparecem no campo, e nada some', async ({ page, context }) => {
  const existe = await criar(novo('Já existe'));
  await abrir(page, context, TELA.novo[1]);
  await botao(page, 'Salvar').tap();
  await errou(page, nomeDele(page), 'Preencha este campo.');
  await nomeDele(page).fill(` ${existe.nome.toUpperCase().replace('Á', 'a')}`);
  await telefone(page).fill('98765-4321');
  await botao(page, 'Salvar').tap();
  await errou(page, telefone(page), 'Digite o telefone com DDD.');
  await telefone(page).fill('(10) 90000-1234');
  await telefone(page).press('Enter');
  await errou(page, nomeDele(page), 'Já existe um fornecedor com este nome.');
  await expect(telefone(page)).toHaveValue('(10) 90000-1234');
  await sql('update fornecedores set ativo = false where id = $1', [existe.id]);
  await botao(page, 'Salvar').tap();
  await errou(page, nomeDele(page), 'Já existe um fornecedor desativado com este nome. Reative em vez de criar outro.');
  const outro = await criar(novo('Outro'));
  await page.goto(servidor.url + urlDe(outro));
  await nomeDele(page).fill(existe.nome);
  await botao(page, 'Salvar').tap();
  await errou(page, nomeDele(page), 'Já existe um fornecedor desativado com este nome. Reative em vez de criar outro.');
  expect(await noBanco(outro)).toMatchObject({ nome: outro.nome, versao: 1 });
});

test('2: dois admins editando o mesmo cadastro, em dois celulares: o segundo é avisado, vê como ficou e salva por cima do novo', async ({ page, context, browser }) => {
  const sitio = await criar(novo('Disputado'), { telefone: '10911112222' });
  await abrir(page, context, urlDe(sitio));
  await expect(nomeDele(page)).toHaveValue(sitio.nome);
  const outroCelular = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  try {
    const dele = await outroCelular.newPage();
    await abrir(dele, outroCelular, urlDe(sitio), pessoas.socio);
    await telefone(dele).fill('10933334444');
    await nomeDele(page).fill(`${sitio.nome} do tio`);
    await botao(dele, 'Salvar').tap();
    await noFornecedor(dele, 'Fornecedor salvo.');
    // Insistir não passa por cima.
    for (let vez = 0; vez < 2; vez += 1) {
      await botao(page, 'Salvar').tap();
      await expect(alerta(page)).toHaveText(MUDOU);
      await expect(nomeDele(page)).toHaveValue(`${sitio.nome} do tio`);
    }
    await conferir(page, 'conflito');
    expect(await noBanco(sitio)).toMatchObject({ nome: sitio.nome, telefone: '10933334444', versao: 2 });

    await context.setOffline(true);
    await botao(page, 'Ver como ficou').tap();
    await expect(page.getByText(`Não foi possível ver como ficou. ${TEXTOS.semInternet}`)).toBeVisible();
    await expect(nomeDele(page)).toHaveValue(`${sitio.nome} do tio`);
    await context.setOffline(false);
    await botao(page, 'Ver como ficou').tap();
    await expect(telefone(page)).toHaveValue('(10) 93333-4444');
    await expect(nomeDele(page)).toHaveValue(sitio.nome);
    await expect(alerta(page)).toHaveCount(0);
    await nomeDele(page).fill(`${sitio.nome} juntos`);
    await botao(page, 'Salvar').tap();
    await noFornecedor(page, 'Fornecedor salvo.');
    expect(await noBanco(sitio)).toMatchObject({ nome: `${sitio.nome} juntos`, telefone: '10933334444', versao: 3 });
    // O outro celular vê a mudança ao voltar para a frente.
    await voltarParaFrente(dele);
    await expect(dele.getByRole('heading', { name: `${sitio.nome} juntos`, exact: true })).toBeVisible();
  } finally {
    await outroCelular.close();
  }
});

test('sem internet: a lista já vista continua, "Salvar" e "Desativar" avisam e mantêm tudo, e funciona ao voltar', async ({ page, context }) => {
  const sitio = await criar(novo('Sem rede'));
  await abrir(page, context, FORNECEDORES);
  await expect(cartao(page, sitio.nome)).toBeVisible();
  await esperarApp(page);
  // O app guardado no aparelho atende da segunda abertura em diante.
  await page.reload();
  await editar(page, sitio.nome);
  await nomeDele(page).fill(`${sitio.nome} editado`);
  await telefone(page).fill('10944445555');
  await documento(page).fill('123');
  await context.setOffline(true);
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(parece(page)).toBeVisible();
  await conferir(page, 'sem internet ao salvar');
  await botao(page, 'Desativar fornecedor').tap();
  await pergunta(page).getByRole('button', { name: 'Desativar' }).tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  await pergunta(page).getByRole('button', { name: 'Voltar' }).tap();
  expect(await noBanco(sitio)).toMatchObject({ nome: sitio.nome, ativo: true, versao: 1 });
  await context.setOffline(false);
  await expect(nomeDele(page)).toHaveValue(`${sitio.nome} editado`);
  await expect(telefone(page)).toHaveValue('10944445555');
  await expect(documento(page)).toHaveValue('123');
  await botao(page, 'Salvar').tap();
  await noFornecedor(page, 'Fornecedor salvo.');
  expect(await noBanco(sitio)).toMatchObject({ nome: `${sitio.nome} editado`, telefone: '10944445555', documento: '123', versao: 2 });

  await irParaALista(page);
  await expect(cartao(page, `${sitio.nome} editado`)).toBeVisible();
  await context.setOffline(true);
  await item(page, 'Pedidos').tap();
  await estaNoInicio(page, 'admin');
  await item(page, 'Mais').tap();
  await link(page, 'Fornecedores').tap();
  await expect(alerta(page)).toHaveText('Não foi possível atualizar. A lista pode estar antiga.');
  await expect(cartao(page, `${sitio.nome} editado`)).toBeVisible();
  await conferir(page, 'lista antiga');
});

test('resposta que se perde e toque duplo: nunca há dois cadastros', async ({ page, context }) => {
  await abrir(page, context, TELA.novo[1]);
  const nome = novo('Resposta perdida');
  await nomeDele(page).fill(nome);
  // O servidor grava, mas a resposta não chega.
  servidor.antes = (req, res) => {
    if (req.method === 'POST' && req.url === '/api/fornecedores') res.end = () => res.destroy();
    return false;
  };
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  servidor.antes = null;
  await botao(page, 'Salvar').tap();
  await errou(page, nomeDele(page), 'Já existe um fornecedor com este nome.');

  const outro = novo('Toque duplo');
  await nomeDele(page).fill(outro);
  const antes = servidor.pedidos.length;
  await botao(page, 'Salvar').evaluate((b) => { b.click(); b.click(); });
  await naLista(page, 'Fornecedor salvo.');
  expect(servidor.pedidos.slice(antes).filter(({ metodo }) => metodo === 'POST')).toHaveLength(1);
  expect(await sql('select nome, versao from fornecedores where nome in ($1, $2) order by nome', [nome, outro])).toEqual([{ nome, versao: 1 }, { nome: outro, versao: 1 }]);
});

test('3: cliente e funcionário não veem nenhuma tela de fornecedores, mesmo com o id certo, e a API não é nem chamada', async ({ page, context }) => {
  const sitio = await criar(novo('Secreto'), { telefone: '10977776666' });
  const vistos = await anotarQuadros(context);
  for (const papel of ['cliente', 'funcionario']) {
    await contas.entrarPelaApi(context, servidor.url, pessoas[papel]);
    const antes = servidor.pedidos.length;
    for (const caminho of [FORNECEDORES, TELA.novo[1], urlDe(sitio), `${TELA.ver[1]}?id=${sitio.id}`, `${FORNECEDORES}pagar/?fornecedor=${sitio.id}`, `${FORNECEDORES}estornar/?fornecedor=${sitio.id}&pagamento=${sitio.id}`]) {
      await page.goto(servidor.url + caminho);
      await estaNoInicio(page, papel);
    }
    expect(servidor.pedidos.slice(antes).filter(({ url }) => url.startsWith('/api/fornecedores'))).toEqual([]);
  }
  expect(vistos.join('\n')).not.toMatch(/Secreto|77776666|Nome do fornecedor|Buscar fornecedor|Falta pagar|Nada a pagar|Valor pago/);
});

// O aviso, igual nos dois cadastros.
const CADASTROS = [
  {
    coisa: 'fornecedor', novo: TELA.novo[1], tabela: 'fornecedores', dica: '', salvo: 'Fornecedor salvo.', existente: async (nome, doc) => urlDe(await criar(nome, { documento: doc })),
    preencher: (page, nome) => nomeDele(page).fill(nome),
  },
  {
    coisa: 'cliente', novo: `${CLIENTES}novo/`, tabela: 'clientes', dica: ' Não é preciso para vender.', salvo: 'Cliente salvo.',
    existente: async (nome, doc) => `${CLIENTES}editar/?cliente=${(await criarCliente(nome, doc)).id}`,
    async preencher(page, nome) {
      await campo(page, 'Nome do cliente').fill(nome);
      await campo(page, 'Telefone de contato').fill('10900001234');
    },
  },
];
for (const { coisa, novo: telaNova, tabela, dica, salvo, existente, preencher } of CADASTROS) {
  const guardado = async (nome) => (await sql(`select documento from ${tabela} where nome = $1`, [nome])).map((l) => l.documento);

  test(`5: ${coisa}: com "123" e o foco no campo, um só toque em "Salvar" grava, também com o dedo demorando`, async ({ page, context }) => {
    await contas.entrarPelaApi(context, servidor.url, pessoas.admin);
    const cdp = await context.newCDPSession(page);
    const dedo = async (demora, { x, y }) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await page.waitForTimeout(demora);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    // O mouse tira o foco ao apertar, antes de soltar: é onde o botão poderia sair do lugar.
    const mouse = async (demora, { x, y }) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.waitForTimeout(demora);
      await page.mouse.up();
    };
    for (const letra of ['', '200%']) {
      for (const [como, tocar, demora] of [['toque rápido', dedo, 0], ['toque demorado', dedo, 350], ['mouse', mouse, 150]]) {
        await page.goto(servidor.url + telaNova);
        const nome = novo('Um toque');
        await preencher(page, nome);
        await page.evaluate((t) => (document.documentElement.style.fontSize = t), letra);
        await documento(page).tap();
        await documento(page).pressSequentially('123');
        await expect(documento(page)).toBeFocused();
        await expect(parece(page)).toHaveCount(0);
        const salvar = botao(page, 'Salvar');
        await salvar.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await expect(documento(page)).toBeFocused();
        const { x, y, height } = await salvar.boundingBox();
        // Perto da borda de cima, onde sair do lugar mais atrapalha.
        await tocar(demora, { x: x + 40, y: y + Math.min(8, height / 2) });
        await expect(regiao(page), `${como} ${letra}`).toHaveText(salvo);
        expect([como, letra, await guardado(nome)]).toEqual([como, letra, ['123']]);
      }
    }
  });

  test(`4, 5 e 7: ${coisa}: o aviso ao sair do campo, ligado a ele, sem segurar o foco nem o teclado, e o texto fica como foi digitado`, async ({ page, context }) => {
    await abrir(page, context, telaNova);
    const nome = novo('Pelo teclado');
    await preencher(page, nome);
    for (const certo of ['529.982.247-25', '52998224725', '11.222.333/0001-81', '12.ABC.345/01DE-35', '12abc34501de35', '']) {
      await documento(page).fill('123');
      await documento(page).press('Tab');
      await expect(parece(page)).toBeVisible();
      await expect(botao(page, 'Salvar')).toBeFocused();
      await expect(documento(page)).toHaveAccessibleDescription(PARECE_ERRADO + dica);
      await documento(page).fill(certo);
      await expect(parece(page)).toHaveCount(0);
      await documento(page).press('Tab');
      // Mais do que a espera do aviso.
      await page.waitForTimeout(500);
      expect([certo, await parece(page).count()]).toEqual([certo, 0]);
      await expect(documento(page)).toHaveAccessibleDescription(dica.trim());
    }
    const digitado = '529.982.247-24';
    await documento(page).fill(digitado);
    await documento(page).press('Tab');
    await expect(parece(page)).toBeVisible();
    await expect(documento(page)).toHaveValue(digitado);
    await expect(documento(page)).not.toHaveAttribute('aria-invalid');
    await expect(alerta(page)).toHaveCount(0);
    // Para o leitor de tela: o aviso está em uma região que ele acompanha, e o campo o descreve.
    await expect(parece(page).locator('xpath=ancestor::*[@aria-live="polite"]')).toHaveCount(1);
    await page.keyboard.press('Shift+Tab');
    await expect(documento(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(regiao(page)).toHaveText(salvo);
    expect(await guardado(nome)).toEqual([digitado]);
  });

  test(`7: ${coisa}: o aviso cabe em 360 px e com a letra a 200%, ao abrir a edição, e o que tem foco nunca fica escondido`, async ({ page, context }) => {
    const caminho = await existente(novo('Errado'), '11111111111111111111');
    await abrir(page, context, caminho);
    await expect(documento(page)).toHaveAccessibleDescription(PARECE_ERRADO + dica);
    await expect(documento(page)).not.toBeFocused();
    await conferir(page, 'aviso');
    for (const letra of ['', '200%']) {
      await page.evaluate((t) => (document.documentElement.style.fontSize = t), letra);
      expect([letra, await problemasDaMoldura(page)]).toEqual([letra, []]);
      const medida = await parece(page).evaluate((p) => {
        const { left, right } = p.getBoundingClientRect();
        return { cabe: p.scrollWidth <= p.clientWidth && p.scrollHeight <= p.clientHeight + 1, naTela: left >= 0 && right <= innerWidth, rola: document.documentElement.scrollWidth > innerWidth };
      });
      expect([letra, medida]).toEqual([letra, { cabe: true, naTela: true, rola: false }]);
      // Depois do aviso, o próximo do teclado aparece inteiro acima do menu.
      await documento(page).focus();
      await page.keyboard.press('Tab');
      await expect(botao(page, 'Salvar')).toBeFocused();
      const sobra = await botao(page, 'Salvar').evaluate((b) => document.querySelector('nav').parentElement.getBoundingClientRect().top - b.getBoundingClientRect().bottom);
      expect(sobra).toBeGreaterThanOrEqual(0);
    }
  });
}
