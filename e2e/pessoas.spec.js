// Fatia 1.2b, critérios 16, 18, 20 a 22 e 25 a 32: pessoas, equipe e a tela do link no celular do admin, com banco de verdade.
const { test, expect } = require('@playwright/test');
const { TEXTOS, abrirServidor, conferirTamanhos, problemasDaMoldura, esperarApp, faixa } = require('./helpers');
const { SENHA, abrirContas, telefoneNaTela, campoSenha, botaoSalvar, entrar, estaDentro, estaFora, abrirConta, sair, voltarParaFrente } = require('./contas');
const { titulo, estaNaTela, estaNoInicio, item, anotarQuadros } = require('./telas');

const EQUIPE = '/equipe/mais/equipe/';
const CLIENTES = '/equipe/mais/clientes/';
const TELA = {
  equipe: ['Equipe', EQUIPE], nova: ['Nova pessoa da equipe', `${EQUIPE}nova/`], editar: ['Editar pessoa da equipe', `${EQUIPE}editar/`],
  cliente: ['Cliente', `${CLIENTES}ver/`], novaDoCliente: ['Nova pessoa', `${CLIENTES}pessoa-nova/`], editarDoCliente: ['Editar pessoa', `${CLIENTES}pessoa/`],
};
const MUDOU = 'Este cadastro mudou depois que você abriu. Veja como ficou antes de salvar.';
const TALVEZ = 'Sem resposta do sistema. A pessoa pode ter sido cadastrada. Confira na lista.';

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
// Nome e telefone que nenhum outro teste deste arquivo usa.
let ultimo = 0;
const novo = (nome) => `${nome} ${String((ultimo += 1)).padStart(3, '0')}`;
const novoTelefone = () => `1093000${String((ultimo += 1)).padStart(4, '0')}`;
const noBanco = async (telefone) => (await sql('select * from perfis where telefone = $1', [telefone]))[0];
// Já com senha, se `comSenha`.
async function criarPessoa(nome, { papel = 'funcionario', clienteId, comSenha = true } = {}) {
  const pessoa = { nome, papel, telefone: novoTelefone(), clienteId };
  const { caminho } = await api('POST', '/convites', pessoa);
  if (comSenha) await contas.criarPelaApi(servidor.url, { caminho });
  return { ...pessoa, caminho, id: (await noBanco(pessoa.telefone)).id };
}
const criarCliente = async (nome) => (await api('POST', '/clientes', { nome, telefone: novoTelefone() })).cliente;

