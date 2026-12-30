// Fatia 1.4, critérios 1 a 16 por outro caminho: contas refeitas à parte, cadastro mexido no meio, muitas ações juntas,
// acesso perdido entre uma chamada e outra, e leitura direto no banco. O caminho comum está em itensDigitados.test.js.
const { randomUUID } = require('crypto');
const { lerComo } = require('../src/config/transacao');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, ligar, semIds } = require('./loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const AMANHA = '2026-12-28';
const FORMAS = ['ligar', 'cadastrar', 'aceitar', 'recusar'];
const relogio = { agora: INICIO };
let banco;
let sistema;
const pessoas = {};
const ids = {};
const lojas = {};
const ruas = {};
const unidades = {};
const produtos = {};
const vinculos = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  ids.funcionario = await sistema.idDe(FUNCIONARIO.telefone);
  pessoas.outroAdmin = await sistema.dentro({ nome: 'Segundo admin', telefone: '10950000009', papel: 'admin' });
  ids.outroAdmin = await sistema.idDe('10950000009');
  pessoas.ninguem = sistema.navegador();
  for (const [i, quem] of ['A', 'A2', 'B'].entries()) {
    const loja = quem[0];
    lojas[loja] ??= (await sql('insert into clientes (nome, telefone, documento) values ($1, $2, $3) returning id', [`Loja ${loja}`, `109800000${i}0`, `SEGREDO-${loja}`]))[0].id;
    pessoas[quem] = await sistema.dentro({ nome: `Pessoa ${quem}`, telefone: `1097000000${i}`, papel: 'cliente', clienteId: lojas[loja] });
    ids[quem] = await sistema.idDe(`1097000000${i}`);
    ruas[loja] ??= (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[loja], `Rua de ${loja}`]))[0].id;
  }
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql('truncate produtos, notas cascade; update unidades set ativo = true; update clientes set ativo = true; update enderecos set ativo = true; update perfis set ativo = true');
  await criarProduto('Tomate', 'Kg', '4.55');
  await criarProduto('Jiló', 'Kg', '3.33');
  await criarProduto('Couve', 'Molho', '2.50');
});
afterEach(() => jest.restoreAllMocks());

async function criarProduto(nome, unidade, preco) {
  const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
  produtos[nome] = id;
  vinculos[nome] = (await sql('insert into produto_unidades (produto_id, unidade_id, principal) values ($1, $2, true) returning id', [id, unidades[unidade]]))[0].id;
  if (preco) await precificar(nome, preco);
}
const precificar = (nome, valor, loja = null, em = INICIO - 1000) =>
  sql('insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por) values ($1, $2, $3, $4, $5)', [vinculos[nome], loja, valor, new Date(em), ids.admin]);
const escrito = (dados) => ({ nome: 'gilo', unidadeId: unidades.Kg, quantidade: 2, ...dados });
const TOMATE = (quantidade = 1) => ({ produtoUnidadeId: vinculos.Tomate, quantidade, precoCentavos: 455 });
const corpo = (dados, loja = 'A') => ({ id: randomUUID(), dataEntrega: AMANHA, enderecoId: ruas[loja], itens: [], itensDigitados: [escrito()], ...dados });
const enviar = (dados, quem = 'A') => pessoas[quem].chamar('post', '/pedidos', dados);
async function pedir(dados, quem = 'A') {
  const res = await enviar(corpo(dados, quem[0]), quem);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data.pedido;
}
const ver = async ({ id }, quem = 'A') => (await pessoas[quem].chamar('get', `/pedidos/${id}`)).body.data.pedido;
const alterar = (pedido, itens, quem = 'A') => pessoas[quem].chamar('put', `/pedidos/${pedido.id}`, { versao: pedido.versao, itens });
const cancelar = ({ id }, quem = 'A') => pessoas[quem].chamar('post', `/pedidos/${id}/cancelar`);
const resolver = (id, forma, dados, quem = 'admin') => pessoas[quem].chamar('post', `/itens-aguardando/${id}/${forma}`, dados);
const aguardando = async () => (await pessoas.admin.chamar('get', '/itens-aguardando')).body.data.itens;
const escritos = ({ itens }) => itens.filter((i) => i.nomeDigitado);
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const codigo = ({ body }) => body.error?.code ?? 'ok';
let ultimo = 0;
const corpoDe = { ligar: () => ({ produtoId: produtos['Jiló'] }), cadastrar: () => ({ nome: `Novo ${(ultimo += 1)}` }), aceitar: () => ({}), recusar: () => ({ motivo: 'Fora de época' }) };
const espiarErros = () => jest.spyOn(console, 'error').mockImplementation(() => {});

