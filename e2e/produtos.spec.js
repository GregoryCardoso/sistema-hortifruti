// Fatia 1.1, critérios 16 e 21 a 29: unidades e produtos no celular do admin, com banco e fotos de verdade.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { TEXTOS, abrirServidor, conferirTamanhos, problemasDaMoldura, esperarApp } = require('./helpers');
const { SENHA, abrirContas, entrar, estaDentro, estaFora, sair, voltarParaFrente } = require('./contas');
const { SEGREDO, comoDoCelular, desenhar, olhar } = require('./fotos');
const { titulo, estaNaTela, estaNoInicio, item, anotarQuadros } = require('./telas');

const PRODUTOS = '/equipe/mais/produtos/';
const UNIDADES = '/equipe/mais/unidades/';
const LISTA = { produtos: ['Produtos', PRODUTOS], unidades: ['Unidades', UNIDADES] };
const NAO_ENVIADA = 'O produto foi salvo, mas a foto não foi enviada. Toque em Salvar para tentar de novo.';
const NAO_RETIRADA = 'O produto foi salvo, mas a foto não foi retirada. Toque em Salvar para tentar de novo.';

let contas;
let servidor;
let cookie;
const pessoas = {};
const sql = async (texto, valores) => (await contas.banco.pool.query(texto, valores)).rows;
test.beforeAll(async () => {
  contas = await abrirContas();
  servidor = await abrirServidor({ pool: contas.banco.pool });
  pessoas.admin = { ...contas.admin, caminho: await contas.novoLinkDoAdmin() };
  pessoas.socio = await contas.convidar('Sócio', 'admin');
  pessoas.cliente = await contas.convidar('Bento', 'cliente');
  for (const pessoa of Object.values(pessoas)) await contas.criarPelaApi(servidor.url, pessoa);
  const res = await fetch(`${servidor.url}/api/sessao`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: servidor.url }, body: JSON.stringify({ telefone: pessoas.socio.telefone, senha: SENHA }),
  });
  cookie = /sessao=[^;]+/.exec(res.headers.get('set-cookie'))[0];
});
test.afterEach(async ({ context }) => {
  await context.setOffline(false);
  servidor.antes = null;
});
test.afterAll(async () => {
  await servidor?.fechar();
  await contas?.banco.apagar();
});

// O sócio, em outro aparelho, direto pela API.
async function api(metodo, url, corpo) {
  const foto = Buffer.isBuffer(corpo);
  const res = await fetch(`${servidor.url}/api${url}`, {
    method: metodo, headers: { Origin: servidor.url, Cookie: cookie, 'Content-Type': foto ? 'image/jpeg' : 'application/json' }, body: foto ? corpo : corpo && JSON.stringify(corpo),
  });
  const { data, error } = await res.json();
  return { status: res.status, ...data, error };
}
// Nome que nenhum outro teste deste arquivo usa.
let ultimo = 0;
const novo = (nome) => `${nome} ${(ultimo += 1)}`;
const unidade = async (nome) => (await sql('select id as "unidadeId", nome from unidades where nome = $1', [nome]))[0];
async function criarProduto(nome, dados = {}) {
  const { produto } = await api('POST', '/produtos', { nome, disponivel: true, unidades: [{ unidadeId: (await unidade('Kg')).unidadeId, principal: true }], ...dados });
  return produto;
}
const arquivos = () => (fs.existsSync(path.join(servidor.pastaDeFotos, 'produtos')) ? fs.readdirSync(path.join(servidor.pastaDeFotos, 'produtos')) : []);
const pedidosDe = (metodo, inicio = '/api/') => servidor.pedidos.filter((p) => p.metodo === metodo && p.url.startsWith(inicio));
const noBanco = async (nome) => (await sql('select * from produtos where nome = $1', [nome]))[0];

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
const nomeDoProduto = (page) => campo(page, 'Nome do produto');
const estaNaLista = (page, qual, aviso) =>
  Promise.all([estaNaTela(page, 'admin', LISTA[qual]), aviso ? expect(regiao(page)).toHaveText(aviso) : null]);
async function escolher(page, buffer, { name = 'foto.jpg', mimeType = 'image/jpeg' } = {}) {
  const abrindo = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /^(Escolher|Trocar) foto$/ }).tap();
  await (await abrindo).setFiles({ name, mimeType, buffer });
}
// Segura as escritas até `soltar`. `presas` diz quantas chegaram.
function segurar(metodo, trecho) {
  const presas = [];
  servidor.antes = (req, res) => req.method === metodo && req.url.includes(trecho) && presas.push([req, res]) > 0;
  return {
    presas,
    soltar() {
      servidor.antes = null;
      for (const [req, res] of presas) servidor.responder(req, res);
    },
  };
}
// O servidor grava, mas a resposta não chega.
const perderResposta = (metodo, trecho) => {
  servidor.antes = (req, res) => {
    if (req.method === metodo && req.url.includes(trecho)) res.end = () => res.destroy();
    return false;
  };
};
const tocarEm = async (page, alvo) => {
  const { x, y, width, height } = await alvo.boundingBox();
  await page.touchscreen.tap(x + width / 2, y + height / 2);
};