async function abrir(page, context, caminho, pessoa = pessoas.admin) {
  await contas.entrarPelaApi(context, servidor.url, pessoa);
  await page.goto(servidor.url + caminho);
}
const urlDe = {
  editar: ({ id }) => `${EQUIPE}editar/?id=${id}`, cliente: ({ id }) => `${CLIENTES}ver/?id=${id}`, novaDoCliente: ({ id }) => `${CLIENTES}pessoa-nova/?cliente=${id}`,
  editarDoCliente: (cliente, { id }) => `${CLIENTES}pessoa/?cliente=${cliente.id}&id=${id}`,
};
const principal = (page) => page.getByRole('main');
const alerta = (page) => principal(page).getByRole('alert');
const botao = (page, name) => page.getByRole('button', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const cartao = (page, nome) => principal(page).getByRole('link').filter({ has: page.getByText(nome, { exact: true }) });
const campo = (page, rotulo) => page.getByLabel(rotulo, { exact: true });
const pergunta = (page) => page.getByRole('dialog');
const GERAR = 'Salvar e gerar link';
async function conferir(page, onde) {
  await conferirTamanhos(page, { semRolar: false });
  // A tela pode ainda estar se montando na primeira medida. O que continua errado reprova.
  await expect.poll(() => problemasDaMoldura(page), { message: onde, timeout: 3000 }).toEqual([]);
}
async function avisou(page, texto) {
  await expect(page.getByRole('status').filter({ hasText: texto })).toHaveText(texto);
}
async function preencher(page, { nome, telefone, papel }) {
  await campo(page, 'Nome').fill(nome);
  await campo(page, 'Telefone com DDD').fill(telefone);
  if (papel) await campo(page, 'Papel').selectOption(papel);
}
// A tela do link desta pessoa. Devolve o endereço e o token.
async function estaNoLink(page, { nome, telefone }) {
  const cabecalho = page.getByRole('heading', { name: `Link de acesso de ${nome}`, level: 2, exact: true });
  await expect(cabecalho).toBeFocused();
  const [{ expira_em: ate }] = await sql('select expira_em from convites where telefone = $1 order by expira_em desc limit 1', [telefone]);
  const [data, hora] = [{ dateStyle: 'short' }, { timeStyle: 'short' }].map((f) => new Intl.DateTimeFormat('pt-BR', { ...f, timeZone: 'America/Sao_Paulo' }).format(ate));
  await expect(principal(page)).toContainText(`Envie para ${telefoneNaTela(telefone)}. Vale até ${data}, ${hora}, e só funciona uma vez.`);
  await expect(principal(page)).toContainText('Este link aparece só agora. Se perder, gere outro.');
  const endereco = await campo(page, 'Link').inputValue();
  expect(endereco).toMatch(new RegExp(`^${servidor.url}/convite/#[\\w-]{43}$`));
  await expect(campo(page, 'Nome')).toHaveCount(0);
  return { endereco, token: endereco.split('#')[1], data, etiqueta: `${data.slice(0, 5)}, ${hora}` };
}
async function gerarNaEquipe(page, pessoa) {
  await preencher(page, pessoa);
  await botao(page, GERAR).tap();
  return estaNoLink(page, pessoa);
}
const novaPessoa = (nome, papel = 'funcionario') => ({ nome: novo(nome), telefone: novoTelefone(), papel });
// Texto, atributos e o que está nos campos: o valor de um campo não aparece no HTML nem no texto da página.
const naPagina = (page) =>
  page.evaluate(() => [document.documentElement.outerHTML, location.href, JSON.stringify(history.state), ...[...document.querySelectorAll('input, textarea')].map((c) => c.value)].join('\n'));
const semLink = async (page, token) => {
  const tudo = await naPagina(page);
  expect(tudo).not.toContain(token);
  expect(tudo).not.toContain('/convite/#');
};
// Anota, a cada quadro, se algum campo ou texto mostra um link.
async function anotarLinks(context) {
  const vistos = [];
  await context.exposeBinding('anotarLink', (_origem, onde) => void vistos.push(onde));
  await context.addInitScript(() => {
    const olhar = () => {
      const tudo = [document.body?.innerText ?? '', ...[...document.querySelectorAll('input')].map((c) => c.value)].join('\n');
      if (getComputedStyle(document.documentElement).visibility !== 'hidden' && tudo.includes('/convite/#')) window.anotarLink(location.pathname);
      requestAnimationFrame(olhar);
    };
    requestAnimationFrame(olhar);
  });
  return vistos;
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
function perderResposta(metodo, url) {
  servidor.antes = (req, res) => {
    if (req.method === metodo && req.url === url) res.end = () => res.destroy();
    return false;
  };
}
// `como`: 'ok', 'desistir', 'falhar' ou 'sem'.
const compartilhar = (alvo, como) =>
  alvo.addInitScript((modo) => {
    delete Navigator.prototype.share;
    if (modo === 'sem') return;
    window.modo = modo;
    window.enviados = [];
    Object.defineProperty(Navigator.prototype, 'share', {
      configurable: true,
      value: async (dados) => {
        window.enviados.push(dados);
        if (window.modo === 'desistir') throw new DOMException('x', 'AbortError');
        if (window.modo === 'falhar') throw new DOMException('x', 'NotAllowedError');
      },
    });
  }, como);

test('30: do menu, o admin cadastra uma pessoa de cliente e um funcionário; os dois abrem o link, criam a senha, saem e entram', async ({ page, context, browser }) => {
  const erros = [];
  page.on('pageerror', (err) => erros.push(err.message));
  page.on('console', (msg) => msg.type() === 'error' && erros.push(msg.text()));
  const loja = await criarCliente(novo('Mercado do João'));
  const vizinho = await criarCliente(novo('Vizinho'));
  await abrir(page, context, '/');
  await estaNoInicio(page, 'admin');

  await item(page, 'Mais').tap();
  await link(page, 'Clientes').tap();
  await cartao(page, loja.nome).tap();
  await expect(page.getByRole('region', { name: 'Pessoas' })).toContainText('Nenhuma pessoa cadastrada.');
  await conferir(page, 'cliente sem pessoa');
  await link(page, 'Adicionar pessoa').tap();
  await estaNaTela(page, 'admin', TELA.novaDoCliente);
  await expect(principal(page)).toContainText(`Pessoa de ${loja.nome}`);
  // O primeiro acesso já vem com o telefone do cliente.
  await expect(campo(page, 'Telefone com DDD')).toHaveValue(telefoneNaTela(loja.telefone));
  await expect(campo(page, 'Telefone com DDD')).toHaveAttribute('type', 'tel');
  await expect(campo(page, 'Papel')).toHaveCount(0);
  await conferir(page, 'nova pessoa do cliente');
  const joao = { nome: novo('João'), telefone: loja.telefone, papel: 'cliente' };
  await campo(page, 'Nome').fill(`  ${joao.nome} `);
  await botao(page, GERAR).tap();
  joao.link = await estaNoLink(page, joao);
  await conferir(page, 'link da pessoa do cliente');
  await estaNaTela(page, 'admin', TELA.novaDoCliente);
  await link(page, 'Pronto').tap();
  await estaNaTela(page, 'admin', TELA.cliente);
  await expect(page).toHaveURL(servidor.url + urlDe.cliente(loja));
  await expect(cartao(page, joao.nome)).toHaveText(`${joao.nome}${telefoneNaTela(joao.telefone)}Link vale até ${joao.link.etiqueta}`);
  // A segunda pessoa não recebe a sugestão.
  await link(page, 'Adicionar pessoa').tap();
  await expect(campo(page, 'Telefone com DDD')).toHaveValue('');
  await link(page, 'Voltar').tap();
  await expect(page).toHaveURL(servidor.url + urlDe.cliente(loja));

  await item(page, 'Mais').tap();
  await link(page, 'Equipe').tap();
  await estaNaTela(page, 'admin', TELA.equipe);
  await conferir(page, 'equipe');
  await expect(cartao(page, joao.nome)).toHaveCount(0);
  await link(page, 'Nova pessoa').tap();
  await estaNaTela(page, 'admin', TELA.nova);
  await expect(campo(page, 'Papel')).toHaveValue('');
  await campo(page, 'Papel').selectOption('admin');
  await expect(campo(page, 'Papel')).toHaveAccessibleDescription('Vê e muda tudo, inclusive o financeiro.');
  await conferir(page, 'nova da equipe');
  const rita = novaPessoa('Rita');
  rita.link = await gerarNaEquipe(page, rita);
  await conferir(page, 'link da equipe');
  await link(page, 'Pronto').tap();
  await estaNaTela(page, 'admin', TELA.equipe);
  await expect(cartao(page, rita.nome)).toHaveText(`${rita.nome}${telefoneNaTela(rita.telefone)}FuncionárioLink vale até ${rita.link.etiqueta}`);

  for (const pessoa of [joao, rita]) {
    const celular = await browser.newContext();
    try {
      const dela = await celular.newPage();
      await dela.goto(`${servidor.url}/entrar/`);
      await entrar(dela, pessoa.telefone);
      await expect(dela.getByText('Telefone ou senha errados.')).toBeVisible();
      await dela.goto(pessoa.link.endereco);
      await expect(dela.getByRole('heading', { name: `Olá, ${pessoa.nome}` })).toBeVisible();
      await campoSenha(dela).fill(SENHA);
      await botaoSalvar(dela).tap();
      await estaDentro(dela, pessoa);
      await sair(dela, pessoa);
      await entrar(dela, pessoa.telefone);
      await estaDentro(dela, pessoa);
    } finally {
      await celular.close();
    }
  }
  expect((await noBanco(joao.telefone)).cliente_id).toBe(loja.id);
  expect((await noBanco(rita.telefone))).toMatchObject({ papel: 'funcionario', cliente_id: null });
  expect((await api('GET', `/clientes/${vizinho.id}/pessoas`)).pessoas).toEqual([]);
  // Com senha, a etiqueta some.
  await voltarParaFrente(page);
  await expect(cartao(page, rita.nome)).toHaveText(`${rita.nome}${telefoneNaTela(rita.telefone)}Funcionário`);
  expect(erros).toEqual([]);
});

test('25: compartilhar manda só o texto; desistir não é erro; outra falha manda copiar, e o link continua', async ({ page, context }) => {
  await compartilhar(context, 'desistir');
  await abrir(page, context, `${EQUIPE}nova/`);
  const pessoa = novaPessoa('Compartilha');
  const { endereco, data } = await gerarNaEquipe(page, pessoa);
  await expect(link(page, 'Abrir conversa no WhatsApp')).toHaveCount(0);
  await botao(page, 'Compartilhar').tap();
  await expect.poll(() => page.evaluate(() => window.enviados)).toEqual([
    { text: `Olá, ${pessoa.nome}! Este é o seu link para entrar no sistema: ${endereco} Vale até ${data} e só funciona uma vez.` },
  ]);
  await page.waitForTimeout(150);
  await expect(alerta(page)).toHaveCount(0);
  await page.evaluate(() => (window.modo = 'falhar'));
  await botao(page, 'Compartilhar').tap();
  await expect(alerta(page)).toHaveText('Não foi possível compartilhar. Copie o link.');
  await conferir(page, 'falha ao compartilhar');
  await page.evaluate(() => (window.modo = 'ok'));
  await botao(page, 'Compartilhar').tap();
  await expect(alerta(page)).toHaveCount(0);
  await expect(campo(page, 'Link')).toHaveValue(endereco);
});

test('25: copiar põe o endereço inteiro na área de transferência; se o navegador recusa, seleciona o campo e explica', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: servidor.url });
  await abrir(page, context, `${EQUIPE}nova/`);
  const { endereco } = await gerarNaEquipe(page, novaPessoa('Copia'));
  await botao(page, 'Copiar link').tap();
  await expect(principal(page).getByRole('status')).toHaveText('Link copiado.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(endereco);
  await conferir(page, 'copiado');
  // Recusado, e em `http` fora do próprio computador, onde `clipboard` nem existe.
  for (const quebrar of [
    () => (navigator.clipboard.writeText = () => Promise.reject(new DOMException('x', 'NotAllowedError'))),
    () => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  ]) {
    await page.evaluate(quebrar);
    await campo(page, 'Link').evaluate((c) => (c.blur(), c.setSelectionRange(0, 0)));
    await botao(page, 'Copiar link').tap();
    await expect(alerta(page)).toHaveText('Não foi possível copiar. Segure o dedo no link para copiar.');
    await expect(principal(page).getByRole('status')).toHaveText('');
    await expect(campo(page, 'Link')).toBeFocused();
    expect(await campo(page, 'Link').evaluate((c) => c.value.slice(c.selectionStart, c.selectionEnd))).toBe(endereco);
  }
  await conferir(page, 'falha ao copiar');
  // Só de leitura: digitar não estraga o link.
  await page.keyboard.type('x');
  await expect(campo(page, 'Link')).toHaveValue(endereco);
});