async function esperarPresos(quantos) {
  const fim = Date.now() + 5000;
  while (Date.now() < fim) {
    const presos = await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
    if (presos.length >= quantos) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantos} à espera.`);
}
// Faz `comandos` em uma transação de fora e só confirma quando `acao` já está esperando por ela.
async function enquantoEspera(comandos, acao) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query(comandos);
    const esperando = acao().then((r) => r);
    await esperarPresos(1);
    await db.query('commit');
    return await esperando;
  } finally {
    db.release(true);
  }
}

test('1: cinco pedidos misturados ao mesmo tempo, de duas pessoas da loja, entram em uma nota só, com cada item no seu pedido', async () => {
  const conteudos = [
    { itens: [TOMATE()], itensDigitados: [escrito({ nome: 'um' })] }, { itensDigitados: [escrito({ nome: 'dois' }), escrito({ nome: 'dois' })] }, { itens: [TOMATE(2)], itensDigitados: [] },
    { itens: [TOMATE(3)], itensDigitados: undefined }, { itensDigitados: [escrito({ nome: 'cinco', unidadeId: unidades.Caixa })] },
  ];
  const res = await Promise.all(conteudos.map((dados, i) => enviar(corpo(dados), i % 2 ? 'A2' : 'A')));
  expect(res.map((r) => r.status)).toEqual(Array(5).fill(201));
  expect(await sql('select count(distinct n.id)::int as notas, count(distinct p.id)::int as pedidos from notas n left join pedidos p on p.nota_id = n.id')).toEqual([{ notas: 1, pedidos: 5 }]);
  expect(res.map((r) => escritos(r.body.data.pedido).map((i) => i.nome))).toEqual([['um'], ['dois', 'dois'], [], [], ['cinco']]);
  expect(await sql('select pendencias::int, total from notas_resumo')).toEqual([{ pendencias: 4, total: '27.30' }]);
});

test('2: texto estranho no nome, na observação e no motivo é guardado como está ou recusado, nunca erro do servidor', async () => {
  const erros = espiarErros();
  const perigoso = `<img src=x onerror=alert(1)>'; drop table notas; -- "a"`;
  const emoji = '🥕'.repeat(80);
  for (const nome of [perigoso, `${'é'.repeat(80)}`]) expect(escritos(await pedir({ itensDigitados: [escrito({ nome, observacao: nome })] }))[0]).toMatchObject({ nome, observacao: nome });
  // Sem letra nem número não é nome. Invisível some, e controle é recusado.
  expect(erroDe(await enviar(corpo({ itensDigitados: [escrito({ nome: emoji })] })))).toEqual([400, 'CAMPO_INVALIDO', 'itensDigitados']);
  expect(escritos(await pedir({ itensDigitados: [escrito({ nome: 'ji\u200bló' })] }))[0].nome).toBe('jiló');
  for (const ruim of ['a\u0000b', 'a\nb']) {
    expect(erroDe(await enviar(corpo({ itensDigitados: [escrito({ nome: ruim })] })))).toEqual([400, 'CAMPO_INVALIDO', 'itensDigitados']);
    expect(erroDe(await enviar(corpo({ itensDigitados: [escrito({ observacao: ruim })] })))).toEqual([400, 'CAMPO_INVALIDO', 'itensDigitados']);
  }
  const pedido = await pedir();
  const [{ id }] = pedido.itens;
  for (const motivo of ['a\u0000b', 'a\nb', '\u200b']) expect((await resolver(id, 'recusar', { versao: 1, motivo })).status).toBe(400);
  expect((await resolver(id, 'recusar', { versao: 1, motivo: ` ${perigoso}   fim ` })).status).toBe(200);
  expect((await ver(pedido)).itens[0].motivoDaRecusa).toBe(`${perigoso} fim`);
  expect(erros).not.toHaveBeenCalled();
});

