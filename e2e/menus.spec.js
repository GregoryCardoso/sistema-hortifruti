// Fatia 0.4, critérios 10 a 18: o menu de cada perfil, telas alheias, tamanhos, foco, histórico e o endereço para voltar.
const { test, expect } = require('@playwright/test');
const { abrirServidor, conferirTamanhos, problemasDaMoldura, esperarApp, quemEntrou } = require('./helpers');
const { abrirContas, entrar, estaDentro, estaFora } = require('./contas');
const { MENUS, DENTRO_DE_MAIS, CADASTROS, telasDe, alheiasA, inicioDe, menu, item, titulo, estaNaTela, estaNoInicio, anotarQuadros } = require('./telas');

const PAPEIS = Object.keys(MENUS);
const CONTA = ['Conta', '/conta/'];
// O banco deste arquivo é novo: só tem as sete unidades da migração, as pessoas de teste e o cliente de uma delas.
const SEM_ENTREGA = 'Nenhuma nota para entregar. As notas aparecem aqui depois de emitidas.';
const SEM_NADA_A_RECEBER = 'Ver recebidosNenhuma nota para receber. As notas aparecem aqui depois de entregues.';
const PRONTAS_DO_MENU = {
  cliente: {
    Início: 'Próxima entregaNenhuma entrega marcada.PagamentosNada em aberto.', Catálogo: 'Nenhum produto no catálogo.Não encontrei o produto', Pedidos: 'Você ainda não fez nenhum pedido.Ver catálogo',
    Notas: 'MostrarTodasPendentesParciaisPagasVocê ainda não tem nota. As notas aparecem aqui depois da entrega.Controle interno, sem valor fiscal',
  },
  admin: {
    Pedidos: 'Somar por produtoEncomendasBuscar clienteData da entregaMostrando todas as datas.Nenhum pedido pendente. As notas emitidas ficam em Notas.',
    Entregas: SEM_ENTREGA,
    Coleta: /^Dia da coletaPreços da compraColeta de [^,]+, \d\d\/\d\dNada lançado neste dia\.$/,
    // As opções das duas listas também são texto da tela.
    Notas: 'Número da notaSituaçãoTodasEm andamentoAtrasadasAbertaEmitidaEm rotaEntregueCanceladaPagamentoTodosEm abertoPendenteParcialPagoData da entregaClienteTodos os clientesLoja de Pessoa clienteNenhuma nota encontrada.',
  },
  funcionario: {
    Hoje: /^Data da entregaHoje, [^,]+, \d\d\/\d\dAmanhã, [^,]+, \d\d\/\d\dNotas de [^,]+, \d\d\/\d\dNenhuma nota para este dia\.$/,
    Entregas: SEM_ENTREGA,
    Coleta: /^Dia da coletaHoje, [^,]+, \d\d\/\d\dOntem, [^,]+, \d\d\/\d\dColeta de [^,]+, \d\d\/\d\dNada lançado neste dia\.$/,
    Receber: `Venda na pedra${SEM_NADA_A_RECEBER}`,
  },
  fornecedor: { 'Minhas entregas': 'Horta de Pessoa fornecedorNenhuma entrega ainda.' },
};
const PRONTAS = {
  // As setas do mês são botões. Os números dependem do dia: estão em financeiro.spec.js.
  Financeiro: { conteudo: /^PeríodoHojeSemanaMêsEscolher datas.*Resultado.*Caixa.*Hoje, de todos os mesesA receber R\$\s0,00A pagar R\$\s0,00Lançamentos Recebido por pessoa Mais vendidos Exportar mês $/, comBotoes: true },
  Receber: { conteudo: SEM_NADA_A_RECEBER },
  // O cursor já começa no total.
  'Venda na pedra': { conteudo: /Como recebeu.*Ver vendas do diaVendido na pedra hoje: R\$\s0,00$/, comBotoes: true, foco: 'Total da venda, em R$' },
  Produtos: { conteudo: 'Nenhum produto cadastrado.', nova: CADASTROS.find(([nome]) => nome === 'Novo produto') },
  Unidades: { conteudo: 'BandejaCaixaDúziaKgAceita quantidade quebrada, como 2,5.MolhoSacoUnidade', nova: CADASTROS.find(([nome]) => nome === 'Nova unidade') },
  // Sem nada para pôr preço, não há campo nem botão.
  'Preços do dia': { conteudo: 'Nenhum produto cadastrado.' },
  Clientes: { conteudo: /^Buscar clienteLoja de Pessoa cliente\(10\) 9\d{4}-\d{4}Sem endereço$/, nova: CADASTROS.find(([nome]) => nome === 'Novo cliente') },
  Fornecedores: { conteudo: 'Buscar fornecedorHorta de Pessoa fornecedorNada a pagar', nova: CADASTROS.find(([nome]) => nome === 'Novo fornecedor') },
  Perdas: { conteudo: 'Nenhuma perda lançada.', nova: CADASTROS.find(([nome]) => nome === 'Lançar perda'), pronto: 'Escrever o nome' },
  Estoque: {
    conteudo: 'Para começar, conte o que tem no galpão. Só o que acontecer depois da contagem entra na conta.',
    nova: CADASTROS.find(([nome]) => nome === 'Contar produto'), pronto: 'Escrever o nome',
  },
  Equipe: {
    conteudo: /^Pessoa funcionario\(10\) 9\d{4}-\d{4}FuncionárioTio do Teste\(10\) 9\d{4}-\d{4}Administrador$/,
    nova: CADASTROS.find(([nome]) => nome === 'Nova pessoa da equipe'),
    // O título inteiro não cabe no botão com letra a 200%.
    acao: 'Nova pessoa',
  },
  // A data do exemplo depende do dia: está em configuracoes.spec.js.
  Configurações: { conteudo: /^Até quando o cliente pode pedirHoraQuandoNo dia da entregaNo dia anterior2 dias antes.*13 dias antesPara entrega .*, o cliente pede até .*, às 18:00\..*A equipe não tem horário limite\.Salvar$/, comBotoes: true },
};
const COM_ROLAGEM = ['Mais', 'Financeiro', 'Exportar mês', 'Venda na pedra', 'Unidades', 'Novo produto', 'Novo cliente'];