test('25: sem compartilhar, a conversa abre em outra aba sem o token e sem Referer, e o link continua na primeira', async ({ page, context }) => {
  const externos = [];
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    externos.push([route.request().url(), route.request().headers()]);
    return route.fulfill({ contentType: 'text/html', body: '<title>conversa</title>' });
  });
  await compartilhar(context, 'sem');
  await abrir(page, context, `${EQUIPE}nova/`);
  const pessoa = novaPessoa('Conversa');
  const { endereco, token } = await gerarNaEquipe(page, pessoa);
  await expect(botao(page, 'Compartilhar')).toHaveCount(0);
  await expect(link(page, 'Abrir conversa no WhatsApp')).toHaveAccessibleDescription('Copie o link antes e cole na conversa.');
  await conferir(page, 'com WhatsApp');
  const [conversa] = await Promise.all([context.waitForEvent('page'), link(page, 'Abrir conversa no WhatsApp').tap()]);
  await expect(conversa).toHaveTitle('conversa');
  expect(conversa.url()).toBe(`https://wa.me/55${pessoa.telefone}`);
  expect(await conversa.evaluate(() => [window.opener, document.referrer])).toEqual([null, '']);
  expect(externos.length).toBeGreaterThan(0);
  expect(JSON.stringify(externos)).not.toContain(token);
  for (const [, headers] of externos) expect(headers.referer).toBeUndefined();
  await conversa.close();
  await voltarParaFrente(page);
  await expect(campo(page, 'Link')).toHaveValue(endereco);
});

test('26: com o link na tela e o service worker ligado, o token não está em nenhum outro lugar', async ({ page, context }) => {
  // O servidor deste teste roda aqui: o que ele escreve sai por este `console` e por estas saídas.
  const doServidor = [];
  const originais = ['log', 'info', 'warn', 'error'].map((nome) => [nome, console[nome]]);
  for (const [nome] of originais) console[nome] = (...partes) => void doServidor.push(partes.map(String).join(' '));
  try {
    const [doConsole, enderecos] = [[], []];
    page.on('console', (msg) => doConsole.push(msg.text()));
    context.on('request', (req) => enderecos.push(req.url(), JSON.stringify(req.headers()), req.postData() ?? ''));
    page.on('framenavigated', (frame) => enderecos.push(frame.url()));
    await abrir(page, context, EQUIPE);
    await esperarApp(page);
    await page.reload();
    expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    const loja = await criarCliente(novo('Loja do token'));
    const existente = await criarPessoa(novo('Existente'));
    for (const caso of ['nova', 'novo link', 'do cliente']) {
      const pessoa = caso === 'novo link' ? existente : novaPessoa('Token', caso === 'nova' ? 'funcionario' : null);
      let achado;
      if (caso === 'nova') {
        await link(page, 'Nova pessoa').tap();
        achado = await gerarNaEquipe(page, pessoa);
      } else if (caso === 'novo link') {
        await cartao(page, pessoa.nome).tap();
        await botao(page, 'Gerar novo link').tap();
        await pergunta(page).getByRole('button', { name: 'Gerar link' }).tap();
        achado = await estaNoLink(page, pessoa);
      } else {
        await page.goto(servidor.url + urlDe.novaDoCliente(loja));
        achado = await gerarNaEquipe(page, pessoa);
      }
      const { token, endereco } = achado;
      const guardado = await page.evaluate(async () => {
        const partes = { local: JSON.stringify({ ...localStorage }), sessao: JSON.stringify({ ...sessionStorage }), historico: JSON.stringify(history.state), endereco: location.href, cookie: document.cookie };
        partes.bancos = JSON.stringify(await indexedDB.databases());
        partes.recursos = performance.getEntries().map((e) => e.name).join('\n');
        partes.html = document.documentElement.outerHTML;
        partes.cache = '';
        let respostas = 0;
        for (const nome of await caches.keys()) {
          const cache = await caches.open(nome);
          for (const req of await cache.keys()) {
            respostas += 1;
            partes.cache += `${req.url}\n${await (await cache.match(req)).text()}`;
          }
        }
        // A memória do React Query, achada pela árvore do React da própria página.
        const raiz = document[Object.keys(document).find((k) => k.startsWith('__reactContainer$'))];
        let client;
        const fila = [raiz];
        while (fila.length > 0 && !client) {
          const no = fila.pop();
          if (!no) continue;
          const props = no.memoizedProps;
          if (typeof props?.client?.getQueryCache === 'function') client = props.client;
          fila.push(no.sibling, no.child);
        }
        const consultas = client.getQueryCache().getAll().map(({ queryKey, state }) => [queryKey, state]);
        partes.memoria = JSON.stringify([consultas, client.getMutationCache().getAll().map(({ state }) => state)]);
        return { partes, respostas, chaves: consultas.map(([chave]) => chave[0]) };
      });
      // As provas olharam para algo de verdade.
      expect(guardado.respostas).toBeGreaterThan(10);
      expect(guardado.chaves).toContain('sessao');
      expect(guardado.partes.memoria).toContain(contas.admin.nome);
      for (const [lugar, texto] of Object.entries(guardado.partes)) {
        // O valor do campo está na página: é o único lugar.
        const limpo = lugar === 'html' ? texto.replace(`value="${endereco}"`, '') : texto;
        expect([caso, lugar, limpo.includes(token)]).toEqual([caso, lugar, false]);
      }
      expect([caso, [...doConsole, ...enderecos, ...doServidor, JSON.stringify(servidor.pedidos)].join('\n').includes(token)]).toEqual([caso, false]);
      // O link é mesmo o que vale.
      const { nome } = await fetch(`${servidor.url}/api/convites/abrir`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: servidor.url }, body: JSON.stringify({ token }),
      }).then((r) => r.json()).then(({ data }) => data);
      expect(nome).toBe(pessoa.nome);
      await link(page, 'Pronto').tap();
      await expect(titulo(page)).toHaveText(caso === 'do cliente' ? 'Cliente' : 'Equipe');
      await semLink(page, token);
    }
  } finally {
    for (const [nome, original] of originais) console[nome] = original;
  }
});