test('22: o caminho completo do admin, do menu até desativar e reativar', async ({ page, context }) => {
  const erros = [];
  page.on('pageerror', (err) => erros.push(err.message));
  page.on('console', (msg) => msg.type() === 'error' && erros.push(msg.text()));
  await abrir(page, context, '/');
  await estaNoInicio(page, 'admin');
  await item(page, 'Mais').tap();
  await link(page, 'Unidades').tap();
  await estaNaLista(page, 'unidades');
  await link(page, 'Nova unidade').tap();
  await estaNaTela(page, 'admin', ['Nova unidade', `${UNIDADES}nova/`]);
  await campo(page, 'Nome da unidade').fill('  Engradado ');
  await conferirTamanhos(page);
  await botao(page, 'Salvar').tap();
  await estaNaLista(page, 'unidades', 'Unidade salva.');
  await expect(cartao(page, 'Engradado')).toBeVisible();
  await conferirTamanhos(page, { semRolar: false });
  // `replace`: voltar não reabre o formulário vazio.
  await link(page, 'Voltar').tap();
  await expect(regiao(page)).toHaveText('');
  await link(page, 'Produtos').tap();
  await link(page, 'Novo produto').tap();
  await expect(titulo(page)).toHaveText('Novo produto');

  const antes = servidor.pedidos.length;
  await escolher(page, await desenhar(page, { largura: 400, altura: 300 }));
  await expect(page.getByAltText('Foto do produto')).toBeVisible();
  await nomeDoProduto(page).fill('Pimentão amarelo');
  await campo(page, 'Categoria (opcional)').selectOption('Nova categoria');
  await campo(page, 'Nome da nova categoria').fill('Legumes de verão');
  await campo(page, 'Engradado').tap();
  await expect(campo(page, 'Unidade principal')).toHaveCount(0);
  await campo(page, 'Conteúdo: Engradado (opcional)').fill('12 kg');
  await campo(page, 'Kg').tap();
  await expect(campo(page, 'Unidade principal')).toHaveValue((await unidade('Engradado')).unidadeId);
  await expect(page.getByText('É a que aparece primeiro no catálogo.')).toBeVisible();
  await conferirTamanhos(page, { semRolar: false });
  expect(servidor.pedidos.slice(antes).filter((p) => p.metodo !== 'GET')).toEqual([]);
  await botao(page, 'Salvar').tap();
  await estaNaLista(page, 'produtos', 'Produto salvo.');
  await expect(cartao(page, 'Pimentão amarelo')).toHaveText('Pimentão amareloLegumes de verãoEngradado (12 kg), Kg');
  const foto = cartao(page, 'Pimentão amarelo').locator('img');
  await expect.poll(() => foto.evaluate((img) => img.complete && img.naturalWidth)).toBe(400);
  await conferirTamanhos(page, { semRolar: false });

  await campo(page, 'Buscar produto').fill('PIMENTAO  verao');
  await expect(principal(page).getByRole('link')).toHaveCount(1);
  await cartao(page, 'Pimentão amarelo').tap();
  await estaNaTela(page, 'admin', ['Editar produto', `${PRODUTOS}editar/`]);
  await expect(nomeDoProduto(page)).toHaveValue('Pimentão amarelo');
  await expect(nomeDoProduto(page)).toHaveAccessibleDescription('Pedidos e notas que já existem continuam com o nome antigo.');
  await expect(campo(page, 'Categoria (opcional)')).toHaveValue('existe:Legumes de verão');
  await expect(campo(page, 'Conteúdo: Engradado (opcional)')).toHaveValue('12 kg');
  await campo(page, 'Unidade principal').selectOption('Kg');
  await campo(page, 'Em falta').tap();
  await expect(campo(page, 'Em falta')).toHaveAccessibleDescription('Aparece no catálogo, mas não pode ser pedido.');
  await botao(page, 'Salvar').tap();
  await estaNaLista(page, 'produtos', 'Produto salvo.');
  // A busca continua, e a principal agora vem primeiro.
  await expect(campo(page, 'Buscar produto')).toHaveValue('PIMENTAO  verao');
  await expect(cartao(page, 'Pimentão amarelo')).toHaveText('Pimentão amareloLegumes de verãoKg, Engradado (12 kg)Em falta');

  await cartao(page, 'Pimentão amarelo').tap();
  await botao(page, 'Desativar produto').tap();
  const pergunta = page.getByRole('dialog', { name: 'Desativar Pimentão amarelo?' });
  await expect(pergunta).toHaveAccessibleDescription('Ele sai do catálogo. Pedidos e notas que já têm este produto não mudam. Você pode reativar quando quiser.');
  await conferirTamanhos(page, { semRolar: false });
  await pergunta.getByRole('button', { name: 'Desativar' }).tap();
  await estaNaLista(page, 'produtos', 'Produto desativado.');
  await expect(page.getByRole('heading', { name: 'Desativados', exact: true })).toBeVisible();

  // A unidade só pode ser desativada depois de o produto sair.
  await cartao(page, 'Pimentão amarelo').tap();
  await botao(page, 'Reativar produto').tap();
  await estaNaLista(page, 'produtos', 'Produto reativado.');
  await page.goto(`${servidor.url}${UNIDADES}editar/?id=${(await unidade('Engradado')).unidadeId}`);
  await botao(page, 'Desativar unidade').tap();
  const daUnidade = page.getByRole('dialog', { name: 'Desativar Engradado?' });
  await expect(daUnidade).toHaveAccessibleDescription('Ela sai das opções ao cadastrar produtos. Você pode reativar quando quiser.');
  await daUnidade.getByRole('button', { name: 'Desativar' }).tap();
  await expect(daUnidade.getByRole('alert')).toHaveText('Pimentão amarelo usa esta unidade. Troque a unidade dele antes de desativar.');
  await daUnidade.getByRole('button', { name: 'Voltar' }).tap();
  await api('PATCH', `/produtos/${(await noBanco('Pimentão amarelo')).id}`, { ativo: false });
  await botao(page, 'Desativar unidade').tap();
  await expect(daUnidade.getByRole('alert')).toHaveCount(0);
  await daUnidade.getByRole('button', { name: 'Desativar' }).tap();
  await estaNaLista(page, 'unidades', 'Unidade desativada.');
  await expect(page.getByRole('heading', { name: 'Desativadas' })).toBeVisible();

  // Produto com unidade desativada: não reativa, e a tela mostra qual é.
  await page.goto(`${servidor.url}${PRODUTOS}editar/?id=${(await noBanco('Pimentão amarelo')).id}`);
  await expect(campo(page, 'Engradado (desativada)')).toBeChecked();
  await botao(page, 'Reativar produto').tap();
  await expect(alerta(page)).toHaveText('A unidade Engradado está desativada. Escolha outra ou reative a unidade.');
  await conferirTamanhos(page, { semRolar: false });
  await link(page, 'Voltar').tap();
  // Espera a lista abrir: um segundo toque na mesma tela não volta mais uma.
  await expect(page.getByRole('heading', { name: 'Produtos', level: 1 })).toBeVisible();
  await link(page, 'Voltar').tap();
  await link(page, 'Unidades').tap();
  await cartao(page, 'Engradado').tap();
  await botao(page, 'Reativar unidade').tap();
  await estaNaLista(page, 'unidades', 'Unidade reativada.');
  // As duas recusas esperadas aparecem no console do navegador como 409. Nada além delas.
  expect(erros.filter((texto) => !/status of 409/.test(texto))).toEqual([]);
});