test('2: corpo com tipo errado é recusado em todas as rotas, sem mudar nada', async () => {
  const pedido = await pedir();
  const [{ id }] = pedido.itens;
  for (const forma of FORMAS) {
    for (const versao of ['1', 1.5, null, true, [1]]) expect([forma, ...erroDe(await resolver(id, forma, { ...corpoDe[forma](), versao }))]).toEqual([forma, 400, 'CAMPO_INVALIDO', 'versao']);
    expect((await resolver(id, forma, [])).status).toBe(400);
  }
  for (const [forma, campo] of [['ligar', 'produtoId'], ['cadastrar', 'nome'], ['recusar', 'motivo']]) {
    for (const valor of [1, null, {}, ['x']]) expect(erroDe(await resolver(id, forma, { versao: 1, [campo]: valor }))).toEqual([400, 'CAMPO_INVALIDO', campo]);
  }
  for (const itensDigitados of [null, {}, [null], [[]], ['x']]) expect(erroDe(await enviar(corpo({ itensDigitados })))).toEqual([400, 'CAMPO_INVALIDO', 'itensDigitados']);
  expect(await ver(pedido)).toEqual(pedido);
  // O id em maiúsculas é o mesmo item.
  expect((await resolver(id.toUpperCase(), 'ligar', { versao: 1, produtoId: produtos['Jiló'].toUpperCase() })).body.data).toEqual({ item: { id, nome: 'Jiló', unidade: 'Kg', situacao: 'ok' } });
});

test('5 e 10: preço zero é preço; o do cliente vence mesmo mais antigo; mudar o preço depois não altera o item', async () => {
  await precificar('Jiló', '0', lojas.A, INICIO - 9e8);
  const pedido = await pedir();
  await resolver(pedido.itens[0].id, 'ligar', { versao: 1, produtoId: produtos['Jiló'] });
  await precificar('Jiló', '9.00', lojas.A, INICIO);
  expect(await ver(pedido)).toMatchObject({ itensSemPreco: 0, totalCentavos: 0, itens: [{ precoCentavos: 0, subtotalCentavos: 0 }] });
  expect(await sql('select pendencias::int, total from notas_resumo')).toEqual([{ pendencias: 0, total: '0.00' }]);
});

test('5 e 8: o produto fica em falta, perde a unidade ou é desativado enquanto o admin espera: a ligação é recusada', async () => {
  const pedido = await pedir();
  const [{ id }] = pedido.itens;
  const ligarAoJilo = () => resolver(id, 'ligar', { versao: 1, produtoId: produtos['Jiló'] });
  for (const [mudanca, esperado] of [['disponivel = false', 'PRODUTO_INDISPONIVEL'], ['disponivel = true, ativo = false', 'PRODUTO_INDISPONIVEL']]) {
    expect(codigo(await enquantoEspera(`update produtos set ${mudanca} where nome = 'Jiló'`, ligarAoJilo))).toBe(esperado);
  }
  await sql('update produtos set disponivel = true, ativo = true');
  const trava = `select 1 from produtos where id = '${produtos['Jiló']}' for update; update produto_unidades set ativo = false where id = '${vinculos['Jiló']}'`;
  expect(codigo(await enquantoEspera(trava, ligarAoJilo))).toBe('UNIDADE_DIFERENTE');
  // Renomeado enquanto espera: vale o nome de agora.
  await sql('update produto_unidades set ativo = true');
  expect((await enquantoEspera("update produtos set nome = 'Jiló verde' where nome = 'Jiló'", ligarAoJilo)).body.data.item.nome).toBe('Jiló verde');
  // Depois de ligado, o nome fica (RN53).
  await sql("update produtos set nome = 'Outro nome' where nome = 'Jiló verde'");
  expect((await ver(pedido)).itens[0]).toMatchObject({ nome: 'Jiló verde', nomeDigitado: 'gilo' });
});

