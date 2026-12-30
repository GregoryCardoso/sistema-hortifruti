// Fatia 1.2a, critérios 8, 12, 31 e 32: clientes e endereços no celular do admin, com banco de verdade.
const { test, expect } = require('@playwright/test');
const { TEXTOS, abrirServidor, conferirTamanhos, problemasDaMoldura, esperarApp, semIds } = require('./helpers');
const { SENHA, abrirContas, entrar, estaDentro, estaFora, sair, voltarParaFrente } = require('./contas');
const { titulo, estaNaTela, estaNoInicio, item, anotarQuadros } = require('./telas');

const CLIENTES = '/equipe/mais/clientes/';
const TELA = {
  lista: ['Clientes', CLIENTES], novo: ['Novo cliente', `${CLIENTES}novo/`], ver: ['Cliente', `${CLIENTES}ver/`], editar: ['Editar cliente', `${CLIENTES}editar/`],
  enderecoNovo: ['Novo endereço', `${CLIENTES}endereco-novo/`], endereco: ['Editar endereço', `${CLIENTES}endereco/`],
};
const MUDOU = 'Este cadastro mudou depois que você abriu. Veja como ficou antes de salvar.';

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
  pessoas.funcionario = await contas.convidar('Ana', 'funcionario');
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
  const res = await fetch(`${servidor.url}/api${url}`, {
    method: metodo, headers: { Origin: servidor.url, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  });
  const { data, error } = await res.json();
  if (!res.ok) throw new Error(`${metodo} ${url}: ${error.code}`);
  return data;
}
// Nome e telefone que nenhum outro teste deste arquivo usa. As letras evitam que um nome esteja dentro do outro.
let ultimo = 0;
const novo = (nome) => `${nome} ${String((ultimo += 1)).padStart(3, '0')}`;
const criarCliente = async (nome, dados) => (await api('POST', '/clientes', { nome, telefone: '10900001234', ...dados })).cliente;
const criarEndereco = async ({ id }, descricao, dados) => (await api('POST', `/clientes/${id}/enderecos`, { descricao, ...dados })).endereco;
const noBanco = async (nome) => (await sql('select * from clientes where nome = $1', [nome]))[0];