test('21: foto deitada do celular aparece em pé, com 800 px e sem localização; PNG transparente fica branco', async ({ page, context }) => {
  await abrir(page, context, `${PRODUTOS}novo/`);
  const nome = novo('Foto deitada');
  await nomeDoProduto(page).fill(nome);
  await campo(page, 'Kg').tap();
  const entrada = page.locator('input[type=file]');
  expect(await entrada.evaluate((e) => [e.accept, e.hasAttribute('capture')])).toEqual(['image/*', false]);

  const celular = comoDoCelular(await desenhar(page, { largura: 2400, altura: 1800 }));
  expect(celular.includes(SEGREDO)).toBe(true);
  await escolher(page, celular);
  const previa = page.getByAltText('Foto do produto');
  const EM_PE = { tamanho: [600, 800], cantos: ['azul', 'vermelho', 'amarelo', 'verde'] };
  expect(await olhar(page, await previa.getAttribute('src'))).toEqual(EM_PE);
  await botao(page, 'Salvar').tap();
  await estaNaLista(page, 'produtos', 'Produto salvo.');
  const caminho = (await noBanco(nome)).foto_path;
  expect(await olhar(page, `/api/fotos/${caminho}`)).toEqual(EM_PE);
  const guardada = fs.readFileSync(path.join(servidor.pastaDeFotos, caminho));
  expect([guardada.includes(SEGREDO), guardada.includes('Exif')]).toEqual([false, false]);

  // Trocar por um PNG com fundo transparente. Pequena, não é ampliada.
  await cartao(page, nome).tap();
  await escolher(page, await desenhar(page, { largura: 300, altura: 200, tipo: 'image/png', cantos: ['verde', null, null, null] }), { name: 'x.png', mimeType: 'image/png' });
  await expect(previa).toHaveAttribute('src', /^blob:/);
  await botao(page, 'Salvar').tap();
  await estaNaLista(page, 'produtos', 'Produto salvo.');
  const nova = (await noBanco(nome)).foto_path;
  expect(await olhar(page, `/api/fotos/${nova}`)).toEqual({ tamanho: [300, 200], cantos: ['verde', 'branco', 'branco', 'branco'] });
  expect(arquivos()).not.toContain(path.basename(caminho));
});

test('21: arquivo que não abre avisa e mantém o formulário e a foto de antes', async ({ page, context }) => {
  await abrir(page, context, `${PRODUTOS}novo/`);
  await nomeDoProduto(page).fill('Mantido');
  await campo(page, 'Kg').tap();
  const conferirMantido = async () => {
    await expect(alerta(page)).toHaveText('Este aparelho não abre esta foto. Escolha uma em JPG ou PNG, ou tire uma foto agora.');
    await expect(nomeDoProduto(page)).toHaveValue('Mantido');
    await expect(campo(page, 'Kg')).toBeChecked();
    await conferirTamanhos(page, { semRolar: false });
  };
  await escolher(page, Buffer.from('isto não é uma foto'), { name: 'foto.heic', mimeType: 'image/heic' });
  await conferirMantido();
  await escolher(page, await desenhar(page, { largura: 90, altura: 90 }));
  await expect(alerta(page)).toHaveCount(0);
  const url = await page.getByAltText('Foto do produto').getAttribute('src');
  await escolher(page, (await desenhar(page, { largura: 90, altura: 90 })).subarray(0, 40));
  await conferirMantido();
  await expect(page.getByAltText('Foto do produto')).toHaveAttribute('src', url);
  await botao(page, 'Tirar foto do produto').tap();
  await expect(alerta(page)).toHaveCount(0);
  await expect(page.getByAltText('Foto do produto')).toHaveCount(0);
});

test('16: foto suja enviada direto para a API é guardada limpa e continua abrindo', async ({ page, context }) => {
  await abrir(page, context, PRODUTOS);
  const { id } = await criarProduto(novo('Direto na API'));
  const suja = comoDoCelular(await desenhar(page, { largura: 1200, altura: 900 }));
  const { produto } = await api('PUT', `/produtos/${id}/foto`, suja);
  const bytes = Buffer.from(await (await fetch(servidor.url + produto.fotoUrl)).arrayBuffer());
  expect([bytes.includes(SEGREDO), bytes.includes('Exif'), bytes.length < suja.length]).toEqual([false, false, true]);
  // Sem a orientação, aparece como foi gravada. A tela já envia em pé.
  expect(await olhar(page, produto.fotoUrl)).toEqual({ tamanho: [1200, 900], cantos: ['vermelho', 'verde', 'azul', 'amarelo'] });
  // Progressiva, com vários desenhos dentro, e outros formatos do navegador.
  expect((await api('PUT', `/produtos/${id}/foto`, await desenhar(page, { largura: 50, altura: 50, tipo: 'image/png' }))).error.code).toBe('FOTO_INVALIDA');
  expect((await api('PUT', `/produtos/${id}/foto`, await desenhar(page, { largura: 50, altura: 50, tipo: 'image/webp' }))).error.code).toBe('FOTO_INVALIDA');
});