test('6: cadastrar e desativar a mesma unidade ao mesmo tempo: nunca sobra produto ativo com unidade desativada', async () => {
  const resultados = new Set();
  for (let vez = 0; vez < 12; vez += 1) {
    await sql("truncate notas cascade; update unidades set ativo = true where nome = 'Saco'; update produtos set ativo = false");
    const { itens: [{ id }] } = await pedir({ itensDigitados: [escrito({ unidadeId: unidades.Saco })] });
    const acoes = [() => resolver(id, 'cadastrar', { versao: 1, ...corpoDe.cadastrar() }), () => pessoas.admin.chamar('patch', `/unidades/${unidades.Saco}`, { ativo: false })];
    const res = await Promise.all((vez % 2 ? acoes : acoes.reverse()).map((acao) => acao()));
    expect(res.map((r) => r.status >= 500)).toEqual([false, false]);
    resultados.add(res.map(codigo).sort().join());
    expect(await sql('select 1 from produtos p join produto_unidades v on v.produto_id = p.id join unidades u on u.id = v.unidade_id where p.ativo and v.ativo and not u.ativo')).toEqual([]);
    expect(res.filter((r) => codigo(r) === 'ok')).toHaveLength(1);
  }
  expect([...resultados].filter((r) => !['UNIDADE_INATIVA,ok', 'UNIDADE_EM_USO,ok'].includes(r))).toEqual([]);
});

test('8: a lista acompanha a nota: some ao fechar, volta ao reabrir, some ao cancelar; ordem por entrega e hora do pedido', async () => {
  relogio.agora = INICIO + 2000;
  await pedir({ dataEntrega: '2026-12-30', itensDigitados: [escrito({ nome: 'quarta' })] });
  await pedir({ itensDigitados: [escrito({ nome: 'segunda depois' })] }, 'B');
  relogio.agora = INICIO + 1000;
  const primeiro = await pedir({ itensDigitados: [escrito({ nome: 'segunda antes' })] });
  const nomes = async () => (await aguardando()).map((i) => i.nome);
  expect(await nomes()).toEqual(['segunda antes', 'segunda depois', 'quarta']);
  await sql("update notas set status = 'confirmada' where data_entrega = $1", [AMANHA]);
  expect(await nomes()).toEqual(['quarta']);
  await sql("update notas set status = 'aberta' where data_entrega = $1", [AMANHA]);
  expect(await nomes()).toHaveLength(3);
  await cancelar(primeiro);
  expect(await nomes()).toEqual(['segunda depois', 'quarta']);
  expect((await ver(primeiro)).itens[0].situacao).toBe('aguardando');
});

test('10 e 16: total e "preço a confirmar" batem com a conta à parte, na lista, no pedido, no Início e em notas_resumo, a cada passo', async () => {
  // Centavos com meio centavo, somados item a item: 0,333 × 3,33 = 1,10889 vira 1,11.
  const centavos = (quantidade, preco) => Math.round((Math.round(quantidade * 1000) * preco) / 1000);
  const nomes = ['a', 'b', 'c', 'd', 'e'];
  const um = await pedir({ itens: [TOMATE(1.115)], itensDigitados: nomes.map((nome, i) => escrito({ nome, quantidade: 0.333 + i })) });
  const dois = await pedir({ itens: [TOMATE(0.501)], itensDigitados: [escrito({ nome: 'x', quantidade: 0.501 })] }, 'A2');
  const doItem = Object.fromEntries([...um.itens, ...dois.itens].filter((i) => i.nomeDigitado).map((i) => [i.nome, { ...i, preco: null, estado: 'aguardando' }]));
  async function conferir(passo) {
    const conta = (pedido, tomate) => {
      const meus = pedido.itens.flatMap((i) => doItem[i.nomeDigitado] ?? []).filter((i) => i.estado !== 'recusado');
      return {
        totalCentavos: centavos(tomate, 455) + meus.reduce((soma, i) => soma + (i.preco === null ? 0 : centavos(i.quantidade, i.preco)), 0),
        itensSemPreco: meus.filter((i) => i.preco === null).length, quantosItens: meus.length + 1,
      };
    };
    const esperado = [conta(um, 1.115), conta(dois, 0.501)];
    const abertos = [await ver(um), await ver(dois)];
    const { pedidos } = (await pessoas.A.chamar('get', '/pedidos')).body.data;
    for (const [i, { id }] of [um, dois].entries()) {
      expect([passo, abertos[i]]).toMatchObject([passo, esperado[i]]);
      expect([passo, pedidos.find((p) => p.id === id)]).toMatchObject([passo, esperado[i]]);
      expect(abertos[i].itens.reduce((soma, item) => soma + (item.subtotalCentavos ?? 0), 0)).toBe(esperado[i].totalCentavos);
    }
    const nota = { total: esperado[0].totalCentavos + esperado[1].totalCentavos, pendencias: esperado[0].itensSemPreco + esperado[1].itensSemPreco };
    expect(await sql('select (total * 100)::int as total, pendencias::int from notas_resumo')).toEqual([nota]);
    expect((await pessoas.A.chamar('get', '/inicio')).body.data.proximasEntregas).toMatchObject([{ totalCentavos: nota.total, itensSemPreco: nota.pendencias }]);
  }
  await conferir('enviado');
  const passos = [['a', 'ligar', 333, 'ok'], ['b', 'aceitar', null, 'ok'], ['c', 'recusar', null, 'recusado'], ['d', 'cadastrar', null, 'ok']];
  for (const [i, [nome, forma, preco, estado]] of passos.entries()) {
    expect((await resolver(doItem[nome].id, forma, { versao: i + 1, ...corpoDe[forma]() })).status).toBe(200);
    Object.assign(doItem[nome], { preco, estado });
    await conferir(forma);
  }
  expect((await resolver(doItem.x.id, 'ligar', { versao: 1, produtoId: produtos.Tomate })).status).toBe(200);
  Object.assign(doItem.x, { preco: 455, estado: 'ok' });
  await conferir('ligar no outro pedido');
});