test('27: sair antes da resposta mostra o aviso até "Entendi", em qualquer tela, sem trocar de tela e sem mostrar o link', async ({ page, context }) => {
  const vistos = await anotarLinks(context);
  await abrir(page, context, EQUIPE);
  const pessoa = novaPessoa('Saiu');
  const loja = await criarCliente(novo('Loja de quem saiu'));
  const textoNovo = `${pessoa.nome} foi cadastrada, mas o link não apareceu porque você saiu da tela. Abra o cadastro e gere outro.`;
  await link(page, 'Nova pessoa').tap();
  await preencher(page, pessoa);
  let preso = segurar('POST', '/api/convites');
  await botao(page, GERAR).tap();
  await expect.poll(() => preso.presas.length).toBe(1);
  await link(page, 'Voltar').tap();
  await estaNaTela(page, 'admin', TELA.equipe);
  await item(page, 'Coleta').tap();
  await expect(titulo(page)).toHaveText('Coleta');
  preso.soltar();
  await expect(page.getByRole('alert').filter({ hasText: textoNovo })).toBeVisible();
  await expect(titulo(page)).toHaveText('Coleta');
  await conferir(page, 'aviso de link perdido');
  // Continua em outra tela, e a lista já tem a pessoa.
  await item(page, 'Mais').tap();
  await link(page, 'Equipe').tap();
  await expect(cartao(page, pessoa.nome)).toContainText('Link vale até');
  await expect(page.getByText(textoNovo)).toBeVisible();
  await botao(page, 'Entendi').tap();
  await expect(page.getByText(textoNovo)).toHaveCount(0);

  await cartao(page, pessoa.nome).tap();
  preso = segurar('POST', '/convite');
  await botao(page, 'Gerar novo link').tap();
  await pergunta(page).getByRole('button', { name: 'Gerar link' }).tap();
  await expect.poll(() => preso.presas.length).toBe(1);
  // Com a pergunta aberta, só dá para sair pelo histórico.
  await page.goBack();
  await estaNaTela(page, 'admin', TELA.equipe);
  preso.soltar();
  const textoOutro = `O link de ${pessoa.nome} foi gerado, mas não apareceu porque você saiu da tela. Gere outro.`;
  await expect(page.getByText(textoOutro)).toBeVisible();
  await estaNaTela(page, 'admin', TELA.equipe);
  await botao(page, 'Entendi').tap();

  // Do cliente, com a resposta que se perde depois de sair.
  const outra = { nome: novo('Sem resposta'), telefone: novoTelefone() };
  await page.goto(servidor.url + urlDe.novaDoCliente(loja));
  await preencher(page, outra);
  preso = segurar('POST', '/api/convites');
  await botao(page, GERAR).tap();
  await expect.poll(() => preso.presas.length).toBe(1);
  await link(page, 'Voltar').tap();
  await expect(page).toHaveURL(servidor.url + urlDe.cliente(loja));
  servidor.antes = null;
  // Corta no meio da resposta: sem byte nenhum, o Chromium repetiria o envio sozinho.
  for (const [, res] of preso.presas) {
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.write('{', () => res.destroy());
  }
  await expect(page.getByText(`Sem resposta do sistema. A pessoa ${outra.nome} pode não ter sido cadastrada. Confira na lista.`)).toBeVisible();
  expect(vistos).toEqual([]);
  // O descartado não foi visto por ninguém, e gerar outro funciona.
  await page.goto(servidor.url + EQUIPE);
  await cartao(page, pessoa.nome).tap();
  await botao(page, 'Gerar novo link').tap();
  await pergunta(page).getByRole('button', { name: 'Gerar link' }).tap();
  await estaNoLink(page, pessoa);
  await expect.poll(() => vistos.length).toBeGreaterThan(0);
});

test('resposta perdida ou demorada com a tela aberta: avisa, mantém tudo, e repetir não cria outra pessoa', async ({ page, context }) => {
  await page.clock.install();
  await abrir(page, context, `${EQUIPE}nova/`);
  const pessoa = novaPessoa('Perdida');
  await preencher(page, pessoa);
  const mantido = async ({ nome, telefone, papel }) => {
    await expect(campo(page, 'Nome')).toHaveValue(nome);
    await expect(campo(page, 'Telefone com DDD')).toHaveValue(telefone);
    await expect(campo(page, 'Papel')).toHaveValue(papel);
  };
  perderResposta('POST', '/api/convites');
  await botao(page, GERAR).tap();
  await expect(alerta(page)).toHaveText(TALVEZ);
  await mantido(pessoa);
  await conferir(page, 'resposta perdida');
  servidor.antes = null;
  await botao(page, GERAR).tap();
  await expect(campo(page, 'Telefone com DDD')).toHaveAccessibleDescription(`Este telefone já é de ${pessoa.nome}, da equipe.`);
  await expect(campo(page, 'Telefone com DDD')).toBeFocused();
  await mantido(pessoa);
  expect(await sql('select count(*)::int as n from convites where telefone = $1', [pessoa.telefone])).toEqual([{ n: 1 }]);

  const lenta = novaPessoa('Lenta', 'admin');
  await preencher(page, lenta);
  const { presas } = segurar('POST', '/api/convites');
  await botao(page, GERAR).tap();
  await expect.poll(() => presas.length).toBe(1);
  await page.clock.runFor(16_000);
  await expect(alerta(page)).toHaveText(TALVEZ);
  await mantido(lenta);
});

test('28: sair ou trocar de conta em outra aba some com o link, e o histórico não o traz de volta para a outra pessoa', async ({ page, context }) => {
  const vistos = await anotarLinks(context);
  await abrir(page, context, EQUIPE);
  await link(page, 'Nova pessoa').tap();
  const { token } = await gerarNaEquipe(page, novaPessoa('Outra aba'));
  const outra = await context.newPage();
  await outra.goto(servidor.url);
  await sair(outra, contas.admin);
  await estaFora(page);
  await semLink(page, token);
  vistos.length = 0;
  await entrar(outra, pessoas.socio.telefone);
  await estaDentro(outra, pessoas.socio);
  await estaDentro(page, pessoas.socio);
  for (const mover of ['goBack', 'goBack', 'goBack', 'goForward', 'goForward']) {
    await page[mover]({ timeout: 5000 }).catch(() => {});
    if (page.url().startsWith(servidor.url)) {
      await page.waitForTimeout(150);
      await semLink(page, token);
    }
  }
  expect(vistos).toEqual([]);
});