let contas;
let servidor;
const pessoas = {};
test.beforeAll(async () => {
  contas = await abrirContas();
  servidor = await abrirServidor({ pool: contas.banco.pool });
  for (const papel of PAPEIS) {
    pessoas[papel] = papel === 'admin' ? { ...contas.admin, caminho: await contas.novoLinkDoAdmin() } : await contas.convidar(`Pessoa ${papel}`, papel);
    await contas.criarPelaApi(servidor.url, pessoas[papel]);
  }
});
// O servidor é o mesmo para o arquivo todo.
test.afterEach(() => {
  servidor.antes = null;
});
test.afterAll(async () => {
  await servidor?.fechar();
  await contas?.banco.apagar();
});
// Entra direto pela API, para o teste começar já dentro.
const comoPapel = (context, papel) => contas.entrarPelaApi(context, servidor.url, pessoas[papel]);

for (const papel of PAPEIS) {
  test(`10, 12, 14 a 16: ${papel} percorre todas as telas pelo menu, sem recarregar e sem erro`, async ({ page, context }) => {
    await comoPapel(context, papel);
    const erros = [];
    page.on('pageerror', (err) => erros.push(err.message));
    page.on('response', (res) => res.status() >= 400 && erros.push(`${res.status()} ${res.url()}`));
    // Sair da lista cancela a consulta dela que ainda não respondeu. Qualquer outra falha conta.
    const cancelada = (req) => /\/api\/(produtos|unidades|configuracoes|clientes|perdas|estoque|receber|vendas-pedra|fornecedores|fornecedores\/[^/]+\/conta(\?[^/]*)?|perfis|catalogo|pedidos|opcoes-de-entrega|inicio|itens-aguardando|precos|painel|painel\/pedidos|painel\/pedidos\/por-produto|entregas|coleta|coleta\/opcoes|compras|financeiro\/[^/]*|pedir-para|notas\?[^/]*|minhas-notas(\?[^/]*)?|minhas-entregas|encomendas\?[^/]*)$/.test(req.url()) && req.failure().errorText === 'net::ERR_ABORTED';
    page.on('requestfailed', (req) => cancelada(req) || erros.push(`falhou ${req.url()}`));
    await page.goto(servidor.url);
    await estaNoInicio(page, papel);
    // Na primeira abertura, o foco fica onde o navegador põe.
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.evaluate(() => (window.semRecarregar = true));

    const conferir = async (tela, ativo, { comBotoes = tela === CONTA, foco } = {}) => {
      const [nome] = tela;
      await estaNaTela(page, papel, tela);
      await expect(page).toHaveTitle(`${nome} | Pedidos`);
      await expect(foco ? page.getByLabel(foco) : titulo(page)).toBeFocused();
      const marcados = await menu(page).getByRole('link').evaluateAll((links) => links.filter((a) => a.ariaCurrent).map((a) => [a.innerText.trim(), a.getAttribute('aria-current')]));
      expect(marcados).toEqual(ativo);
      if (!comBotoes) await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
      expect(await page.evaluate(() => window.semRecarregar)).toBe(true);
    };

    // O primeiro item é a tela atual: começa pelo segundo e termina nele.
    const [primeiro, ...outros] = MENUS[papel];
    // Com um item só, sai por Conta para poder voltar por ele.
    if (outros.length === 0) {
      await page.getByRole('link', { name: 'Conta', exact: true }).tap();
      await conferir(CONTA, []);
    }
    for (const tela of [...outros, primeiro]) {
      await item(page, tela[0]).tap();
      await conferir(tela, [[tela[0], 'page']]);
      if (tela[0] !== 'Mais') await expect(page.getByRole('main')).toHaveText(PRONTAS_DO_MENU[papel][tela[0]]);
    }
    if (papel === 'admin') {
      await item(page, 'Mais').tap();
      const links = page.getByRole('main').getByRole('link');
      await expect(links).toHaveText(DENTRO_DE_MAIS.map(([nome]) => nome));
      for (const tela of DENTRO_DE_MAIS) {
        await page.getByRole('main').getByRole('link', { name: tela[0], exact: true }).tap();
        await conferir(tela, [['Mais', 'true']], PRONTAS[tela[0]]);
        const { conteudo, nova, acao = nova?.[0], pronto = 'Salvar' } = PRONTAS[tela[0]];
        await expect(page.getByRole('main')).toHaveText(conteudo);
        // A tela de dentro também marca "Mais", e "Voltar" leva à lista.
        if (nova) {
          await page.getByRole('link', { name: acao, exact: true }).tap();
          await expect(page.getByRole('main').getByRole('button', { name: pronto })).toBeVisible();
          await conferir(nova, [['Mais', 'true']], { comBotoes: true });
          await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
          await conferir(tela, [['Mais', 'true']]);
        }
        await page.getByRole('link', { name: 'Voltar', exact: true }).tap();
        await conferir(['Mais', '/equipe/mais/'], [['Mais', 'page']]);
      }
    }
    await page.getByRole('link', { name: 'Conta', exact: true }).tap();
    await conferir(CONTA, []);
    expect(erros).toEqual([]);
  });

  test(`11: ${papel} abre pelo endereço as telas dos outros e não vê nenhum quadro delas`, async ({ page, context }) => {
    test.setTimeout(90_000);
    await comoPapel(context, papel);
    const vistos = await anotarQuadros(context);
    await page.goto(servidor.url);
    await estaNoInicio(page, papel);
    await expect(page.getByRole('main')).not.toContainText('Carregando');
    // Dá tempo de o último quadro ser anotado.
    const inicio = await page.evaluate(() => document.body.innerText);
    await expect.poll(() => vistos.at(-1)).toBe(inicio);
    // O Início do cliente e Hoje ou Pedidos da equipe também aparecem enquanto cada resposta não chega.
    const semRespostas = (texto) =>
      texto
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/Hoje, \S+, \S+ Amanhã, \S+, \S+/, 'Hoje')
        .replace(' Pagamentos Nada em aberto.', '')
        .replace(/Nenhuma entrega marcada\.|Horta de Pessoa fornecedor Nenhuma entrega ainda\.|Nenhum pedido pendente\. As notas emitidas ficam em Notas\.|Notas de \S+, \S+ Nenhuma nota para este dia\./g, 'Carregando...');
    const alheias = alheiasA(papel);
    expect(alheias).toHaveLength({ cliente: 89, funcionario: 78, admin: 12, fornecedor: 97 }[papel]);
    for (const caminho of [...alheias, ...alheias.slice(0, 2).map((c) => `${c}?id=5`)]) {
      vistos.length = 0;
      await page.goto(servidor.url + caminho);
      await estaNoInicio(page, papel);
      await expect.poll(() => vistos.at(-1)).toBe(inicio);
      // Só estes quadros podem existir: nada, "Verificando" e a própria tela inicial.
      const estranhos = vistos.filter((texto) => texto.trim() !== '' && semRespostas(texto) !== semRespostas(inicio) && !/^Pedidos\s+Pedidos e entregas de hortifruti\s+Verificando o sistema\.\.\.$/.test(texto.trim()));
      expect([caminho, estranhos]).toEqual([caminho, []]);
      // `replace`: a tela alheia não fica no histórico.
      await page.goBack();
      await expect(page).not.toHaveURL((url) => url.pathname === caminho.split('?')[0]);
      await page.goForward();
      // Sem esperar, a próxima navegação interromperia esta.
      await estaNoInicio(page, papel);
    }
  });

  test(`13: ${papel}: tamanhos, menu sempre à vista e letra em 200% em todas as telas`, async ({ page, context }) => {
    await comoPapel(context, papel);
    for (const tela of [...telasDe(papel), CONTA]) {
      await page.goto(servidor.url + tela[1]);
      await estaNaTela(page, papel, tela);
      await conferirTamanhos(page, { semRolar: !COM_ROLAGEM.includes(tela[0]) });
      expect([tela[0], await problemasDaMoldura(page)]).toEqual([tela[0], []]);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      expect([tela[0], await problemasDaMoldura(page)]).toEqual([tela[0], []]);
    }
  });
}