test('23: todos os estados das telas, com os textos definidos e os tamanhos certos', async ({ page, context }) => {
  await contas.entrarPelaApi(context, servidor.url, pessoas.admin);
  const conferir = async (texto) => {
    await expect(principal(page)).toContainText(texto);
    await conferirTamanhos(page, { semRolar: false });
    expect([texto, await problemasDaMoldura(page)]).toEqual([texto, []]);
  };
  const responder = (caminho, resposta) => page.route((url) => url.pathname === `/api${caminho}`, resposta);
  const json = (data) => (route) => route.fulfill({ json: { success: true, data } });
  for (const [lista, caminho, vazia] of [['produtos', PRODUTOS, 'Nenhum produto cadastrado.'], ['unidades', UNIDADES, 'Nenhuma unidade cadastrada.']]) {
    let soltar;
    const espera = new Promise((resolve) => (soltar = resolve));
    await responder(`/${lista}`, async (route) => {
      await espera;
      await route.fulfill({ json: { success: true, data: { [lista]: [] } } });
    });
    await page.goto(servidor.url + caminho);
    await conferir('Carregando...');
    soltar();
    await conferir(vazia);
    await page.unrouteAll({ behavior: 'wait' });

    await responder(`/${lista}`, (route) => route.fulfill({ status: 500, json: { success: false, error: { code: 'ERRO_INTERNO', message: 'Algo deu errado. Tente de novo.' } } }));
    await page.reload();
    await conferir(TEXTOS.foraDoAr);
    await page.unrouteAll({ behavior: 'wait' });
    await responder(`/${lista}`, (route) => route.abort());
    await botao(page, 'Tentar de novo').tap();
    await conferir(TEXTOS.semInternet);
    await page.unrouteAll({ behavior: 'wait' });
    await botao(page, 'Tentar de novo').tap();
    await expect(botao(page, 'Tentar de novo')).toHaveCount(0);
  }

  await criarProduto(novo('Qualquer'));
  await page.goto(servidor.url + PRODUTOS);
  await campo(page, 'Buscar produto').fill('  <b>xuxu</b> ');
  await conferir('Nenhum produto encontrado para “<b>xuxu</b>”.');
  for (const [caminho, texto, voltar, lista] of [
    [`${PRODUTOS}editar/`, 'Produto não encontrado.', 'Ver produtos', 'produtos'], [`${PRODUTOS}editar/?id=x`, 'Produto não encontrado.', 'Ver produtos', 'produtos'],
    [`${PRODUTOS}editar/?id=00000000-0000-4000-8000-000000000000`, 'Produto não encontrado.', 'Ver produtos', 'produtos'],
    [`${UNIDADES}editar/`, 'Unidade não encontrada.', 'Ver unidades', 'unidades'], [`${UNIDADES}editar/?id=x`, 'Unidade não encontrada.', 'Ver unidades', 'unidades'],
  ]) {
    await page.goto(servidor.url + caminho);
    await conferir(texto);
    await expect(botao(page, 'Salvar')).toHaveCount(0);
    await link(page, voltar).tap();
    await estaNaLista(page, lista);
  }
  await responder('/unidades', json({ unidades: [{ id: 'x', nome: 'Velha', ativo: false }] }));
  await page.goto(`${servidor.url}${PRODUTOS}novo/`);
  await conferir('Cadastre uma unidade antes, em Mais, Unidades.');
  await expect(botao(page, 'Salvar')).toHaveCount(0);
});

test('23: erros de preenchimento aparecem no campo, com o foco, e nada some', async ({ page, context }) => {
  const existe = novo('Já existe');
  await criarProduto(existe);
  await abrir(page, context, `${PRODUTOS}novo/`);
  await botao(page, 'Salvar').tap();
  await expect(nomeDoProduto(page)).toHaveAccessibleDescription('Preencha este campo.');
  await expect(nomeDoProduto(page)).toBeFocused();
  await nomeDoProduto(page).fill(` ${existe.toUpperCase()}`);
  await botao(page, 'Salvar').tap();
  const grupo = page.getByRole('group', { name: 'Unidades' });
  await expect(grupo).toHaveAccessibleDescription('Escolha ao menos uma unidade.');
  await expect(grupo).toBeFocused();
  await campo(page, 'Caixa').tap();
  await campo(page, 'Conteúdo: Caixa (opcional)').fill('20 kg');
  await campo(page, 'Categoria (opcional)').selectOption('Nova categoria');
  await botao(page, 'Salvar').tap();
  await expect(campo(page, 'Nome da nova categoria')).toHaveAccessibleDescription('Preencha este campo.');
  await expect(campo(page, 'Nome da nova categoria')).toBeFocused();
  await campo(page, 'Nome da nova categoria').fill('--');
  await botao(page, 'Salvar').tap();
  await expect(campo(page, 'Nome da nova categoria')).toHaveAccessibleDescription('Os dados enviados estão com erro.');
  await expect(campo(page, 'Nome da nova categoria')).toBeFocused();
  await campo(page, 'Nome da nova categoria').fill('Raras');
  // Enter no campo também envia.
  await nomeDoProduto(page).press('Enter');
  await expect(nomeDoProduto(page)).toHaveAccessibleDescription('Já existe um produto com este nome.');
  await expect(nomeDoProduto(page)).toBeFocused();
  await conferirTamanhos(page, { semRolar: false });
  await expect(campo(page, 'Conteúdo: Caixa (opcional)')).toHaveValue('20 kg');
  await expect(campo(page, 'Nome da nova categoria')).toHaveValue('Raras');
  // O campo não deixa passar do limite.
  await nomeDoProduto(page).fill('');
  await nomeDoProduto(page).pressSequentially('n'.repeat(85), { delay: 0 });
  expect((await nomeDoProduto(page).inputValue()).length).toBe(80);
});