test('28: perder a sessão, ou deixar de ser admin, some com o link ao voltar para o app', async ({ page, context }) => {
  const vistos = await anotarLinks(context);
  const temporario = await criarPessoa(novo('Temporário'), { papel: 'admin' });
  for (const tirar of ['desativar', 'rebaixar']) {
    await abrir(page, context, `${EQUIPE}nova/`, temporario);
    const { token } = await gerarNaEquipe(page, novaPessoa('Sessão'));
    if (tirar === 'desativar') await api('PATCH', `/perfis/${temporario.id}`, { ativo: false });
    // Direto no banco, para a sessão continuar valendo com outro papel.
    else await sql("update perfis set papel = 'funcionario' where id = $1", [temporario.id]);
    await voltarParaFrente(page);
    if (tirar === 'desativar') await estaFora(page);
    else await estaNoInicio(page, 'funcionario');
    await semLink(page, token);
    vistos.length = 0;
    await page.goBack({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(200);
    expect([tirar, vistos]).toEqual([tirar, []]);
    await api('PATCH', `/perfis/${temporario.id}`, { ativo: true });
  }
});

test('28: voltar e avançar pelo histórico, recarregar e "Pronto" não trazem o link de volta', async ({ page, context }) => {
  await abrir(page, context, EQUIPE);
  const saidas = {
    'pelo menu e voltar': async () => {
      await item(page, 'Pedidos').tap();
      await estaNoInicio(page, 'admin');
      await page.goBack();
      await estaNaTela(page, 'admin', TELA.nova);
    },
    'voltar e avançar': async () => {
      await page.goBack();
      await estaNaTela(page, 'admin', TELA.equipe);
      await page.goForward();
      await estaNaTela(page, 'admin', TELA.nova);
    },
    recarregar: () => page.reload(),
  };
  for (const [nome, sairEVoltar] of Object.entries(saidas)) {
    await page.goto(servidor.url + EQUIPE);
    await link(page, 'Nova pessoa').tap();
    const { token } = await gerarNaEquipe(page, novaPessoa('Histórico'));
    await sairEVoltar();
    // Formulário novo e vazio.
    await expect(campo(page, 'Nome')).toHaveValue('');
    expect([nome, await page.getByText('Link de acesso de').count()]).toEqual([nome, 0]);
    await semLink(page, token);
  }
  // "Pronto" troca a tela do link pela lista: voltar não passa mais por ela.
  await page.goto(servidor.url + EQUIPE);
  await link(page, 'Nova pessoa').tap();
  const { token } = await gerarNaEquipe(page, novaPessoa('Pronto'));
  await link(page, 'Pronto').tap();
  await estaNaTela(page, 'admin', TELA.equipe);
  await page.goBack();
  await estaNaTela(page, 'admin', TELA.equipe);
  await semLink(page, token);
});

test('29: ir ao WhatsApp e voltar, sem e com internet, mantém o link na tela e não gera outro', async ({ page, context }) => {
  await abrir(page, context, `${EQUIPE}nova/`);
  const pessoa = novaPessoa('Fica');
  const { endereco } = await gerarNaEquipe(page, pessoa);
  const continua = async () => {
    await expect(page.getByRole('heading', { name: `Link de acesso de ${pessoa.nome}` })).toBeVisible();
    await expect(campo(page, 'Link')).toHaveValue(endereco);
  };
  const consultas = () => servidor.pedidos.filter(({ url }) => url === '/api/sessao').length;
  for (let i = 0; i < 3; i += 1) {
    const antes = consultas();
    await voltarParaFrente(page);
    await expect.poll(consultas).toBeGreaterThan(antes);
    await continua();
  }
  await context.setOffline(true);
  await voltarParaFrente(page);
  await expect(faixa(page)).toContainText(TEXTOS.semInternet);
  await continua();
  await conferir(page, 'link sem internet');
  await context.setOffline(false);
  await expect(botao(page, 'Tentar de novo')).toHaveCount(0);
  await continua();
  expect(await sql('select count(*)::int as n from convites where telefone = $1', [pessoa.telefone])).toEqual([{ n: 1 }]);
});

test('16, 18 e 21: editar pela tela: nome não derruba; telefone e papel tiram do aparelho; desativar e reativar', async ({ page, context, browser }) => {
  const nina = await criarPessoa(novo('Nina'));
  const celular = await browser.newContext();
  try {
    const dela = await celular.newPage();
    await abrir(dela, celular, '/', nina);
    await estaDentro(dela, nina);
    await abrir(page, context, EQUIPE);
    const abrirCadastro = async () => {
      await cartao(page, nina.nome).tap();
      await estaNaTela(page, 'admin', TELA.editar);
      await expect(campo(page, 'Nome')).toHaveValue(nina.nome);
    };
    const salvou = async (aviso = 'Pessoa salva.') => {
      await estaNaTela(page, 'admin', TELA.equipe);
      await avisou(page, aviso);
    };
    await abrirCadastro();
    await expect(campo(page, 'Telefone com DDD')).toHaveValue(telefoneNaTela(nina.telefone));
    await expect(campo(page, 'Telefone com DDD')).toHaveAccessibleDescription('Se mudar o telefone, a pessoa sai de todos os aparelhos e entra com o número novo e a mesma senha.');
    await conferir(page, 'editar da equipe');
    nina.nome += ' Maria';
    await campo(page, 'Nome').fill(nina.nome);
    await botao(page, 'Salvar').tap();
    await salvou();
    await voltarParaFrente(dela);
    await abrirConta(dela, nina);

    const antigo = nina.telefone;
    await abrirCadastro();
    nina.telefone = novoTelefone();
    await campo(page, 'Telefone com DDD').fill(nina.telefone);
    await botao(page, 'Salvar').tap();
    await salvou();
    await voltarParaFrente(dela);
    await estaFora(dela);
    await entrar(dela, antigo);
    await expect(dela.getByText('Telefone ou senha errados.')).toBeVisible();
    await entrar(dela, nina.telefone);
    await estaDentro(dela, nina);

    for (const papel of ['admin', 'funcionario']) {
      await abrirCadastro();
      nina.papel = papel;
      await campo(page, 'Papel').selectOption(papel);
      await botao(page, 'Salvar').tap();
      await salvou();
      await expect(cartao(page, nina.nome)).toContainText(papel === 'admin' ? 'Administrador' : 'Funcionário');
      await voltarParaFrente(dela);
      await estaFora(dela);
      await entrar(dela, nina.telefone);
      await estaDentro(dela, nina);
    }

    await abrirCadastro();
    await botao(page, 'Desativar pessoa').tap();
    await expect(page.getByRole('dialog', { name: `Desativar ${nina.nome}?` })).toHaveAccessibleDescription(
      'A pessoa deixa de entrar no sistema agora. O que ela já fez continua registrado. Você pode reativar quando quiser.'
    );
    await conferirTamanhos(page, { semRolar: false });
    // Desistir não grava.
    await pergunta(page).getByRole('button', { name: 'Voltar' }).tap();
    await expect(pergunta(page)).toBeHidden();
    expect((await noBanco(nina.telefone)).ativo).toBe(true);
    await botao(page, 'Desativar pessoa').tap();
    await pergunta(page).getByRole('button', { name: 'Desativar' }).tap();
    await salvou('Pessoa desativada.');
    await expect(page.getByRole('heading', { name: 'Desativadas', exact: true })).toBeVisible();
    await conferir(page, 'equipe com desativada');
    await voltarParaFrente(dela);
    await estaFora(dela);
    await entrar(dela, nina.telefone);
    await expect(dela.getByText('Telefone ou senha errados.')).toBeVisible();

    await abrirCadastro();
    await expect(principal(page)).toContainText('Reative para gerar um link.');
    await expect(botao(page, 'Gerar novo link')).toHaveCount(0);
    await conferir(page, 'editar desativada');
    await botao(page, 'Reativar pessoa').tap();
    await salvou('Pessoa reativada.');
    await entrar(dela, nina.telefone);
    await estaDentro(dela, nina);
  } finally {
    await celular.close();
  }
});

test('novo link com confirmação: tira do aparelho, a etiqueta muda, o link anterior deixa de valer e o novo troca a senha', async ({ page, context, browser }) => {
  const loja = await criarCliente(novo('Loja da Lia'));
  const lia = await criarPessoa(novo('Lia'), { papel: 'cliente', clienteId: loja.id });
  const celular = await browser.newContext();
  try {
    const dela = await celular.newPage();
    await abrir(dela, celular, '/', lia);
    await estaDentro(dela, lia);
    await abrir(page, context, urlDe.cliente(loja));
    const gerar = async () => {
      await cartao(page, lia.nome).tap();
      await estaNaTela(page, 'admin', TELA.editarDoCliente);
      await botao(page, 'Gerar novo link').tap();
      await expect(page.getByRole('dialog', { name: `Gerar novo link para ${lia.nome}?` })).toHaveAccessibleDescription(
        'A pessoa sai de todos os aparelhos agora. A senha atual vale até ela criar outra.'
      );
      await conferirTamanhos(page, { semRolar: false });
      await expect(pergunta(page).getByRole('button', { name: 'Voltar' })).toBeFocused();
    };
    await gerar();
    await pergunta(page).getByRole('button', { name: 'Voltar' }).tap();
    await expect(botao(page, 'Gerar novo link')).toBeFocused();
    await voltarParaFrente(dela);
    await estaDentro(dela, lia);
    await botao(page, 'Gerar novo link').tap();
    await pergunta(page).getByRole('button', { name: 'Gerar link' }).tap();
    const primeiro = await estaNoLink(page, lia);
    await link(page, 'Pronto').tap();
    await expect(page).toHaveURL(servidor.url + urlDe.cliente(loja));
    await expect(cartao(page, lia.nome)).toContainText(`Link de nova senha até ${primeiro.etiqueta}`);
    await voltarParaFrente(dela);
    await estaFora(dela);
    await gerar();
    await pergunta(page).getByRole('button', { name: 'Gerar link' }).tap();
    const segundo = await estaNoLink(page, lia);
    expect(segundo.token).not.toBe(primeiro.token);
    await dela.goto(primeiro.endereco);
    await expect(dela.getByText('Este link não vale mais. Peça um novo para quem enviou.')).toBeVisible();
    await dela.goto(segundo.endereco);
    await campoSenha(dela).fill('outra senha boa');
    await botaoSalvar(dela).tap();
    await estaDentro(dela, lia);
    await sair(dela, lia);
    await entrar(dela, lia.telefone, SENHA);
    await expect(dela.getByText('Telefone ou senha errados.')).toBeVisible();
    await entrar(dela, lia.telefone, 'outra senha boa');
    await estaDentro(dela, lia);

    // Com o cliente desativado não se gera link.
    await api('PATCH', `/clientes/${loja.id}`, { ativo: false });
    await page.goto(servidor.url + urlDe.editarDoCliente(loja, lia));
    await expect(principal(page)).toContainText('O cliente está desativado. Reative o cadastro dele para gerar um link.');
    await expect(botao(page, 'Gerar novo link')).toHaveCount(0);
  } finally {
    await celular.close();
  }
});

test('20 e 22: a própria conta: sem papel, link nem desativar; o nome novo aparece em Conta, e mudar o telefone tira só os outros aparelhos', async ({ page, context, browser }) => {
  const eu = await criarPessoa(novo('Eu mesmo'), { papel: 'admin' });
  const outroCelular = await browser.newContext();
  try {
    const noOutro = await outroCelular.newPage();
    await abrir(noOutro, outroCelular, '/', eu);
    await abrir(page, context, EQUIPE, eu);
    await cartao(page, eu.nome).tap();
    await expect(principal(page)).toContainText('Para trocar o seu papel, a sua senha ou desativar o seu acesso, peça a outro administrador.');
    await expect(campo(page, 'Papel')).toHaveCount(0);
    await expect(principal(page).getByRole('button')).toHaveText(['Salvar']);
    await conferir(page, 'própria conta');
    eu.nome += ' Júnior';
    eu.telefone = novoTelefone();
    await preencher(page, { nome: eu.nome, telefone: eu.telefone });
    await botao(page, 'Salvar').tap();
    await estaNaTela(page, 'admin', TELA.equipe);
    await avisou(page, 'Pessoa salva.');
    await abrirConta(page, eu);
    await voltarParaFrente(noOutro);
    await estaFora(noOutro);
    await page.reload();
    await abrirConta(page, eu);
    await sair(page, eu);
    await entrar(page, eu.telefone);
    await estaDentro(page, eu);
  } finally {
    await outroCelular.close();
  }
});

test('duas pessoas editando a mesma: avisa, "Ver como ficou" pode falhar sem perder nada e depois traz o que foi salvo', async ({ page, context }) => {
  const pessoa = await criarPessoa(novo('Disputada'));
  await abrir(page, context, urlDe.editar(pessoa));
  await campo(page, 'Nome').fill('Nome do tio');
  await campo(page, 'Papel').selectOption('admin');
  await api('PUT', `/perfis/${pessoa.id}`, { nome: `${pessoa.nome} do sócio`, telefone: pessoa.telefone, versao: 1 });
  for (let i = 0; i < 2; i += 1) {
    await botao(page, 'Salvar').tap();
    await expect(alerta(page)).toHaveText(MUDOU);
  }
  await conferir(page, 'conflito');
  await context.setOffline(true);
  await botao(page, 'Ver como ficou').tap();
  await expect(page.getByText(`Não foi possível ver como ficou. ${TEXTOS.semInternet}`)).toBeVisible();
  await expect(campo(page, 'Nome')).toHaveValue('Nome do tio');
  await expect(campo(page, 'Papel')).toHaveValue('admin');
  await context.setOffline(false);
  await botao(page, 'Ver como ficou').tap();
  await expect(campo(page, 'Nome')).toHaveValue(`${pessoa.nome} do sócio`);
  await expect(campo(page, 'Papel')).toHaveValue('funcionario');
  await expect(botao(page, 'Ver como ficou')).toHaveCount(0);
  await campo(page, 'Nome').fill(`${pessoa.nome} juntos`);
  await botao(page, 'Salvar').tap();
  await estaNaTela(page, 'admin', TELA.equipe);
  expect(await noBanco(pessoa.telefone)).toMatchObject({ nome: `${pessoa.nome} juntos`, papel: 'funcionario', versao: 3 });
});

test('32: erros de preenchimento aparecem no campo, com o foco, e nada some', async ({ page, context }) => {
  const loja = await criarCliente(novo('Loja repetida'));
  const existe = await criarPessoa(novo('Já existe'), { papel: 'cliente', clienteId: loja.id, comSenha: false });
  await abrir(page, context, `${EQUIPE}nova/`);
  const errou = async (rotulo, texto) => {
    await expect(campo(page, rotulo)).toHaveAccessibleDescription(texto);
    await expect(campo(page, rotulo)).toBeFocused();
    await conferir(page, texto);
  };
  await botao(page, GERAR).tap();
  await errou('Nome', 'Preencha este campo.');
  await campo(page, 'Nome').fill('Digitado');
  await botao(page, GERAR).tap();
  await errou('Telefone com DDD', 'Preencha este campo.');
  await campo(page, 'Telefone com DDD').fill('98765-4321');
  await botao(page, GERAR).tap();
  await errou('Papel', 'Preencha este campo.');
  await campo(page, 'Papel').selectOption('funcionario');
  await botao(page, GERAR).tap();
  await errou('Telefone com DDD', 'Digite o telefone com DDD.');
  await campo(page, 'Telefone com DDD').fill(`+55 ${telefoneNaTela(existe.telefone)}`);
  await campo(page, 'Telefone com DDD').press('Enter');
  await errou('Telefone com DDD', `Este telefone já é de ${existe.nome}, do cliente ${loja.nome}.`);
  await api('PATCH', `/perfis/${existe.id}`, { ativo: false });
  await botao(page, GERAR).tap();
  await errou('Telefone com DDD', `Este telefone já é de ${existe.nome}, do cliente ${loja.nome}. A pessoa está desativada.`);
  await expect(campo(page, 'Nome')).toHaveValue('Digitado');
  await expect(campo(page, 'Papel')).toHaveValue('funcionario');
  const { telefone } = novaPessoa('x');
  await campo(page, 'Telefone com DDD').fill(telefone);
  await botao(page, GERAR).tap();
  await estaNoLink(page, { nome: 'Digitado', telefone });
});

test('32: toque duplo e Enter repetido enviam uma vez só, e enquanto um grava os outros botões não respondem', async ({ page, context }) => {
  await abrir(page, context, `${EQUIPE}nova/`);
  const repetir = async (alvo, metodo, trecho, outros = []) => {
    const escritas = [];
    const { presas, soltar } = segurar(metodo, trecho);
    const anotar = (req) => req.method() !== 'GET' && escritas.push(`${req.method()} ${req.url()}`);
    page.on('request', anotar);
    await alvo.evaluate((b) => { b.click(); b.click(); });
    await expect(alvo).toHaveAttribute('aria-busy', 'true');
    await page.keyboard.press('Enter');
    for (const outro of outros) {
      const { x, y, width, height } = await outro.evaluate((el) => (el.scrollIntoView({ block: 'center' }), el.getBoundingClientRect().toJSON()));
      await page.touchscreen.tap(x + width / 2, y + height / 2);
    }
    await page.waitForTimeout(150);
    expect([metodo, trecho, presas.length, escritas.length]).toEqual([metodo, trecho, 1, 1]);
    if (outros.length > 0) await expect(pergunta(page)).toHaveCount(0);
    page.off('request', anotar);
    soltar();
  };
  const pessoa = novaPessoa('Dupla');
  await preencher(page, pessoa);
  await repetir(botao(page, GERAR), 'POST', '/api/convites');
  await estaNoLink(page, pessoa);
  await link(page, 'Pronto').tap();
  await cartao(page, pessoa.nome).tap();
  await expect(campo(page, 'Telefone com DDD')).toHaveAccessibleDescription('Se mudar o telefone, o link enviado deixa de valer.');
  await botao(page, 'Gerar novo link').tap();
  await expect(pergunta(page)).toHaveAccessibleDescription('O link anterior deixa de valer.');
  await repetir(pergunta(page).getByRole('button', { name: 'Gerar link' }), 'POST', '/convite');
  await estaNoLink(page, pessoa);
  await link(page, 'Pronto').tap();
  await cartao(page, pessoa.nome).tap();
  await campo(page, 'Nome').fill(`${pessoa.nome} B`);
  await repetir(botao(page, 'Salvar'), 'PUT', '/api/perfis/', [botao(page, 'Gerar novo link'), botao(page, 'Desativar pessoa')]);
  await estaNaTela(page, 'admin', TELA.equipe);
  await cartao(page, `${pessoa.nome} B`).tap();
  await botao(page, 'Desativar pessoa').tap();
  await repetir(pergunta(page).getByRole('button', { name: 'Desativar' }), 'PATCH', '/api/perfis/');
  await estaNaTela(page, 'admin', TELA.equipe);
  await cartao(page, `${pessoa.nome} B`).tap();
  await repetir(botao(page, 'Reativar pessoa'), 'PATCH', '/api/perfis/');
  await estaNaTela(page, 'admin', TELA.equipe);
  expect(await noBanco(pessoa.telefone)).toMatchObject({ versao: 2, ativo: true });
  expect(await sql('select count(*)::int as n from convites where telefone = $1', [pessoa.telefone])).toEqual([{ n: 2 }]);
});

test('sem internet: lista vista continua, criar, editar e gerar link avisam e mantêm tudo, e funcionam ao voltar', async ({ page, context }) => {
  const pessoa = await criarPessoa(novo('Sem rede'));
  await abrir(page, context, EQUIPE);
  await esperarApp(page);
  await page.reload();
  await link(page, 'Nova pessoa').tap();
  const nova = novaPessoa('Offline');
  await preencher(page, nova);
  await context.setOffline(true);
  await botao(page, GERAR).tap();
  await expect(alerta(page)).toHaveText(TALVEZ);
  await expect(campo(page, 'Nome')).toHaveValue(nova.nome);
  await expect(campo(page, 'Telefone com DDD')).toHaveValue(nova.telefone);
  await expect(campo(page, 'Papel')).toHaveValue('funcionario');
  await context.setOffline(false);
  await botao(page, GERAR).tap();
  await estaNoLink(page, nova);
  await link(page, 'Pronto').tap();

  await cartao(page, pessoa.nome).tap();
  await campo(page, 'Nome').fill(`${pessoa.nome} editada`);
  await context.setOffline(true);
  await botao(page, 'Salvar').tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  for (const [abridor, acao] of [['Gerar novo link', 'Gerar link'], ['Desativar pessoa', 'Desativar']]) {
    await botao(page, abridor).tap();
    await pergunta(page).getByRole('button', { name: acao }).tap();
    await expect(pergunta(page).getByRole('alert')).toHaveText(TEXTOS.semInternet);
    await conferirTamanhos(page, { semRolar: false });
    await pergunta(page).getByRole('button', { name: 'Voltar' }).tap();
  }
  await expect(campo(page, 'Nome')).toHaveValue(`${pessoa.nome} editada`);
  await link(page, 'Voltar').tap();
  await expect(alerta(page)).toHaveText('Não foi possível atualizar. A lista pode estar antiga.');
  await expect(cartao(page, pessoa.nome)).toBeVisible();
  await conferir(page, 'equipe antiga');
  expect(await noBanco(pessoa.telefone)).toMatchObject({ nome: pessoa.nome, ativo: true, versao: 1 });
  await context.setOffline(false);
  await expect(alerta(page)).toHaveCount(0);
  const guardados = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (n) => (await caches.open(n)).keys()))).flat().map((r) => new URL(r.url).pathname));
  expect(guardados).toContain(EQUIPE);
  expect(guardados.filter((caminho) => caminho.startsWith('/api'))).toEqual([]);
});