async function abrir(page, context, caminho, pessoa = pessoas.admin) {
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  await page.goto(servidor.url + caminho);
}
const urlDe = {
  ver: ({ id }) => `${CLIENTES}ver/?id=${id}`, editar: ({ id }) => `${CLIENTES}editar/?cliente=${id}`, enderecoNovo: ({ id }) => `${CLIENTES}endereco-novo/?cliente=${id}`,
  endereco: ({ id }, endereco) => `${CLIENTES}endereco/?cliente=${id}&id=${endereco.id}`,
};
// A outra região, a primeira, é do aviso de versão nova.
const regiao = (page) => page.getByRole('status').last();
const principal = (page) => page.getByRole('main');
const alerta = (page) => principal(page).getByRole('alert');
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const cartao = (page, nome) => principal(page).getByRole('link').filter({ has: page.getByText(nome, { exact: true }) });
const campo = (page, rotulo) => page.getByLabel(rotulo, { exact: true });
const nomeDoCliente = (page) => campo(page, 'Nome do cliente');
const telefone = (page) => campo(page, 'Telefone de contato');
const documento = (page) => campo(page, 'CPF ou CNPJ (opcional)');
const endereco = (page) => campo(page, 'Endereço');
const referencia = (page) => campo(page, 'Ponto de referência (opcional)');
const busca = (page) => campo(page, 'Buscar cliente');
const pergunta = (page) => page.getByRole('dialog');
// Está na tela deste cliente, e não na de outro.
async function estaNoCliente(page, { id, nome }, aviso) {
  await estaNaTela(page, 'admin', TELA.ver);
  await expect(page).toHaveURL(servidor.url + urlDe.ver({ id }));
  await expect(page.getByRole('heading', { name: nome, level: 2, exact: true })).toBeVisible();
  if (aviso !== undefined) await expect(regiao(page)).toHaveText(aviso);
}
// Letra, toque, rolagem lateral e menu. Não serve com a pergunta aberta: `problemasDaMoldura` mediria o próprio diálogo.
async function conferir(page, onde) {
  await conferirTamanhos(page, { semRolar: false });
  expect([onde, await problemasDaMoldura(page)]).toEqual([onde, []]);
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
const tocarEm = async (page, alvo) => {
  // No meio da tela, para o toque não cair no menu.
  await alvo.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const { x, y, width, height } = await alvo.boundingBox();
  await page.touchscreen.tap(x + width / 2, y + height / 2);
};

test('12: o caminho completo do admin, do menu até desativar e reativar, sempre no cliente certo', async ({ page, context }) => {
  const erros = [];
  page.on('pageerror', (err) => erros.push(err.message));
  page.on('console', (msg) => msg.type() === 'error' && erros.push(msg.text()));
  const vizinho = await criarCliente(novo('Vizinho'), { telefone: '10955550000' });
  await criarEndereco(vizinho, 'Rua do Vizinho, 9');
  await abrir(page, context, '/');
  await estaNoInicio(page, 'admin');
  await item(page, 'Mais').tap();
  await link(page, 'Clientes').tap();
  await estaNaTela(page, 'admin', TELA.lista);
  await conferir(page, 'lista');
  await link(page, 'Novo cliente').tap();
  await estaNaTela(page, 'admin', TELA.novo);
  await expect(telefone(page)).toHaveAttribute('type', 'tel');
  await expect(documento(page)).toHaveAccessibleDescription('Não é preciso para vender.');
  const nome = novo('Mercado do João Açaí');
  await nomeDoCliente(page).fill(`  ${nome} `);
  await telefone(page).fill('10 98765-4321');
  await conferir(page, 'novo');
  await botao(page, 'Salvar').tap();

  const { id, documento: guardado } = await expect.poll(() => noBanco(nome)).toBeTruthy().then(() => noBanco(nome));
  expect(guardado).toBeNull();
  const joao = { id, nome };
  await estaNoCliente(page, joao, 'Cliente salvo.');
  await expect(principal(page)).toContainText('(10) 98765-4321');
  await expect(principal(page)).toContainText('Nenhum endereço cadastrado.');
  await expect(principal(page)).not.toContainText('CPF ou CNPJ');
  await conferir(page, 'cliente novo');

  for (const [descricao, ponto] of [['Rua das Flores, 120, Centro', 'Portão azul'], ['Avenida Brasil, 7', '']]) {
    await link(page, 'Adicionar endereço').tap();
    await estaNaTela(page, 'admin', TELA.enderecoNovo);
    await expect(endereco(page)).toHaveAccessibleDescription('Rua, número, bairro e cidade.');
    await endereco(page).fill(descricao);
    await referencia(page).fill(ponto);
    await conferir(page, 'endereço novo');
    await botao(page, 'Salvar').tap();
    await estaNoCliente(page, joao, 'Endereço salvo.');
    await expect(cartao(page, descricao)).toHaveText(descricao + ponto);
  }
  await conferir(page, 'cliente com endereços');

  // "Voltar" de cada tela leva a este cliente, e nada é gravado.
  for (const [abrirTela, tela] of [
    [link(page, 'Editar dados'), TELA.editar], [link(page, 'Adicionar endereço'), TELA.enderecoNovo], [cartao(page, 'Avenida Brasil, 7'), TELA.endereco],
  ]) {
    await abrirTela.tap();
    await estaNaTela(page, 'admin', tela);
    await link(page, 'Voltar').tap();
    await estaNoCliente(page, joao, '');
  }

  // Salvar a edição pela tela.
  await link(page, 'Editar dados').tap();
  await expect(nomeDoCliente(page)).toHaveValue(nome);
  await expect(telefone(page)).toHaveValue('(10) 98765-4321');
  await expect(telefone(page)).toHaveAccessibleDescription('O telefone para entrar no sistema fica em Pessoas.');
  const editado = { id, nome: `${nome} Filial` };
  await nomeDoCliente(page).fill(editado.nome);
  await telefone(page).fill('1034567890');
  await documento(page).fill('12.ABC.345/01DE-35');
  await conferir(page, 'editar');
  await botao(page, 'Salvar').tap();
  await estaNoCliente(page, editado, 'Cliente salvo.');
  await expect(principal(page)).toContainText('(10) 3456-7890');
  await expect(principal(page)).toContainText('CPF ou CNPJ: 12.ABC.345/01DE-35');
  expect((await sql('select nome, telefone, documento, versao from clientes where id = $1', [id]))[0]).toEqual({
    nome: editado.nome, telefone: '1034567890', documento: '12.ABC.345/01DE-35', versao: 2,
  });
  // Tirar o documento também vale.
  await link(page, 'Editar dados').tap();
  await documento(page).fill('');
  await botao(page, 'Salvar').tap();
  await estaNoCliente(page, editado, 'Cliente salvo.');
  await expect(principal(page)).not.toContainText('CPF ou CNPJ');

  // Endereço: corrigir, desativar e reativar.
  await cartao(page, 'Avenida Brasil, 7').tap();
  await expect(endereco(page)).toHaveValue('Avenida Brasil, 7');
  await expect(endereco(page)).toHaveAccessibleDescription('Use para corrigir. Se o lugar mudou, cadastre outro endereço e desative este.');
  await endereco(page).fill('Avenida Brasil, 77');
  await referencia(page).fill('Ao lado da feira');
  await conferir(page, 'editar endereço');
  await botao(page, 'Salvar').tap();
  await estaNoCliente(page, editado, 'Endereço salvo.');
  await cartao(page, 'Avenida Brasil, 77').tap();
  await botao(page, 'Desativar endereço').tap();
  await expect(page.getByRole('dialog', { name: 'Desativar Avenida Brasil, 77?' })).toHaveAccessibleDescription(
    'Ele sai das opções para novos pedidos. Entregas já marcadas continuam. Você pode reativar quando quiser.'
  );
  await conferirTamanhos(page, { semRolar: false });
  await pergunta(page).getByRole('button', { name: 'Desativar' }).tap();
  await estaNoCliente(page, editado, 'Endereço desativado.');
  await expect(page.getByRole('heading', { name: 'Desativados', exact: true })).toBeVisible();
  await conferir(page, 'endereço desativado');
  await cartao(page, 'Avenida Brasil, 77').tap();
  await botao(page, 'Reativar endereço').tap();
  await estaNoCliente(page, editado, 'Endereço reativado.');
  await expect(page.getByRole('heading', { name: 'Desativados', exact: true })).toHaveCount(0);

  // Busca, com o valor que continua ao ir e voltar.
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', TELA.lista);
  for (const texto of ['mercado do joao acai', 'ACAI  filial', '1034567890', '(10) 3456-7890', '3456 7890', '+55 10 3456', '+55 (10) 3456-7890']) {
    await busca(page).fill(texto);
    await expect(cartao(page, editado.nome)).toBeVisible();
    expect([texto, await principal(page).getByRole('link').count()]).toEqual([texto, 1]);
  }
  // Digitado tecla a tecla, com +55, o cliente não some no meio do número.
  await busca(page).fill('');
  await busca(page).pressSequentially('+55 10 3');
  for (const tecla of '456-7890') {
    await page.keyboard.type(tecla);
    await expect(cartao(page, editado.nome)).toBeVisible();
  }
  await cartao(page, editado.nome).tap();
  await estaNoCliente(page, editado, '');

  await botao(page, 'Desativar cliente').tap();
  await expect(page.getByRole('dialog', { name: `Desativar ${editado.nome}?` })).toHaveAccessibleDescription(
    'As pessoas dele deixam de entrar no sistema agora. Notas, pagamentos e saldo continuam guardados. Você pode reativar quando quiser.'
  );
  await conferirTamanhos(page, { semRolar: false });
  await pergunta(page).getByRole('button', { name: 'Desativar' }).tap();
  await estaNaTela(page, 'admin', TELA.lista);
  await expect(regiao(page)).toHaveText('Cliente desativado.');
  await expect(busca(page)).toHaveValue('+55 10 3456-7890');
  await expect(page.getByRole('heading', { name: 'Desativados', exact: true })).toBeVisible();
  await conferir(page, 'lista com desativado');
  await cartao(page, editado.nome).tap();
  await estaNoCliente(page, editado, '');
  await expect(principal(page)).toContainText('Este cliente está desativado. As pessoas dele não conseguem entrar.');
  await conferir(page, 'cliente desativado');
  await botao(page, 'Reativar cliente').tap();
  await estaNaTela(page, 'admin', TELA.lista);
  await expect(regiao(page)).toHaveText('Cliente reativado.');
  await expect(page.getByRole('heading', { name: 'Desativados', exact: true })).toHaveCount(0);

  // O vizinho não foi tocado.
  const { cliente } = await api('GET', `/clientes/${vizinho.id}`);
  expect([cliente.nome, cliente.versao, cliente.ativo, cliente.enderecos.map((e) => e.descricao)]).toEqual([vizinho.nome, 1, true, ['Rua do Vizinho, 9']]);
  expect(erros).toEqual([]);
});

test('12: "Voltar" acerta o cliente ao alternar entre dois e ao recarregar, e nome ou telefone nunca vão no endereço', async ({ page, context }) => {
  const dois = [await criarCliente(novo('Primeiro'), { telefone: '10911112222' }), await criarCliente(novo('Segundo'), { telefone: '10933334444' })];
  for (const loja of dois) loja.rua = await criarEndereco(loja, `Rua de ${loja.nome}`);
  const vistos = [];
  page.on('framenavigated', (frame) => vistos.push(frame.url()));
  await contas.entrarPelaApi(context, servidor.url, pessoas.admin);
  await page.goto(servidor.url + CLIENTES);
  for (const loja of [dois[0], dois[1], dois[0]]) {
    await cartao(page, loja.nome).tap();
    await estaNoCliente(page, loja);
    await cartao(page, loja.rua.descricao).tap();
    await expect(endereco(page)).toHaveValue(loja.rua.descricao);
    await link(page, 'Voltar').tap();
    await estaNoCliente(page, loja);
    await link(page, 'Editar dados').tap();
    await expect(nomeDoCliente(page)).toHaveValue(loja.nome);
    await page.reload();
    await expect(nomeDoCliente(page)).toHaveValue(loja.nome);
    await link(page, 'Voltar').tap();
    await estaNoCliente(page, loja);
    await link(page, 'Voltar').tap();
    await estaNaTela(page, 'admin', TELA.lista);
  }
  expect(vistos.length).toBeGreaterThan(10);
  expect(vistos.filter((url) => /Primeiro|Segundo|1111|3333|Rua/.test(semIds(decodeURIComponent(url))))).toEqual([]);
});

test('31: todos os estados das telas, com os textos definidos e os tamanhos certos', async ({ page, context }) => {
  await contas.entrarPelaApi(context, servidor.url, pessoas.admin);
  const loja = await criarCliente(novo('Estados'));
  const rua = await criarEndereco(loja, 'Rua dos Estados, 1');
  const estado = async (texto) => {
    await expect(principal(page)).toContainText(texto);
    await conferir(page, texto);
  };
  const responder = (caminho, resposta) => page.route((url) => url.pathname === `/api${caminho}`, resposta);
  const falhar = (route) => route.fulfill({ status: 500, json: { success: false, error: { code: 'ERRO_INTERNO', message: 'Algo deu errado. Tente de novo.' } } });
  for (const [consulta, caminho, pronta] of [
    ['/clientes', CLIENTES, busca(page)], [`/clientes/${loja.id}`, urlDe.ver(loja), link(page, 'Editar dados')], [`/clientes/${loja.id}`, urlDe.editar(loja), nomeDoCliente(page)],
    [`/clientes/${loja.id}`, urlDe.enderecoNovo(loja), endereco(page)], [`/clientes/${loja.id}`, urlDe.endereco(loja, rua), endereco(page)],
  ]) {
    let soltar;
    const espera = new Promise((resolve) => (soltar = resolve));
    await responder(consulta, async (route) => {
      await espera;
      await falhar(route);
    });
    await page.goto(servidor.url + caminho);
    await estado('Carregando...');
    soltar();
    await estado(TEXTOS.foraDoAr);
    await page.unrouteAll({ behavior: 'wait' });
    await responder(consulta, (route) => route.abort());
    await botao(page, 'Tentar de novo').tap();
    await estado(TEXTOS.semInternet);
    await page.unrouteAll({ behavior: 'wait' });
    await botao(page, 'Tentar de novo').tap();
    await expect(pronta).toBeVisible();
    await expect(botao(page, 'Tentar de novo')).toHaveCount(0);
  }

  await responder('/clientes', (route) => route.fulfill({ json: { success: true, data: { clientes: [] } } }));
  await page.goto(servidor.url + CLIENTES);
  await estado('Nenhum cliente cadastrado.');
  await expect(busca(page)).toHaveCount(0);
  await page.unrouteAll({ behavior: 'wait' });
  await page.reload();
  await busca(page).fill('  <b>xuxu</b> ');
  await estado('Nenhum cliente encontrado para “<b>xuxu</b>”.');
  await busca(page).fill(loja.nome);
  await expect(cartao(page, loja.nome)).not.toContainText('Sem endereço');
  await api('PATCH', `/clientes/${loja.id}/enderecos/${rua.id}`, { ativo: false });
  await page.reload();
  await expect(cartao(page, loja.nome)).toContainText('Sem endereço');

  const NENHUM = '00000000-0000-4000-8000-000000000000';
  for (const tela of ['ver/', 'editar/', 'endereco-novo/', 'endereco/']) {
    const nomeDoId = tela === 'ver/' ? 'id' : 'cliente';
    for (const fim of ['', `?${nomeDoId}=x`, `?${nomeDoId}=${NENHUM}`]) {
      await page.goto(servidor.url + CLIENTES + tela + fim);
      await estado('Cliente não encontrado.');
      await expect(botao(page, 'Salvar')).toHaveCount(0);
    }
    await link(page, 'Ver clientes').tap();
    await estaNaTela(page, 'admin', TELA.lista);
  }
  // Endereço de outro cliente não abre, mesmo com o id certo.
  const outra = await criarCliente(novo('Outra'));
  const alheio = await criarEndereco(outra, 'Rua Alheia, 5');
  for (const id of ['x', alheio.id]) {
    await page.goto(servidor.url + urlDe.endereco(loja, { id }));
    await estado('Endereço não encontrado.');
    await expect(principal(page)).not.toContainText('Alheia');
    await link(page, 'Ver cliente').tap();
    await estaNoCliente(page, loja);
  }
});

test('31: com letra a 200% e textos longos, nada fica cortado, coberto ou com rolagem lateral', async ({ page, context }) => {
  const nome = `${novo('Supermercado')} ${'Extraordinariamentecomprido '.repeat(3)}`.slice(0, 80).trim();
  const loja = await criarCliente(nome, { documento: '12ABC34501DE35XXXXXX' });
  const rua = await criarEndereco(loja, `Rodovia ${'Governadordesconhecido '.repeat(6)}`.slice(0, 160).trim(), { referencia: 'Semespaços'.repeat(12) });
  const velha = await criarEndereco(loja, 'Desativada'.repeat(16));
  await api('PATCH', `/clientes/${loja.id}/enderecos/${velha.id}`, { ativo: false });
  await contas.entrarPelaApi(context, servidor.url, pessoas.admin);
  const medir = async (quando) => {
    for (const caminho of [CLIENTES, `${CLIENTES}novo/`, urlDe.ver(loja), urlDe.editar(loja), urlDe.enderecoNovo(loja), urlDe.endereco(loja, rua)]) {
      await page.goto(servidor.url + caminho);
      await expect(principal(page).locator('input, a').first()).toBeAttached();
      await conferir(page, `${quando} ${caminho}`);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      expect([caminho, await problemasDaMoldura(page)]).toEqual([caminho, []]);
    }
  };
  await medir('ativo');
  // As perguntas também cabem, com os dois botões alcançáveis.
  for (const [caminho, abridor] of [[urlDe.ver(loja), 'Desativar cliente'], [urlDe.endereco(loja, rua), 'Desativar endereço']]) {
    await page.goto(servidor.url + caminho);
    await botao(page, abridor).tap();
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    expect(await pergunta(page).evaluate((d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth)).toBe(true);
    await expect(pergunta(page).getByRole('button', { name: 'Desativar' })).toBeEnabled();
    await pergunta(page).getByRole('button', { name: 'Voltar' }).tap();
    await expect(pergunta(page)).toBeHidden();
  }
  await api('PATCH', `/clientes/${loja.id}`, { ativo: false });
  await medir('desativado');
});

test('32: erros de preenchimento aparecem no campo, com o foco, e nada some', async ({ page, context }) => {
  const existe = await criarCliente(novo('Já existe'));
  await criarEndereco(existe, 'Rua Repetida, 1');
  await abrir(page, context, `${CLIENTES}novo/`);
  const errou = async (alvo, texto) => {
    await expect(alvo).toHaveAccessibleDescription(new RegExp(`^${texto}`));
    await expect(alvo).toBeFocused();
    await conferir(page, texto);
  };
  await botao(page, 'Salvar').tap();
  await errou(nomeDoCliente(page), 'Preencha este campo.');
  await nomeDoCliente(page).fill(` ${existe.nome.toUpperCase().replace('Á', 'a')}`);
  await documento(page).fill('123');
  await botao(page, 'Salvar').tap();
  await errou(telefone(page), 'Preencha este campo.');
  await telefone(page).fill('98765-4321');
  await botao(page, 'Salvar').tap();
  await errou(telefone(page), 'Digite o telefone com DDD.');
  // Telefone igual ao de outro cliente vale; o nome, não. Enter no campo também envia.
  await telefone(page).fill('(10) 90000-1234');
  await telefone(page).press('Enter');
  await errou(nomeDoCliente(page), 'Já existe um cliente com este nome.');
  await expect(telefone(page)).toHaveValue('(10) 90000-1234');
  await expect(documento(page)).toHaveValue('123');
  await api('PATCH', `/clientes/${existe.id}`, { ativo: false });
  await botao(page, 'Salvar').tap();
  await errou(nomeDoCliente(page), 'Já existe um cliente desativado com este nome. Reative em vez de criar outro.');
  const outro = novo('Agora sim');
  await nomeDoCliente(page).fill(outro);
  await botao(page, 'Salvar').tap();
  await expect(page.getByRole('heading', { name: outro, level: 2 })).toBeVisible();

  await page.goto(servidor.url + urlDe.enderecoNovo(existe));
  await referencia(page).fill('Fundos');
  await botao(page, 'Salvar').tap();
  await errou(endereco(page), 'Preencha este campo.');
  await endereco(page).fill('RUA repetida,  1');
  await botao(page, 'Salvar').tap();
  await errou(endereco(page), 'Este cliente já tem este endereço.');
  await expect(endereco(page)).toHaveValue('RUA repetida,  1');
  await expect(referencia(page)).toHaveValue('Fundos');
});

test('7: duas pessoas editando o mesmo cliente: avisa, "Ver como ficou" pode falhar sem perder nada e depois traz o que foi salvo', async ({ page, context }) => {
  const loja = await criarCliente(novo('Disputado'));
  await abrir(page, context, urlDe.editar(loja));
  await nomeDoCliente(page).fill(`${loja.nome} do tio`);
  await documento(page).fill('do tio');
  await api('PUT', `/clientes/${loja.id}`, { nome: `${loja.nome} do sócio`, telefone: '10966667777', versao: 1 });
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(MUDOU);
  await conferir(page, 'conflito');
  await expect(nomeDoCliente(page)).toHaveValue(`${loja.nome} do tio`);
  // Insistir não passa por cima.
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(MUDOU);
  expect((await sql('select nome, versao from clientes where id = $1', [loja.id]))[0]).toEqual({ nome: `${loja.nome} do sócio`, versao: 2 });

  await context.setOffline(true);
  await botao(page, 'Ver como ficou').tap();
  await expect(page.getByText(`Não foi possível ver como ficou. ${TEXTOS.semInternet}`)).toBeVisible();
  await expect(nomeDoCliente(page)).toHaveValue(`${loja.nome} do tio`);
  await expect(documento(page)).toHaveValue('do tio');
  await context.setOffline(false);
  await botao(page, 'Ver como ficou').tap();
  await expect(nomeDoCliente(page)).toHaveValue(`${loja.nome} do sócio`);
  await expect(telefone(page)).toHaveValue('(10) 96666-7777');
  await expect(documento(page)).toHaveValue('');
  await expect(alerta(page)).toHaveCount(0);
  await expect(botao(page, 'Ver como ficou')).toHaveCount(0);
  await documento(page).fill('juntos');
  await botao(page, 'Salvar').tap();
  await estaNoCliente(page, { id: loja.id, nome: `${loja.nome} do sócio` }, 'Cliente salvo.');
  expect((await sql('select documento, versao from clientes where id = $1', [loja.id]))[0]).toEqual({ documento: 'juntos', versao: 3 });
});

test('7: duas pessoas editando o mesmo endereço, em dois navegadores', async ({ page, context, browser }) => {
  const loja = await criarCliente(novo('Endereço disputado'));
  const rua = await criarEndereco(loja, 'Rua Disputada, 1');
  await abrir(page, context, urlDe.endereco(loja, rua));
  const outroCelular = await browser.newContext();
  try {
    const dela = await outroCelular.newPage();
    await abrir(dela, outroCelular, urlDe.endereco(loja, rua), pessoas.socio);
    await endereco(dela).fill('Rua Disputada, 2');
    await endereco(page).fill('Rua Disputada, 3');
    await botao(dela, 'Salvar').tap();
    await estaNoCliente(dela, loja, 'Endereço salvo.');
    await botao(page, 'Salvar').tap();
    await expect(alerta(page)).toHaveText(MUDOU);
    await expect(endereco(page)).toHaveValue('Rua Disputada, 3');
    await botao(page, 'Ver como ficou').tap();
    await expect(endereco(page)).toHaveValue('Rua Disputada, 2');
    await endereco(page).fill('Rua Disputada, 4');
    await botao(page, 'Salvar').tap();
    await estaNoCliente(page, loja, 'Endereço salvo.');
    // O outro celular vê a mudança ao voltar para a frente, sem recarregar.
    await voltarParaFrente(dela);
    await expect(cartao(dela, 'Rua Disputada, 4')).toBeVisible();
  } finally {
    await outroCelular.close();
  }
});

test('32: toque duplo e Enter repetido enviam uma vez só, em todos os botões que gravam', async ({ page, context }) => {
  await abrir(page, context, `${CLIENTES}novo/`);
  const repetir = async (alvo, metodo, trecho) => {
    const { presas, soltar } = segurar(metodo, trecho);
    await alvo.evaluate((b) => { b.click(); b.click(); });
    await tocarEm(page, alvo);
    await page.keyboard.press('Enter');
    await expect(alvo).toHaveAttribute('aria-busy', 'true');
    await page.waitForTimeout(150);
    expect([metodo, trecho, presas.length]).toEqual([metodo, trecho, 1]);
    soltar();
  };
  const nome = novo('Dupla');
  await nomeDoCliente(page).fill(nome);
  await telefone(page).fill('10900004321');
  await repetir(botao(page, 'Salvar'), 'POST', '/api/clientes');
  await expect.poll(() => noBanco(nome)).toBeTruthy();
  const loja = { id: (await noBanco(nome)).id, nome };
  await estaNoCliente(page, loja, 'Cliente salvo.');

  await link(page, 'Adicionar endereço').tap();
  await endereco(page).fill('Rua Dupla, 2');
  await repetir(botao(page, 'Salvar'), 'POST', `/api/clientes/${loja.id}/enderecos`);
  await estaNoCliente(page, loja, 'Endereço salvo.');
  await cartao(page, 'Rua Dupla, 2').tap();
  await referencia(page).fill('Uma vez');
  await repetir(botao(page, 'Salvar'), 'PUT', `/api/clientes/${loja.id}/enderecos/`);
  await estaNoCliente(page, loja, 'Endereço salvo.');
  await cartao(page, 'Rua Dupla, 2').tap();
  await botao(page, 'Desativar endereço').tap();
  await repetir(pergunta(page).getByRole('button', { name: 'Desativar' }), 'PATCH', `/api/clientes/${loja.id}/enderecos/`);
  await estaNoCliente(page, loja, 'Endereço desativado.');
  await cartao(page, 'Rua Dupla, 2').tap();
  await repetir(botao(page, 'Reativar endereço'), 'PATCH', `/api/clientes/${loja.id}/enderecos/`);
  await estaNoCliente(page, loja, 'Endereço reativado.');

  await link(page, 'Editar dados').tap();
  await documento(page).fill('1');
  await repetir(botao(page, 'Salvar'), 'PUT', `/api/clientes/${loja.id}`);
  await estaNoCliente(page, loja, 'Cliente salvo.');
  await botao(page, 'Desativar cliente').tap();
  await repetir(pergunta(page).getByRole('button', { name: 'Desativar' }), 'PATCH', `/api/clientes/${loja.id}`);
  await estaNaTela(page, 'admin', TELA.lista);
  await cartao(page, nome).tap();
  await repetir(botao(page, 'Reativar cliente'), 'PATCH', `/api/clientes/${loja.id}`);
  await estaNaTela(page, 'admin', TELA.lista);
  await expect(regiao(page)).toHaveText('Cliente reativado.');
  expect(await sql('select c.versao as cliente, c.ativo, e.versao as endereco from clientes c join enderecos e on e.cliente_id = c.id where c.nome = $1', [nome])).toEqual([
    { cliente: 2, ativo: true, endereco: 2 },
  ]);
});

test('sessão encerrada ou papel mudado com a tela aberta: "Salvar", "Desativar" e a lista encaminham, sem gravar', async ({ page, context }) => {
  const pessoa = await contas.convidar('Temporário', 'admin');
  await contas.criarPelaApi(servidor.url, pessoa);
  const loja = await criarCliente(novo('Aberto'));
  const encerrar = () => sql('update sessoes set revogada_em = now() where perfil_id = (select id from perfis where telefone = $1)', [pessoa.telefone]);
  await abrir(page, context, urlDe.editar(loja), pessoa);
  await nomeDoCliente(page).fill('Não pode salvar');
  await encerrar();
  await botao(page, 'Salvar').tap();
  await estaFora(page);
  await expect(nomeDoCliente(page)).toHaveCount(0);
  // Com a tela já aberta, a página recomeça do início: outra pessoa pode entrar.
  await entrar(page, pessoa.telefone);
  await estaDentro(page, pessoa);

  await page.goto(servidor.url + urlDe.ver(loja));
  await botao(page, 'Desativar cliente').tap();
  await encerrar();
  await pergunta(page).getByRole('button', { name: 'Desativar' }).tap();
  await estaFora(page);
  await expect(page.getByText(loja.nome)).toHaveCount(0);
  expect((await sql('select nome, ativo, versao from clientes where id = $1', [loja.id]))[0]).toEqual({ nome: loja.nome, ativo: true, versao: 1 });

  await contas.entrarPelaApi(context, servidor.url, pessoa);
  await page.goto(`${servidor.url}/equipe/mais/`);
  await estaNaTela(page, 'admin', ['Mais', '/equipe/mais/']);
  await sql("update perfis set papel = 'funcionario' where telefone = $1", [pessoa.telefone]);
  await link(page, 'Clientes').tap();
  await estaNoInicio(page, 'funcionario');
});

test('sem internet: a lista e o cliente já vistos continuam, "Salvar" avisa e mantém tudo, e funciona ao voltar', async ({ page, context }) => {
  const loja = await criarCliente(novo('Sem rede'));
  await criarEndereco(loja, 'Rua sem Sinal, 1');
  await abrir(page, context, CLIENTES);
  await expect(cartao(page, loja.nome)).toBeVisible();
  await esperarApp(page);
  // O app guardado no aparelho atende da segunda abertura em diante.
  await page.reload();
  await cartao(page, loja.nome).tap();
  await estaNoCliente(page, loja);
  await link(page, 'Editar dados').tap();
  await nomeDoCliente(page).fill(`${loja.nome} editado`);
  await telefone(page).fill('10944445555');
  await documento(page).fill('doc');
  await context.setOffline(true);
  await botao(page, 'Salvar').tap();
  const mantido = async () => {
    await expect(nomeDoCliente(page)).toHaveValue(`${loja.nome} editado`);
    await expect(telefone(page)).toHaveValue('10944445555');
    await expect(documento(page)).toHaveValue('doc');
  };
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await mantido();
  await conferir(page, 'sem internet ao salvar');
  await voltarParaFrente(page);
  await mantido();
  await context.setOffline(false);
  await mantido();
  await botao(page, 'Salvar').tap();
  const editado = { id: loja.id, nome: `${loja.nome} editado` };
  await estaNoCliente(page, editado, 'Cliente salvo.');

  // Endereço novo, que só entra quando a internet volta.
  await link(page, 'Adicionar endereço').tap();
  await endereco(page).fill('Rua Nova, 2');
  await referencia(page).fill('Muro verde');
  await context.setOffline(true);
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(endereco(page)).toHaveValue('Rua Nova, 2');
  await expect(referencia(page)).toHaveValue('Muro verde');
  await context.setOffline(false);
  await botao(page, 'Salvar').tap();
  await estaNoCliente(page, editado, 'Endereço salvo.');
  await expect(cartao(page, 'Rua Nova, 2')).toBeVisible();
  await link(page, 'Voltar').tap();
  await expect(cartao(page, editado.nome)).toBeVisible();

  // Lista e cliente já vistos, com o aviso.
  await context.setOffline(true);
  await item(page, 'Pedidos').tap();
  await estaNoInicio(page, 'admin');
  await item(page, 'Mais').tap();
  await link(page, 'Clientes').tap();
  await expect(alerta(page)).toHaveText('Não foi possível atualizar. A lista pode estar antiga.');
  await expect(cartao(page, editado.nome)).toBeVisible();
  await conferir(page, 'lista antiga');
  await cartao(page, editado.nome).tap();
  await estaNoCliente(page, editado);
  await expect(cartao(page, 'Rua Nova, 2')).toBeVisible();
  await botao(page, 'Desativar cliente').tap();
  await pergunta(page).getByRole('button', { name: 'Desativar' }).tap();
  await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
  await pergunta(page).getByRole('button', { name: 'Voltar' }).tap();
  expect((await noBanco(editado.nome)).ativo).toBe(true);
  // Aberta do zero, sem a memória: diz que está sem internet, e a volta dela basta.
  await page.goto(servidor.url + CLIENTES);
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await context.setOffline(false);
  await expect(cartao(page, editado.nome)).toBeVisible();

  const guardados = await page.evaluate(async () => {
    const nomes = await caches.keys();
    return (await Promise.all(nomes.map(async (n) => (await caches.open(n)).keys()))).flat().map((r) => new URL(r.url).pathname);
  });
  expect(guardados).toContain(CLIENTES);
  expect(guardados.filter((caminho) => caminho.startsWith('/api'))).toEqual([]);
});

test('resposta que se perde ou demora: mantém o digitado, e tentar de novo não cria outro cliente', async ({ page, context }) => {
  await page.clock.install();
  await abrir(page, context, `${CLIENTES}novo/`);
  const nome = novo('Resposta perdida');
  await nomeDoCliente(page).fill(nome);
  await telefone(page).fill('10900005678');
  // O servidor grava, mas a resposta não chega.
  servidor.antes = (req, res) => {
    if (req.method === 'POST' && req.url === '/api/clientes') res.end = () => res.destroy();
    return false;
  };
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(nomeDoCliente(page)).toHaveValue(nome);
  servidor.antes = null;
  await botao(page, 'Salvar').tap();
  await expect(nomeDoCliente(page)).toHaveAccessibleDescription('Já existe um cliente com este nome.');
  expect(await sql('select versao from clientes where nome = $1', [nome])).toEqual([{ versao: 1 }]);

  const outro = novo('Demorado');
  await nomeDoCliente(page).fill(outro);
  const { presas } = segurar('POST', '/api/clientes');
  await botao(page, 'Salvar').tap();
  await expect.poll(() => presas.length).toBe(1);
  await page.clock.runFor(16_000);
  await expect(alerta(page)).toHaveText('O sistema demorou para responder. Tente de novo.');
  await expect(nomeDoCliente(page)).toHaveValue(outro);
});

test('saiu da tela antes da resposta: o resultado vira aviso e não troca de tela', async ({ page, context }) => {
  await abrir(page, context, CLIENTES);
  await link(page, 'Novo cliente').tap();
  const nome = novo('Saiu antes');
  await nomeDoCliente(page).fill(nome);
  await telefone(page).fill('10900005679');
  const { presas, soltar } = segurar('POST', '/api/clientes');
  await botao(page, 'Salvar').tap();
  await expect.poll(() => presas.length).toBe(1);
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', TELA.lista);
  soltar();
  await expect(regiao(page)).toHaveText(`O cliente ${nome} foi salvo.`);
  await estaNaTela(page, 'admin', TELA.lista);
  await expect(cartao(page, nome)).toBeVisible();
});

test('8: desativar pela tela tira a pessoa do cliente do sistema, e reativar devolve com a mesma senha', async ({ page, context, browser }) => {
  const pessoa = await contas.convidar('Cida', 'cliente');
  await contas.criarPelaApi(servidor.url, pessoa);
  const loja = { id: pessoa.clienteId, nome: 'Loja de Cida' };
  const doCliente = await browser.newContext();
  try {
    const dela = await doCliente.newPage();
    await abrir(dela, doCliente, '/', pessoa);
    await estaDentro(dela, pessoa);
    await abrir(page, context, urlDe.ver(loja));
    await botao(page, 'Desativar cliente').tap();
    await pergunta(page).getByRole('button', { name: 'Desativar' }).tap();
    await estaNaTela(page, 'admin', TELA.lista);
    await voltarParaFrente(dela);
    await expect(titulo(dela)).toHaveText('Entrar');
    await entrar(dela, pessoa.telefone);
    await expect(dela.getByRole('alert').filter({ hasText: /./ }).first()).toBeVisible();
    await expect(titulo(dela)).toHaveText('Entrar');

    await cartao(page, loja.nome).tap();
    await botao(page, 'Reativar cliente').tap();
    await expect(regiao(page)).toHaveText('Cliente reativado.');
    await entrar(dela, pessoa.telefone);
    await estaDentro(dela, pessoa);
  } finally {
    await doCliente.close();
  }
});

test('cliente e funcionário não veem nenhuma tela de clientes, mesmo com o id certo, e a API não é nem chamada', async ({ page, context }) => {
  const loja = { id: pessoas.cliente.clienteId, nome: 'Loja de Bento' };
  const rua = await criarEndereco(loja, 'Rua Secreta, 1');
  const vistos = await anotarQuadros(context);
  for (const papel of ['cliente', 'funcionario']) {
    await contas.entrarPelaApi(context, servidor.url, pessoas[papel]);
    const antes = servidor.pedidos.length;
    for (const caminho of [CLIENTES, `${CLIENTES}novo/`, urlDe.ver(loja), urlDe.editar(loja), urlDe.enderecoNovo(loja), urlDe.endereco(loja, rua)]) {
      await page.goto(servidor.url + caminho);
      await estaNoInicio(page, papel);
    }
    expect(servidor.pedidos.slice(antes).filter(({ url }) => url.startsWith('/api/clientes'))).toEqual([]);
  }
  expect(vistos.join('\n')).not.toMatch(/Loja de Bento|Rua Secreta|Editar dados|Nome do cliente/);
});

test('trocando de conta, nenhum cliente nem a busca ficam na memória', async ({ page, context }) => {
  const loja = await criarCliente(novo('Do tio'));
  await abrir(page, context, CLIENTES);
  await busca(page).fill(loja.nome);
  await cartao(page, loja.nome).tap();
  await estaNoCliente(page, loja);
  await sair(page, { nome: contas.admin.nome, papel: 'admin' });
  // Outro admin, com as consultas cortadas: se algo tivesse sobrado, apareceria.
  servidor.antes = (req, res) => req.url.startsWith('/api/clientes') && Boolean(res.destroy());
  await entrar(page, pessoas.socio.telefone);
  await estaDentro(page, pessoas.socio);
  await item(page, 'Mais').tap();
  await link(page, 'Clientes').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(cartao(page, loja.nome)).toHaveCount(0);
  servidor.antes = null;
  await botao(page, 'Tentar de novo').tap();
  await expect(busca(page)).toHaveValue('');
});