test('24: com letra a 200% e nomes longos, menu e ação ocupam até 30% e nada fica cortado ou coberto', async ({ page, context }) => {
  const longo = `${novo('Abobrinha')} ${'italianíssima '.repeat(4)}`.trim();
  const produto = await criarProduto(longo, { categoria: 'Legumesextraordinariamentecompridosdemais', disponivel: false }).catch(() => null) ?? (await criarProduto(longo, { categoria: 'Legumesextraordinariamentecompridos', disponivel: false }));
  await contas.entrarPelaApi(context, servidor.url, pessoas.admin);
  const kg = await unidade('Kg');
  for (const caminho of [PRODUTOS, `${PRODUTOS}novo/`, `${PRODUTOS}editar/?id=${produto.id}`, UNIDADES, `${UNIDADES}nova/`, `${UNIDADES}editar/?id=${kg.unidadeId}`]) {
    await page.goto(servidor.url + caminho);
    await expect(principal(page).locator('input, a').first()).toBeAttached();
    expect([caminho, await problemasDaMoldura(page)]).toEqual([caminho, []]);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    expect([caminho, await problemasDaMoldura(page)]).toEqual([caminho, []]);
    const medida = await page.evaluate(() => {
      const base = document.querySelector('nav').parentElement;
      return { altura: base.getBoundingClientRect().height, toques: [...base.querySelectorAll('a')].map((a) => a.getBoundingClientRect().height) };
    });
    expect([caminho, medida.altura <= 740 * 0.3]).toEqual([caminho, true]);
    expect(Math.min(...medida.toques)).toBeGreaterThanOrEqual(48);
  }
  // A pergunta de desativar também cabe, com os dois botões alcançáveis.
  await page.goto(`${servidor.url}${PRODUTOS}editar/?id=${produto.id}`);
  await botao(page, 'Desativar produto').tap();
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  const pergunta = page.getByRole('dialog');
  expect(await pergunta.evaluate((d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth)).toBe(true);
  await pergunta.getByRole('button', { name: 'Voltar' }).tap();
  await expect(pergunta).toBeHidden();
});

test('25: toque duplo e Enter repetido enviam uma vez só, em todos os botões que gravam', async ({ page, context }) => {
  await abrir(page, context, `${UNIDADES}nova/`);
  const repetir = async (alvo, metodo, trecho, comTeclado = false) => {
    const { presas, soltar } = segurar(metodo, trecho);
    if (comTeclado) for (let i = 0; i < 3; i += 1) await page.keyboard.press('Enter');
    else {
      await alvo.evaluate((b) => { b.click(); b.click(); });
      await tocarEm(page, alvo);
      await page.keyboard.press('Enter');
    }
    await expect(alvo).toHaveAttribute('aria-busy', 'true');
    await page.waitForTimeout(150);
    expect([trecho, presas.length]).toEqual([trecho, 1]);
    soltar();
  };
  const nome = novo('Dupla');
  await campo(page, 'Nome da unidade').fill(nome);
  await repetir(botao(page, 'Salvar'), 'POST', '/api/unidades', true);
  await estaNaLista(page, 'unidades', 'Unidade salva.');
  await cartao(page, nome).tap();
  await botao(page, 'Desativar unidade').tap();
  await repetir(page.getByRole('dialog').getByRole('button', { name: 'Desativar' }), 'PATCH', '/api/unidades');
  await estaNaLista(page, 'unidades', 'Unidade desativada.');
  await cartao(page, nome).tap();
  await repetir(botao(page, 'Reativar unidade'), 'PATCH', '/api/unidades');
  await estaNaLista(page, 'unidades', 'Unidade reativada.');

  await page.goto(`${servidor.url}${PRODUTOS}novo/`);
  const produto = novo('Produto duplo');
  await nomeDoProduto(page).fill(produto);
  await campo(page, nome).tap();
  await repetir(botao(page, 'Salvar'), 'POST', '/api/produtos');
  await estaNaLista(page, 'produtos', 'Produto salvo.');
  expect(await sql('select versao from produtos where nome = $1', [produto])).toEqual([{ versao: 1 }]);
});

test('enquanto salva, nada muda na tela, e Salvar e Desativar não andam juntos', async ({ page, context }) => {
  const nome = novo('Preso');
  const { id } = await criarProduto(nome);
  await abrir(page, context, `${PRODUTOS}editar/?id=${id}`);
  await nomeDoProduto(page).fill(`${nome} B`);
  let preso = segurar('PUT', `/api/produtos/${id}`);
  await botao(page, 'Salvar').tap();
  await expect.poll(() => preso.presas.length).toBe(1);
  await tocarEm(page, nomeDoProduto(page));
  await page.keyboard.type('zzz');
  await tocarEm(page, campo(page, 'Em falta'));
  await tocarEm(page, botao(page, 'Desativar produto'));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(nomeDoProduto(page)).toHaveValue(`${nome} B`);
  await expect(campo(page, 'Em falta')).not.toBeChecked();
  preso.soltar();
  await estaNaLista(page, 'produtos', 'Produto salvo.');

  await api('PATCH', `/produtos/${id}`, { ativo: false });
  await page.goto(`${servidor.url}${PRODUTOS}editar/?id=${id}`);
  await expect(botao(page, 'Reativar produto')).toBeVisible();
  preso = segurar('PATCH', `/api/produtos/${id}`);
  await botao(page, 'Reativar produto').tap();
  await expect.poll(() => preso.presas.length).toBe(1);
  const antes = pedidosDe('PUT').length;
  await tocarEm(page, botao(page, 'Salvar'));
  await page.waitForTimeout(200);
  expect(pedidosDe('PUT')).toHaveLength(antes);
  preso.soltar();
  await estaNaLista(page, 'produtos', 'Produto reativado.');
});

test('26: foto que falha depois de salvar não cria outro produto, e a tentativa seguinte envia', async ({ page, context }) => {
  await abrir(page, context, `${PRODUTOS}novo/`);
  const nome = novo('Foto falhou');
  await escolher(page, await desenhar(page, { largura: 1000, altura: 500 }));
  await nomeDoProduto(page).fill(nome);
  await campo(page, 'Kg').tap();
  const criacoes = pedidosDe('POST', '/api/produtos').length;
  servidor.antes = (req, res) => {
    if (req.method !== 'PUT' || !req.url.endsWith('/foto')) return false;
    res.writeHead(500, { 'Content-Type': 'application/json' }).end('{"success":false,"error":{"code":"ERRO_INTERNO","message":"x"}}');
    return true;
  };
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(NAO_ENVIADA);
  await conferirTamanhos(page, { semRolar: false });
  expect((await noBanco(nome)).foto_path).toBeNull();
  await expect(page.getByAltText('Foto do produto')).toBeVisible();
  // Corrige o nome enquanto isso: também vale.
  await nomeDoProduto(page).fill(`${nome} ok`);
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(NAO_ENVIADA);
  servidor.antes = null;
  await botao(page, 'Salvar').tap();
  await estaNaLista(page, 'produtos', 'Produto salvo.');
  expect(pedidosDe('POST', '/api/produtos')).toHaveLength(criacoes + 1);
  expect(await sql('select versao, foto_path is not null as foto from produtos where nome like $1', [`${nome}%`])).toEqual([{ versao: 3, foto: true }]);
});

for (const caso of ['novo', 'editar']) {
  test(`resposta da foto perdida (${caso}): "Tirar foto do produto" apaga mesmo a que chegou`, async ({ page, context }) => {
    const nome = novo(`Perdida ${caso}`);
    await abrir(page, context, caso === 'novo' ? `${PRODUTOS}novo/` : `${PRODUTOS}editar/?id=${(await criarProduto(nome)).id}`);
    if (caso === 'novo') {
      await nomeDoProduto(page).fill(nome);
      await campo(page, 'Kg').tap();
    }
    await escolher(page, await desenhar(page, { largura: 100, altura: 100 }));
    perderResposta('PUT', '/foto');
    await botao(page, 'Salvar').tap();
    await expect(alerta(page)).toHaveText(NAO_ENVIADA);
    servidor.antes = null;
    const caminho = (await noBanco(nome)).foto_path;
    expect(arquivos()).toContain(path.basename(caminho));
    await botao(page, 'Tirar foto do produto').tap();
    await botao(page, 'Salvar').tap();
    await estaNaLista(page, 'produtos', 'Produto salvo.');
    expect((await noBanco(nome)).foto_path).toBeNull();
    expect(arquivos()).not.toContain(path.basename(caminho));
    await expect(cartao(page, nome).locator('img')).toHaveCount(0);
  });
}

test('falha ao retirar a foto: avisa, mantém a escolha e a tentativa seguinte retira', async ({ page, context }) => {
  const nome = novo('Retirar');
  await abrir(page, context, PRODUTOS);
  const { id } = await criarProduto(nome);
  await api('PUT', `/produtos/${id}/foto`, await desenhar(page, { largura: 100, altura: 100 }));
  const caminho = (await noBanco(nome)).foto_path;
  await page.goto(`${servidor.url}${PRODUTOS}editar/?id=${id}`);
  await botao(page, 'Tirar foto do produto').tap();
  await expect(botao(page, 'Escolher foto')).toBeVisible();
  servidor.antes = (req, res) => req.method === 'DELETE' && Boolean(res.destroy());
  await botao(page, 'Salvar').tap();
  // `destroy` devolve a resposta: o pedido foi cortado.
  await expect(alerta(page)).toHaveText(NAO_RETIRADA);
  await conferirTamanhos(page, { semRolar: false });
  expect((await noBanco(nome)).foto_path).toBe(caminho);
  await expect(page.getByAltText('Foto do produto')).toHaveCount(0);
  // Retirada que valeu sem a resposta chegar: repetir não é erro.
  perderResposta('DELETE', '/foto');
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(NAO_RETIRADA);
  servidor.antes = null;
  await botao(page, 'Salvar').tap();
  await estaNaLista(page, 'produtos', 'Produto salvo.');
  expect((await noBanco(nome)).foto_path).toBeNull();
  expect(arquivos()).not.toContain(path.basename(caminho));
});

test('prazo: a foto espera até 60 s, e o resto, 15 s', async ({ page, context }) => {
  await page.clock.install();
  const nome = novo('Lenta');
  const { id } = await criarProduto(nome);
  await abrir(page, context, `${PRODUTOS}editar/?id=${id}`);
  await escolher(page, await desenhar(page, { largura: 100, altura: 100 }));
  const foto = segurar('PUT', '/foto');
  await botao(page, 'Salvar').tap();
  await expect.poll(() => foto.presas.length).toBe(1);
  await page.clock.runFor(55_000);
  await expect(botao(page, 'Salvar')).toHaveAttribute('aria-busy', 'true');
  await expect(alerta(page)).toHaveCount(0);
  await page.clock.runFor(6_000);
  await expect(alerta(page)).toHaveText(NAO_ENVIADA);
  const dados = segurar('PUT', `/api/produtos/${id}`);
  await botao(page, 'Salvar').tap();
  await expect.poll(() => dados.presas.length).toBe(1);
  await page.clock.runFor(16_000);
  await expect(alerta(page)).toHaveText('O sistema demorou para responder. Tente de novo.');
  await expect(nomeDoProduto(page)).toHaveValue(nome);
});

test('duas pessoas editando: avisa, "Ver como ficou" pode falhar sem perder nada e depois traz o que foi salvo', async ({ page, context }) => {
  const nome = novo('Disputado');
  const { id, unidades } = await criarProduto(nome);
  await abrir(page, context, `${PRODUTOS}editar/?id=${id}`);
  await nomeDoProduto(page).fill(`${nome} do tio`);
  await api('PUT', `/produtos/${id}`, { nome: `${nome} do sócio`, disponivel: false, versao: 1, unidades: [{ unidadeId: unidades[0].unidadeId, principal: true }] });
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText('Este produto mudou depois que você abriu. Veja como ficou antes de salvar.');
  await conferirTamanhos(page, { semRolar: false });
  await context.setOffline(true);
  await botao(page, 'Ver como ficou').tap();
  const falha = page.getByText('Não foi possível ver como ficou. Sem conexão com o sistema. Confira sua internet.');
  await expect(falha).toBeVisible();
  // Junto do botão, à vista.
  const [caixa, doBotao] = [await falha.boundingBox(), await botao(page, 'Ver como ficou').boundingBox()];
  expect(doBotao.y - (caixa.y + caixa.height)).toBeLessThan(40);
  await expect(falha).toBeInViewport();
  await expect(nomeDoProduto(page)).toHaveValue(`${nome} do tio`);
  await context.setOffline(false);
  await botao(page, 'Ver como ficou').tap();
  await expect(nomeDoProduto(page)).toHaveValue(`${nome} do sócio`);
  await expect(campo(page, 'Em falta')).toBeChecked();
  await expect(alerta(page)).toHaveCount(0);
  await botao(page, 'Salvar').tap();
  await estaNaLista(page, 'produtos', 'Produto salvo.');
});

test('27: a pergunta prende o foco, começa em "Voltar", fecha com Esc e devolve o foco; o sucesso é anunciado', async ({ page, context }) => {
  const { id } = await criarProduto(novo('Pergunta'));
  await abrir(page, context, `${PRODUTOS}editar/?id=${id}`);
  // A região do aviso já existe antes do texto.
  await expect(regiao(page)).toBeAttached();
  await regiao(page).evaluate((el) => (el.dataset.mesma = 'sim'));
  const abrirPergunta = botao(page, 'Desativar produto');
  await abrirPergunta.tap();
  const pergunta = page.getByRole('dialog');
  await expect(pergunta.getByRole('button', { name: 'Voltar' })).toBeFocused();
  for (const tecla of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(tecla);
    // Fora da página (barra do navegador) o foco vai para o corpo; nunca para o que está atrás.
    expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement.closest('dialog') !== null)).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(pergunta).toBeHidden();
  await expect(abrirPergunta).toBeFocused();
  await abrirPergunta.tap();
  await pergunta.getByRole('button', { name: 'Voltar' }).tap();
  await expect(abrirPergunta).toBeFocused();
  expect((await sql('select ativo from produtos where id = $1', [id]))[0].ativo).toBe(true);

  // Enquanto grava, Esc não fecha.
  await abrirPergunta.tap();
  const { presas, soltar } = segurar('PATCH', '/api/produtos');
  await pergunta.getByRole('button', { name: 'Desativar' }).tap();
  await expect.poll(() => presas.length).toBe(1);
  await page.keyboard.press('Escape');
  await expect(pergunta).toBeVisible();
  soltar();
  await estaNaLista(page, 'produtos', 'Produto desativado.');
  await expect(regiao(page)).toHaveAttribute('data-mesma', 'sim');
});