test('31: todos os estados das telas, com os textos definidos e os tamanhos certos', async ({ page, context }) => {
  const loja = await criarCliente(novo('Estados'));
  const doCliente = await criarPessoa(novo('Do cliente'), { papel: 'cliente', clienteId: loja.id });
  const daEquipe = await criarPessoa(novo('Da equipe'));
  await contas.entrarPelaApi(context, servidor.url, pessoas.admin);
  const estado = async (texto) => {
    await expect(principal(page)).toContainText(texto);
    await conferir(page, texto);
  };
  const responder = (caminho, resposta) => page.route((url) => url.pathname === `/api${caminho}`, resposta);
  const falhar = (route) => route.fulfill({ status: 500, json: { success: false, error: { code: 'ERRO_INTERNO', message: 'Algo deu errado. Tente de novo.' } } });
  for (const [consulta, caminho, pronta] of [
    ['/perfis', EQUIPE, cartao(page, daEquipe.nome)], [`/perfis/${daEquipe.id}`, urlDe.editar(daEquipe), campo(page, 'Nome')],
    [`/clientes/${loja.id}/pessoas`, urlDe.cliente(loja), cartao(page, doCliente.nome)], [`/clientes/${loja.id}`, urlDe.novaDoCliente(loja), campo(page, 'Nome')],
    [`/clientes/${loja.id}/pessoas`, urlDe.novaDoCliente(loja), campo(page, 'Nome')], [`/perfis/${doCliente.id}`, urlDe.editarDoCliente(loja, doCliente), campo(page, 'Nome')],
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
  // Pessoa sem acesso.
  const semAcesso = await criarPessoa(novo('Vencida'), { comSenha: false });
  await sql("update convites set expira_em = now() - interval '1 second' where telefone = $1", [semAcesso.telefone]);
  await page.goto(servidor.url + EQUIPE);
  await expect(cartao(page, semAcesso.nome)).toContainText('Sem acesso. Gere um novo link');

  const NENHUM = '00000000-0000-4000-8000-000000000000';
  // Pessoa de outro lugar não abre, mesmo com o id certo.
  for (const [caminho, acao, destino] of [
    [`${EQUIPE}editar/`, 'Ver equipe', TELA.equipe], [`${EQUIPE}editar/?id=x`, 'Ver equipe', TELA.equipe], [urlDe.editar({ id: NENHUM }), 'Ver equipe', TELA.equipe],
    [urlDe.editar(doCliente), 'Ver equipe', TELA.equipe], [urlDe.editarDoCliente(loja, { id: NENHUM }), 'Ver cliente', TELA.cliente], [urlDe.editarDoCliente(loja, daEquipe), 'Ver cliente', TELA.cliente],
  ]) {
    await page.goto(servidor.url + caminho);
    await estado('Pessoa não encontrada.');
    expect(await principal(page).innerText()).not.toMatch(/Do cliente|Da equipe/);
    await link(page, acao).tap();
    await estaNaTela(page, 'admin', destino);
  }
  for (const caminho of [`${CLIENTES}pessoa-nova/`, urlDe.novaDoCliente({ id: NENHUM }), urlDe.editarDoCliente({ id: 'x' }, doCliente)]) {
    await page.goto(servidor.url + caminho);
    await estado('Cliente não encontrado.');
  }
});

test('31: com letra a 200% e nomes longos, nada fica cortado, coberto ou com rolagem lateral, nem na tela do link', async ({ page, context }) => {
  await compartilhar(context, 'sem');
  const longo = (inicio) => `${novo(inicio)} ${'Extraordinariamentecomprido'.repeat(3)}`.slice(0, 60);
  const loja = await criarCliente(`${novo('Supermercado')} ${'Governadordesconhecido'.repeat(4)}`.slice(0, 80));
  const doCliente = await criarPessoa(longo('Maximiliano'), { papel: 'cliente', clienteId: loja.id });
  const daEquipe = await criarPessoa(longo('Wanderleia'), { papel: 'admin' });
  await api('POST', `/perfis/${daEquipe.id}/convite`);
  const parada = await criarPessoa(longo('Desativada'));
  await api('PATCH', `/perfis/${parada.id}`, { ativo: false });
  await contas.entrarPelaApi(context, servidor.url, pessoas.admin);
  const aumentar = () => page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  for (const caminho of [
    EQUIPE, `${EQUIPE}nova/`, urlDe.editar(daEquipe), urlDe.editar(parada), urlDe.cliente(loja), urlDe.novaDoCliente(loja), urlDe.editarDoCliente(loja, doCliente),
  ]) {
    await page.goto(servidor.url + caminho);
    await expect(caminho === EQUIPE ? cartao(page, daEquipe.nome) : caminho === urlDe.cliente(loja) ? cartao(page, doCliente.nome) : campo(page, 'Nome')).toBeVisible();
    await conferir(page, caminho);
    await aumentar();
    expect([caminho, await problemasDaMoldura(page)]).toEqual([caminho, []]);
  }
  await page.goto(servidor.url + urlDe.editar(daEquipe));
  for (const abridor of ['Desativar pessoa', 'Gerar novo link']) {
    await botao(page, abridor).tap();
    await aumentar();
    const medidas = await pergunta(page).evaluate((d) => ({ cabe: d.scrollWidth <= d.clientWidth, direita: d.getBoundingClientRect().right <= innerWidth, base: d.getBoundingClientRect().bottom <= innerHeight }));
    expect([abridor, medidas]).toEqual([abridor, { cabe: true, direita: true, base: true }]);
    if (abridor === 'Desativar pessoa') await pergunta(page).getByRole('button', { name: 'Voltar' }).tap();
  }
  await pergunta(page).getByRole('button', { name: 'Gerar link' }).tap();
  const { endereco } = await estaNoLink(page, daEquipe);
  expect(['link', await problemasDaMoldura(page)]).toEqual(['link', []]);
  await botao(page, 'Copiar link').tap();
  await expect(principal(page).getByText(/^(Link copiado\.|Não foi possível copiar\..*)$/)).toBeVisible();
  expect(['link copiado', await problemasDaMoldura(page)]).toEqual(['link copiado', []]);
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  await conferir(page, 'link');
  // O link inteiro está no campo, que rola por dentro.
  const medidas = await campo(page, 'Link').evaluate((c) => {
    c.scrollLeft = 1e6;
    return { rolou: c.scrollLeft > 0, direita: c.getBoundingClientRect().right <= innerWidth, valor: c.value };
  });
  expect(medidas).toEqual({ rolou: true, direita: true, valor: endereco });
});

test('31: o erro e o aviso que trazem o nome da pessoa também quebram a linha, com palavra longa e letra a 200%', async ({ page, context }) => {
  // A palavra comum só não cabe com letra grande; a outra, nem no tamanho normal.
  for (const palavra of ['Hortifrutigranjeiros', 'Extraordinariamentecompridoextraordinariamen']) {
    const pessoa = await criarPessoa(`${novo('Ana')} ${palavra}`);
    const medir = async (onde) => {
      for (const letra of ['100%', '200%']) {
        await page.evaluate((tamanho) => (document.documentElement.style.fontSize = tamanho), letra);
        const caso = `${onde}, ${palavra}, ${letra}`;
        expect.soft([caso, await problemasDaMoldura(page)]).toEqual([caso, []]);
      }
    };
    await abrir(page, context, `${EQUIPE}nova/`);
    await preencher(page, { nome: 'Outra', telefone: pessoa.telefone, papel: 'admin' });
    await botao(page, GERAR).tap();
    await expect(campo(page, 'Telefone com DDD')).toHaveAccessibleDescription(`Este telefone já é de ${pessoa.nome}, da equipe.`);
    await medir('erro do telefone repetido');

    await page.goto(servidor.url + urlDe.editar(pessoa));
    const { presas, soltar } = segurar('PUT', '/api/perfis/');
    await botao(page, 'Salvar').tap();
    await expect.poll(() => presas.length).toBe(1);
    await link(page, 'Voltar').tap();
    await estaNaTela(page, 'admin', TELA.equipe);
    soltar();
    await avisou(page, `A pessoa ${pessoa.nome} foi salva.`);
    await medir('aviso de quem saiu antes');
  }
});

test('cliente e funcionário não veem nenhuma tela de pessoas, mesmo com o id certo, e a API não é nem chamada', async ({ page, context }) => {
  const loja = await criarCliente(novo('Loja Secreta'));
  const doCliente = await criarPessoa(novo('Secreta'), { papel: 'cliente', clienteId: loja.id });
  const daEquipe = await criarPessoa(novo('Secreto'));
  const vistos = await anotarQuadros(context);
  for (const papel of ['cliente', 'funcionario']) {
    await contas.entrarPelaApi(context, servidor.url, pessoas[papel]);
    const antes = servidor.pedidos.length;
    for (const caminho of [EQUIPE, `${EQUIPE}nova/`, urlDe.editar(daEquipe), urlDe.novaDoCliente(loja), urlDe.editarDoCliente(loja, doCliente)]) {
      await page.goto(servidor.url + caminho);
      await estaNoInicio(page, papel);
    }
    expect(servidor.pedidos.slice(antes).filter(({ url }) => /^\/api\/(perfis|clientes|convites)/.test(url))).toEqual([]);
  }
  expect(vistos.join('\n')).not.toMatch(/Secret|Papel|Telefone com DDD|Gerar/);
});

test('sessão encerrada com a tela aberta: cadastrar, salvar e gerar link encaminham para Entrar, sem gravar', async ({ page, context }) => {
  const temporario = await criarPessoa(novo('Expira'), { papel: 'admin' });
  const alvo = await criarPessoa(novo('Alvo'));
  const encerrar = () => sql('update sessoes set revogada_em = now() where perfil_id = $1', [temporario.id]);
  const nova = novaPessoa('Não entra');
  for (const [caminho, agir] of [
    [`${EQUIPE}nova/`, async () => { await preencher(page, nova); await encerrar(); await botao(page, GERAR).tap(); }],
    [urlDe.editar(alvo), async () => { await campo(page, 'Nome').fill('Não pode'); await encerrar(); await botao(page, 'Salvar').tap(); }],
    [urlDe.editar(alvo), async () => { await botao(page, 'Gerar novo link').tap(); await encerrar(); await pergunta(page).getByRole('button', { name: 'Gerar link' }).tap(); }],
  ]) {
    await abrir(page, context, caminho, temporario);
    await expect(campo(page, 'Nome')).toBeVisible();
    await agir();
    await estaFora(page);
  }
  expect(await noBanco(nova.telefone)).toBeUndefined();
  expect(await noBanco(alvo.telefone)).toMatchObject({ nome: alvo.nome, versao: 1 });
  expect(await sql('select 1 from convites where telefone = $1 and usado_em is null', [alvo.telefone])).toEqual([]);
});