test('8: 90 ações de clientes junto com dois admins resolvendo, com o cadastro mudando: nenhum erro do servidor, e o banco fica coerente', async () => {
  const erros = espiarErros();
  const pedidos = [];
  for (let i = 0; i < 6; i += 1) {
    pedidos.push(await pedir({ itens: [TOMATE()], itensDigitados: [escrito({ nome: `x${i}` }), escrito({ nome: `y${i}` })] }, ['A', 'A2', 'B'][i % 3]));
  }
  const donos = (i) => ['A', 'A2', 'B'][i % 3];
  // Cada admin insiste até resolver de cada forma duas vezes: o resultado não depende de quem foi mais rápido.
  const respostasDosAdmins = [];
  const doAdmin = async (quem, desvio) => {
    for (const forma of [...FORMAS, ...FORMAS]) {
      for (let vez = 0, ok = false; !ok; vez += 1) {
        if (vez > 200) throw new Error(`Não conseguiu ${forma}.`);
        const itens = await aguardando();
        const item = itens[(vez * 7 + desvio) % itens.length];
        const r = await resolver(item.id, forma, { versao: item.versao, ...corpoDe[forma]() }, quem);
        respostasDosAdmins.push(r);
        ok = r.status === 200;
      }
    }
  };
  const acoes = [
    async (i) => {
      const alvo = await ver(pedidos[i % 6], donos(i));
      const itens = alvo.itens.filter((x) => x.situacao !== 'recusado').map(({ id, quantidade }) => ({ id, quantidade: quantidade + 1 }));
      return alterar(alvo, itens.slice(i % 5 === 0 && itens.length > 1 ? 1 : 0), donos(i));
    },
    (i) => enviar(corpo({}, donos(i)[0]), donos(i)),
    (i) => (i % 4 === 0 ? cancelar(pedidos[i % 6], donos(i)) : pessoas[donos(i)].chamar('get', `/pedidos/${pedidos[i % 6].id}`)),
  ];
  const doCadastro = async () => {
    for (let i = 0; i < 12; i += 1) {
      await sql("update produtos set disponivel = not disponivel where nome = 'Jiló'");
      // Um de cada vez: juntos seriam uma transação só, com as travas fora da ordem do sistema.
      await sql('update clientes set nome = nome');
      await sql('update enderecos set descricao = descricao');
      await pessoas.admin.chamar('patch', `/clientes/${lojas.B}`, { ativo: i % 2 === 1 });
    }
    await sql('update produtos set disponivel = true');
  };
  const [res] = await Promise.all([Promise.all(Array.from({ length: 90 }, (_, i) => acoes[i % 3](Math.floor(i / 3) + i))), doAdmin('admin', 0), doAdmin('outroAdmin', 3), doCadastro()]);
  res.push(...respostasDosAdmins);
  expect(erros.mock.calls.map((c) => c.map((e) => e?.stack ?? String(e)).join(' '))).toEqual([]);
  expect(res.filter((r) => r.status >= 500)).toEqual([]);
  const previstos = ['ok', 'PEDIDO_MUDOU', 'ITEM_NAO_ENCONTRADO', 'ITEM_FECHADO', 'ITEM_RESOLVIDO', 'PEDIDO_FECHADO', 'PRODUTO_INDISPONIVEL', 'SEM_SESSAO', 'CLIENTE_INATIVO', 'PEDIDO_VAZIO', 'CAMPO_INVALIDO'];
  expect([...new Set(res.map(codigo))].filter((c) => !previstos.includes(c))).toEqual([]);

  // Uma linha em nota_edicoes para cada recusado, e só para ele.
  expect(await sql(`select i.situacao, i.qtd_entregue, count(e.id) from pedido_itens i left join nota_edicoes e on e.pedido_item_id = i.id group by i.id
    having (i.situacao = 'recusado') <> (count(e.id) = 1) or (i.situacao = 'recusado') <> (i.qtd_entregue = 0)`)).toEqual([]);
  expect(await sql('select 1 from pedidos p where p.versao - 1 <> (select count(*) from pedido_versoes v where v.pedido_id = p.id)')).toEqual([]);
  expect(await sql("select 1 from pedido_itens where nome_digitado is not null and produto_unidade_id is null and preco_unitario is not null")).toEqual([]);
  // Produto criado sem item que aponte para ele só se o cliente tirou o item depois.
  expect(await sql(`select p.nome from produtos p where p.nome like 'Novo %' and not exists (select 1 from pedido_versoes v, jsonb_array_elements(v.conteudo->'itens') i
      join produto_unidades u on u.id::text = i->>'produtoUnidadeId' where u.produto_id = p.id)
    and not exists (select 1 from pedido_itens i join produto_unidades u on u.id = i.produto_unidade_id where u.produto_id = p.id)`)).toEqual([]);
  expect(await sql("select 1 from notas where status = 'aberta' group by cliente_id, endereco_id, data_entrega having count(*) > 1")).toEqual([]);
}, 60000);