test('28: sem internet, a lista vista continua, "Salvar" avisa e mantém tudo, e funciona ao voltar', async ({ page, context }) => {
  const nome = novo('Sem rede');
  const { id } = await criarProduto(nome);
  await abrir(page, context, PRODUTOS);
  await expect(cartao(page, nome)).toBeVisible();
  await esperarApp(page);
  // Na primeira visita de todas, o app guardado no aparelho ainda não atende a página aberta. Vale da segunda abertura em diante.
  await page.reload();
  await link(page, 'Novo produto').tap();
  await expect(nomeDoProduto(page)).toBeVisible();
  await escolher(page, await desenhar(page, { largura: 1000, altura: 500 }));
  await nomeDoProduto(page).fill(`${nome} novo`);
  await campo(page, 'Molho').tap();
  await context.setOffline(true);
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(nomeDoProduto(page)).toHaveValue(`${nome} novo`);
  await expect(campo(page, 'Molho')).toBeChecked();
  await expect(page.getByAltText('Foto do produto')).toBeVisible();
  // Voltar para o app com o formulário aberto não apaga nada.
  await voltarParaFrente(page);
  await expect(nomeDoProduto(page)).toHaveValue(`${nome} novo`);
  await context.setOffline(false);
  await botao(page, 'Salvar').tap();
  await estaNaLista(page, 'produtos', 'Produto salvo.');
  expect((await noBanco(`${nome} novo`)).foto_path).not.toBeNull();
  await expect(cartao(page, `${nome} novo`)).toBeVisible();

  await context.setOffline(true);
  await item(page, 'Pedidos').tap();
  await estaNoInicio(page, 'admin');
  await item(page, 'Mais').tap();
  await link(page, 'Produtos').tap();
  await expect(alerta(page)).toHaveText('Não foi possível atualizar. A lista pode estar antiga.');
  await expect(cartao(page, `${nome} novo`)).toBeVisible();
  await conferirTamanhos(page, { semRolar: false });
  // Editar exige internet para abrir. Recarregada, a tela abre sem a lista.
  await page.goto(`${servidor.url}${PRODUTOS}editar/?id=${id}`);
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await page.goto(servidor.url + UNIDADES);
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await context.setOffline(false);
  // A volta da internet basta.
  await expect(cartao(page, 'Molho')).toBeVisible();
});