test('14: o item ativo se distingue sem cores: negrito, traço em cima e claro sobre escuro', async ({ page, context }) => {
  await comoPapel(context, 'admin');
  await page.goto(`${servidor.url}/equipe/coleta/`);
  await estaNaTela(page, 'admin', ['Coleta', '/equipe/coleta/']);
  const estilos = await menu(page).getByRole('link').evaluateAll((links) => {
    const luz = (cor) => {
      const [r, g, b] = cor.match(/[\d.]+/g).slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const verde = getComputedStyle(document.querySelector('nav')).backgroundColor;
    return links.map((a) => {
      const e = getComputedStyle(a);
      const transparente = (cor) => cor === 'rgba(0, 0, 0, 0)';
      const fundo = luz(transparente(e.backgroundColor) ? verde : e.backgroundColor);
      const contraste = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      return {
        nome: a.innerText.trim(), peso: Number(e.fontWeight), traco: !transparente(e.borderTopColor) && parseFloat(e.borderTopWidth) >= 3,
        contrasteDoTexto: contraste(luz(e.color), fundo), contrasteComOMenu: contraste(fundo, luz(verde)),
      };
    });
  });
  const ativo = estilos.find((e) => e.nome === 'Coleta');
  expect(ativo.traco).toBe(true);
  expect(ativo.contrasteComOMenu).toBeGreaterThan(3);
  for (const e of estilos) {
    expect(e.contrasteDoTexto).toBeGreaterThan(4.5);
    if (e !== ativo) expect([e.traco, e.peso < ativo.peso, e.contrasteComOMenu]).toEqual([false, true, 1]);
  }
});

test('15: voltar leva à tela anterior e, da inicial, sai do app sem passar por / nem /entrar', async ({ page }) => {
  const passou = [];
  await page.goto(servidor.url);
  await estaFora(page);
  await entrar(page, pessoas.cliente.telefone);
  await estaDentro(page, pessoas.cliente);
  await item(page, 'Notas').tap();
  await estaNaTela(page, 'cliente', ['Notas', '/cliente/notas/']);
  await item(page, 'Catálogo').tap();
  await estaNaTela(page, 'cliente', ['Catálogo', '/cliente/catalogo/']);
  page.on('framenavigated', (frame) => frame.url() !== passou.at(-1) && passou.push(frame.url()));
  await page.goBack();
  await estaNaTela(page, 'cliente', ['Notas', '/cliente/notas/']);
  await expect(titulo(page)).toBeFocused();
  await page.goBack();
  await estaNoInicio(page, 'cliente');
  await page.goBack();
  expect(page.url()).toBe('about:blank');
  expect(passou).toEqual([`${servidor.url}/cliente/notas/`, `${servidor.url}/cliente/inicio/`, 'about:blank']);
});

test('17: sem sessão, volta para o endereço pedido depois de entrar; outro perfil vai para a própria tela inicial', async ({ page, browser }) => {
  await page.goto(`${servidor.url}/cliente/notas/?id=5`);
  await expect(titulo(page)).toHaveText('Entrar');
  await expect(page).toHaveURL(`${servidor.url}/entrar/?voltar=%2Fcliente%2Fnotas%2F%3Fid%3D5`);
  await conferirTamanhos(page);
  // Errar a senha não perde o endereço.
  await entrar(page, pessoas.cliente.telefone, 'senha errada');
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Telefone ou senha errados.');
  await entrar(page, pessoas.cliente.telefone);
  await expect(page).toHaveURL(`${servidor.url}/cliente/notas/?id=5`);
  await estaNaTela(page, 'cliente', ['Notas', '/cliente/notas/']);

  for (const papel of ['funcionario', 'admin']) {
    const outro = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    const vistos = await anotarQuadros(outro);
    const celular = await outro.newPage();
    await celular.goto(`${servidor.url}/cliente/catalogo/?id=5`);
    await expect(titulo(celular)).toHaveText('Entrar');
    await entrar(celular, pessoas[papel].telefone);
    await estaDentro(celular, pessoas[papel]);
    expect(vistos.join('\n')).not.toMatch(/Catálogo|Início/);
    await outro.close();
  }
});

const MALICIOSOS = [
  '//site.exemplo', '//site.exemplo/cliente/notas/', '/\\site.exemplo', '/\\site.exemplo/cliente/notas/', '\\\\site.exemplo', 'https://site.exemplo/cliente/notas/',
  'https:site.exemplo', 'javascript:document.title="invadido"', 'java\nscript:document.title="invadido"', 'data:text/html,x', '/cliente/../entrar/', '/cliente/%2e%2e/api/sessao',
  '/api/sessao', '/entrar/?voltar=//site.exemplo', '/convite/#x', '\t//site.exemplo', 'http://', '/cliente/nada/', '%', 'http://usuario@site.exemplo/cliente/notas/',
];
test('18: endereço malicioso em ?voltar nunca sai do sistema', async ({ page, context }) => {
  const fora = [];
  await context.route((url) => url.origin !== servidor.url, (route) => {
    fora.push(route.request().url());
    return route.abort();
  });
  page.on('framenavigated', (frame) => new URL(frame.url()).origin !== servidor.url && fora.push(frame.url()));
  page.on('dialog', (dialogo) => fora.push(dialogo.message()));
  // Entrando.
  for (const texto of ['//site.exemplo/cliente/notas/', 'javascript:document.title="invadido"', '/cliente/../entrar/']) {
    await context.clearCookies();
    await page.goto(`${servidor.url}/entrar/?voltar=${encodeURIComponent(texto)}`);
    await entrar(page, pessoas.cliente.telefone);
    await estaDentro(page, pessoas.cliente);
  }
  // Já dentro.
  for (const texto of MALICIOSOS) {
    await page.goto(`${servidor.url}/entrar/?voltar=${encodeURIComponent(texto)}`);
    await estaDentro(page, pessoas.cliente);
    await expect(page).toHaveTitle('Início | Pedidos');
  }
  // Repetido: vale o primeiro.
  await page.goto(`${servidor.url}/entrar/?voltar=/cliente/notas/&voltar=//site.exemplo`);
  await estaNaTela(page, 'cliente', ['Notas', '/cliente/notas/']);
  await page.goto(`${servidor.url}/entrar/?voltar=//site.exemplo&voltar=/cliente/notas/`);
  await estaDentro(page, pessoas.cliente);
  expect(fora).toEqual([]);
});

test('11 e 21: papel adulterado no aparelho mostra só telas vazias, e a resposta do servidor corrige', async ({ page, context }) => {
  await comoPapel(context, 'cliente');
  await page.goto(servidor.url);
  await estaDentro(page, pessoas.cliente);
  await esperarApp(page);
  await context.setOffline(true);
  await page.evaluate(() => {
    const guardado = JSON.parse(localStorage.getItem('quem-entrou'));
    guardado.usuario.papel = 'admin';
    localStorage.setItem('quem-entrou', JSON.stringify(guardado));
  });
  await page.goto(`${servidor.url}/equipe/mais/financeiro/`);
  await estaNaTela(page, 'admin', ['Financeiro', '/equipe/mais/financeiro/']);
  await expect(page.getByRole('main')).toContainText('Hoje, de todos os mesesA receber A pagar Lançamentos Recebido por pessoa Mais vendidos Exportar mês');
  await expect(page.getByRole('main')).not.toContainText('R$');
  // Ao reconectar, o app consulta sozinho. A resposta fica presa para a tela continuar adulterada.
  const presas = [];
  servidor.antes = (req, res) => req.method === 'GET' && req.url === '/api/sessao' && presas.push([req, res]) > 0;
  await context.setOffline(false);
  await expect.poll(() => presas.length).toBe(1);
  // A API recusa, mesmo com o menu de admin na tela.
  const recusado = await page.evaluate(async () => (await fetch('/api/convites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status);
  expect(recusado).toBe(403);
  await estaNaTela(page, 'admin', ['Financeiro', '/equipe/mais/financeiro/']);
  servidor.antes = null;
  servidor.responder(...presas[0]);
  await estaNoInicio(page, 'cliente');
  expect((await quemEntrou(page)).usuario.papel).toBe('cliente');
  expect(inicioDe('cliente')[1]).toBe('/cliente/inicio/');
});