describe('13: quem pode', () => {
  test('sem login é 401 em todas as rotas; admin rebaixado ou desativado perde o acesso na chamada seguinte', async () => {
    const pedido = await pedir();
    const [{ id }] = pedido.itens;
    const tentar = async (quem) => {
      const res = [await pessoas[quem].chamar('get', '/itens-aguardando')];
      for (const forma of FORMAS) res.push(await resolver(id, forma, { versao: 1, ...corpoDe[forma]() }, quem));
      return res.map((r) => erroDe(r).slice(0, 2));
    };
    expect(await tentar('ninguem')).toEqual(Array(5).fill([401, 'SEM_SESSAO']));
    expect(erroDe(await pessoas.ninguem.chamar('get', '/catalogo/unidades')).slice(0, 2)).toEqual([401, 'SEM_SESSAO']);
    try {
      await sql("update perfis set papel = 'funcionario' where id = $1", [ids.outroAdmin]);
      expect(await tentar('outroAdmin')).toEqual(Array(5).fill([403, 'SEM_PERMISSAO']));
      await sql("update perfis set papel = 'admin', ativo = false where id = $1", [ids.outroAdmin]);
      expect(await tentar('outroAdmin')).toEqual(Array(5).fill([401, 'SEM_SESSAO']));
    } finally {
      await sql("update perfis set papel = 'admin', ativo = true where id = $1", [ids.outroAdmin]);
    }
    expect(await ver(pedido)).toEqual(pedido);
  });

  test('B não lê item, motivo, preço nem versão de A, pela API e pelo banco; a colega da loja lê; ninguém escreve', async () => {
    await precificar('Jiló', '7.77', lojas.A);
    const deA = await pedir({ itensDigitados: [escrito({ nome: 'segredo-nome', observacao: 'segredo-obs' }), escrito({ nome: 'segredo-dois' })] });
    const deB = await pedir({}, 'B');
    const [um, dois] = [deA.itens.find((i) => i.nome === 'segredo-nome'), deA.itens.find((i) => i.nome === 'segredo-dois')];
    await resolver(um.id, 'recusar', { versao: 1, motivo: 'segredo-motivo' });
    await resolver(dois.id, 'ligar', { versao: 2, produtoId: produtos['Jiló'] });

    const respostasDeB = [
      await pessoas.B.chamar('get', `/pedidos/${deA.id}`), await alterar({ id: deA.id, versao: 3 }, [{ id: dois.id, quantidade: 1 }], 'B'), await cancelar(deA, 'B'),
      await alterar(deB, [{ id: dois.id, quantidade: 1 }], 'B'), await enviar({ ...corpo({}, 'B'), id: deA.id }, 'B'), await pessoas.B.chamar('get', '/pedidos'), await pessoas.B.chamar('get', '/catalogo'),
    ];
    expect(respostasDeB.map((r) => r.status)).toEqual([404, 404, 404, 400, 409, 200, 200]);
    for (const r of respostasDeB) expect(semIds(r.text)).not.toMatch(/segredo|777/);
    expect((await ver(deA, 'A2')).itens.map((i) => [i.nome, i.motivoDaRecusa, i.precoCentavos])).toEqual([['Jiló', null, 777], ['segredo-nome', 'segredo-motivo', null]]);

    const CONSULTAS = {
      item: 'select 1 from pedido_itens where pedido_id = $1', motivo: 'select 1 from nota_edicoes e join pedido_itens i on i.id = e.pedido_item_id where i.pedido_id = $1 or i.pedido_id is null',
      versao: 'select 1 from pedido_versoes where pedido_id = $1', pedido: 'select 1 from pedidos where id = $1',
    };
    const ler = async (quem) => Object.fromEntries(await Promise.all(Object.entries(CONSULTAS).map(async ([nome, texto]) => [nome, await lerComo(banco.pool, ids[quem], async (db) => (await db.query(texto, [deA.id])).rowCount)])));
    const tudo = { item: 2, motivo: 1, versao: 2, pedido: 1 };
    const nada = { item: 0, motivo: 0, versao: 0, pedido: 0 };
    expect([await ler('A'), await ler('A2'), await ler('admin'), await ler('B')]).toEqual([tudo, tudo, tudo, nada]);
    const solto = (quem, texto) => lerComo(banco.pool, ids[quem], async (db) => (await db.query(texto)).rowCount);
    expect(await solto('B', 'select 1 from nota_edicoes')).toBe(0);
    expect(await solto('B', "select 1 from precos where valor = 7.77")).toBe(0);
    await sql('update clientes set ativo = false where id = $1', [lojas.A]);
    expect(await ler('A')).toEqual(nada);
    await sql('update clientes set ativo = true');
    for (const comando of ["update pedido_itens set situacao = 'ok'", "update nota_edicoes set motivo = 'x'", 'delete from nota_edicoes', "update pedido_itens set preco_unitario = 0"]) {
      for (const quem of ['A', 'funcionario', 'admin']) await expect(solto(quem, comando)).rejects.toMatchObject({ code: expect.stringMatching(/^(42501|25006)$/) });
    }
  });

  test('nenhuma resposta das rotas novas traz telefone, documento ou quem resolveu, nem é guardada no caminho', async () => {
    const pedido = await pedir({ itensDigitados: FORMAS.map((nome) => escrito({ nome })) });
    const res = [await pessoas.admin.chamar('get', '/itens-aguardando'), await pessoas.A.chamar('get', '/catalogo/unidades')];
    expect(Object.keys(res[0].body.data.itens[0]).sort()).toEqual([
      'cliente', 'dataEntrega', 'endereco', 'id', 'nome', 'notaNumero', 'observacao', 'observacaoDoPedido', 'pedidoEm', 'quantidade', 'unidade', 'unidadeId', 'versao',
    ]);
    for (const [i, forma] of FORMAS.entries()) res.push(await resolver(pedido.itens.find((x) => x.nome === forma).id, forma, { versao: i + 1, ...corpoDe[forma]() }));
    res.push(await pessoas.A.chamar('get', `/pedidos/${pedido.id}`), await resolver(pedido.itens[0].id, 'aceitar', { versao: 9 }));
    expect(res.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200, 200, 409]);
    for (const r of res) {
      expect(r.headers['cache-control']).toBe('no-store');
      expect(semIds(r.text)).not.toMatch(/SEGREDO|1098|1097|1095|1090|Pessoa|Tio|Segundo admin|telefone|documento/);
    }
  });
});