test('29: com o service worker ligado, nenhum cache tem /api, e a foto não passa por ele', async ({ page, context }) => {
  const nome = novo('Em cache');
  await abrir(page, context, PRODUTOS);
  await esperarApp(page);
  const { id } = await criarProduto(nome);
  const { produto } = await api('PUT', `/produtos/${id}/foto`, await desenhar(page, { largura: 100, altura: 100 }));
  const respostas = [];
  page.on('response', (res) => new URL(res.url()).pathname.startsWith('/api/') && respostas.push([new URL(res.url()).pathname, res.fromServiceWorker()]));
  await page.reload();
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await cartao(page, nome).scrollIntoViewIfNeeded();
  await expect.poll(() => respostas.map(([caminho]) => caminho)).toContain(produto.fotoUrl);
  await cartao(page, nome).tap();
  await expect(page.getByAltText('Foto do produto')).toBeVisible();
  await page.goto(servidor.url + UNIDADES);
  await expect(cartao(page, 'Kg')).toBeVisible();
  expect(respostas.filter(([, doServiceWorker]) => doServiceWorker)).toEqual([]);
  const guardados = await page.evaluate(async () => {
    const nomes = await caches.keys();
    return (await Promise.all(nomes.map(async (n) => (await caches.open(n)).keys()))).flat().map((r) => new URL(r.url).pathname);
  });
  expect(guardados).toContain(PRODUTOS);
  expect(guardados.filter((caminho) => caminho.startsWith('/api'))).toEqual([]);
});

test('29: trocando de conta, nenhum produto nem a busca ficam na memória, nem na outra aba', async ({ page, context }) => {
  const nome = novo('Do tio');
  await criarProduto(nome);
  await abrir(page, context, PRODUTOS);
  await esperarApp(page);
  await campo(page, 'Buscar produto').fill(nome);
  await expect(cartao(page, nome)).toBeVisible();
  const outra = await context.newPage();
  await outra.goto(servidor.url + PRODUTOS);
  await expect(cartao(outra, nome)).toBeVisible();

  await sair(page, { nome: contas.admin.nome, papel: 'admin' });
  await estaFora(outra);
  const vistos = await anotarQuadros(context);
  // Outro admin, com as consultas de produtos cortadas: se algo tivesse sobrado, a lista antiga apareceria.
  servidor.antes = (req, res) => req.url.startsWith('/api/produtos') && Boolean(res.destroy());
  await entrar(page, pessoas.socio.telefone);
  await estaDentro(page, pessoas.socio);
  for (const aba of [page, outra]) {
    await item(aba, 'Mais').tap();
    await link(aba, 'Produtos').tap();
    await expect(alerta(aba)).toHaveText(TEXTOS.semInternet);
    await expect(cartao(aba, nome)).toHaveCount(0);
  }
  servidor.antes = null;
  await botao(page, 'Tentar de novo').tap();
  await expect(campo(page, 'Buscar produto')).toHaveValue('');
  await page.goto(`${servidor.url}/conta/`);
  await sair(page, pessoas.socio);

  // Agora um cliente: nem pelo botão voltar, nem pelo endereço, nem sem internet.
  vistos.length = 0;
  await entrar(page, pessoas.cliente.telefone);
  await estaDentro(page, pessoas.cliente);
  await page.goBack({ timeout: 5000 }).catch(() => {});
  await page.goto(servidor.url + PRODUTOS);
  await estaNoInicio(page, 'cliente');
  await context.setOffline(true);
  await page.goto(servidor.url + PRODUTOS);
  await estaNoInicio(page, 'cliente');
  expect(vistos.join('\n')).not.toContain(nome);
});

test('29: sessão encerrada ou papel mudado com a tela aberta: a lista e o "Salvar" encaminham', async ({ page, context }) => {
  const pessoa = await contas.convidar('Temporário', 'admin');
  await contas.criarPelaApi(servidor.url, pessoa);
  const { id } = await criarProduto(novo('Aberto'));
  const encerrar = () => sql('update sessoes set revogada_em = now() where perfil_id = (select id from perfis where telefone = $1)', [pessoa.telefone]);
  await abrir(page, context, `${PRODUTOS}editar/?id=${id}`, pessoa);
  await expect(nomeDoProduto(page)).toBeVisible();
  await encerrar();
  await botao(page, 'Salvar').tap();
  await expect(titulo(page)).toHaveText('Entrar');
  await expect(page.getByLabel('Nome do produto')).toHaveCount(0);

  await contas.entrarPelaApi(context, servidor.url, pessoa);
  await page.goto(`${servidor.url}/equipe/mais/`);
  await estaNaTela(page, 'admin', ['Mais', '/equipe/mais/']);
  await encerrar();
  await link(page, 'Unidades').tap();
  await expect(titulo(page)).toHaveText('Entrar');

  await contas.entrarPelaApi(context, servidor.url, pessoa);
  await page.goto(`${servidor.url}/equipe/mais/`);
  await estaNaTela(page, 'admin', ['Mais', '/equipe/mais/']);
  await sql("update perfis set papel = 'funcionario' where telefone = $1", [pessoa.telefone]);
  await link(page, 'Produtos').tap();
  await estaNoInicio(page, 'funcionario');
});

test('foto que sumiu da pasta: o desenho fica no lugar, sem erro na tela', async ({ page, context }) => {
  const nome = novo('Sumiu');
  await abrir(page, context, UNIDADES);
  const { id } = await criarProduto(nome);
  await api('PUT', `/produtos/${id}/foto`, await desenhar(page, { largura: 100, altura: 100 }));
  fs.rmSync(path.join(servidor.pastaDeFotos, (await noBanco(nome)).foto_path));
  await page.goto(servidor.url + PRODUTOS);
  await cartao(page, nome).scrollIntoViewIfNeeded();
  await expect(cartao(page, nome).locator('svg')).toBeVisible();
  await expect(cartao(page, nome).locator('img')).toHaveCount(0);
  await cartao(page, nome).tap();
  await botao(page, 'Salvar').tap();
  await estaNaLista(page, 'produtos', 'Produto salvo.');
});