test('4 e 11: cliente e admin se revezam no mesmo pedido: cada versão tem quem mudou, e juntas contam a história', async () => {
  let pedido = await pedir({ itens: [TOMATE()], itensDigitados: [escrito({ nome: 'um' }), escrito({ nome: 'dois' })] });
  const id = Object.fromEntries(pedido.itens.map((i) => [i.nome, i.id]));
  const retratos = [];
  const passo = async (acao) => {
    retratos.push((await ver(pedido)).itens);
    expect((await acao()).status).toBe(200);
    pedido = await ver(pedido);
  };
  await passo(() => alterar(pedido, [{ id: id.Tomate, quantidade: 1 }, { id: id.um, quantidade: 1.255 }, { id: id.dois, quantidade: 2 }]));
  await passo(() => resolver(id.um, 'ligar', { versao: 2, produtoId: produtos['Jiló'] }));
  await passo(() => alterar(pedido, [{ id: id.Tomate, quantidade: 1 }, { id: id.um, quantidade: 5 }, { id: id.dois, quantidade: 3 }], 'A2'));
  await passo(() => resolver(id.dois, 'recusar', { versao: 4, motivo: 'Acabou' }, 'outroAdmin'));
  await passo(() => alterar(pedido, [{ id: id.um, quantidade: 5 }]));
  const versoes = await sql('select conteudo, alterado_por from pedido_versoes');
  // Todas têm a mesma hora do relógio de teste: compara sem ordem.
  const campos = (itens) => itens.map(({ id: i, quantidade, situacao, nome, precoCentavos }) => [i, quantidade, situacao, nome, precoCentavos].join()).sort().join(';');
  expect(versoes.map((v) => campos(v.conteudo.itens)).sort()).toEqual(retratos.map(campos).sort());
  expect(versoes.map((v) => v.alterado_por).sort()).toEqual([ids.A, ids.A, ids.A2, ids.admin, ids.outroAdmin].sort());
  // A recusa registra a quantidade que valia, e não a do primeiro envio.
  expect(await sql('select qtd_antes::float, qtd_depois::float, editado_por from nota_edicoes')).toEqual([{ qtd_antes: 3, qtd_depois: 0, editado_por: ids.outroAdmin }]);
  expect(pedido.itens.map((i) => [i.nome, i.quantidade, i.situacao, i.motivoDaRecusa])).toEqual([['dois', 3, 'recusado', 'Acabou'], ['Jiló', 5, 'ok', null]]);
  expect(pedido.totalCentavos).toBe(1665);
});

test('11: aumentar o escrito respeita a unidade dele, resolvido ou não: 2,5 só em Kg', async () => {
  const pedido = await pedir({ itensDigitados: [escrito({ nome: 'caixa', unidadeId: unidades.Caixa }), escrito({ nome: 'kg' })] });
  const id = Object.fromEntries(pedido.itens.map((i) => [i.nome, i.id]));
  const com = (caixa, kg) => [{ id: id.caixa, quantidade: caixa }, { id: id.kg, quantidade: kg }];
  expect(codigo(await alterar(pedido, com(2.5, 2.5)))).toBe('QUANTIDADE_INTEIRA');
  await resolver(id.caixa, 'aceitar', { versao: 1 });
  expect(codigo(await alterar({ ...pedido, versao: 2 }, com(2.5, 2.5)))).toBe('QUANTIDADE_INTEIRA');
  expect((await alterar({ ...pedido, versao: 2 }, com(3, 2.5))).body.data.pedido.itens.map((i) => i.quantidade)).toEqual([3, 2.5]);
});
