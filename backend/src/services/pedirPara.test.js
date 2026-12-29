// Pedido feito pela equipe para um cliente (RN04, RN05, RN06 e RN56), pela API e com banco de verdade: quem pode, a nota certa e as corridas.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');

// Domingo, 27/12/2026, 19:00 em São Paulo: o horário do cliente para hoje e amanhã já acabou.
const INICIO = Date.parse('2026-12-27T22:00:00Z');
// O mesmo dia às 15:00: o cliente ainda pede para amanhã.
const NO_PRAZO = Date.parse('2026-12-27T18:00:00Z');
const HOJE = '2026-12-27';
const AMANHA = '2026-12-28';
const TRAVA_DOS_PRECOS = 20261230;
const relogio = { agora: INICIO };
let banco;
let sistema;
const pessoas = {};
const ids = {};
const lojas = {};
const ruas = {};
const unidades = {};
const vinculos = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.ninguem = sistema.navegador();
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  ids.funcionario = await sistema.idDe(FUNCIONARIO.telefone);
  for (const [quem, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
    const dados = await sistema.comoCliente(quem, telefone);
    lojas[quem] = dados.clienteId;
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(telefone);
    ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `Rua de ${quem}`]))[0].id;
  }
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
let erros;
beforeEach(async () => {
  erros = jest.spyOn(console, 'error').mockImplementation(() => {});
  relogio.agora = INICIO;
  await sql('truncate produtos, notas cascade; update unidades set ativo = true; update clientes set ativo = true; update enderecos set ativo = true');
  for (const [nome, unidade] of [['Tomate', 'Caixa'], ['Couve', 'Molho']]) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    vinculos[nome] = (await sql('insert into produto_unidades (produto_id, unidade_id, principal) values ($1, $2, true) returning id', [id, unidades[unidade]]))[0].id;
  }
  await precificar('Tomate', '75.00');
});
// Vale para todos: nunca duas notas vivas do mesmo lugar e dia, nem nota aberta sem pedido, nem erro que ninguém previu.
afterEach(async () => {
  const inesperados = erros.mock.calls.map(String);
  erros.mockRestore();
  expect(inesperados).toEqual([]);
  expect(await sql("select 1 from notas where status in ('aberta', 'confirmada') group by cliente_id, endereco_id, data_entrega having count(*) > 1")).toEqual([]);
  expect(await sql("select 1 from notas n where status in ('aberta', 'confirmada') and not exists (select 1 from pedidos p where p.nota_id = n.id and p.status = 'enviado')")).toEqual([]);
  expect(await sql("select numero from notas_resumo where status = 'confirmada' and pendencias > 0")).toEqual([]);
});

const precificar = (nome, valor, loja = null) =>
  sql('insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por) values ($1, $2, $3, $4, $5)', [vinculos[nome], loja, valor, new Date(NO_PRAZO - 1000), ids.admin]);
const item = (nome, quantidade = 1, precoCentavos) => ({ produtoUnidadeId: vinculos[nome], quantidade, ...(precoCentavos !== undefined && { precoCentavos }) });
const TOMATE = () => item('Tomate', 1, 7500);
const escrito = (dados) => ({ nome: 'gilo', unidadeId: unidades.Caixa, quantidade: 2, ...dados });
const corpo = (dados, loja = 'A') => ({ id: randomUUID(), dataEntrega: AMANHA, enderecoId: ruas[loja], itens: [TOMATE()], ...dados });
const pedirPara = (dados = {}, { quem = 'funcionario', loja = 'A', clienteId = lojas[loja], headers } = {}) =>
  pessoas[quem].chamar('post', `/pedir-para/${clienteId}/pedidos`, corpo(dados, loja), headers);
async function criado(dados, opcoes) {
  const res = await pedirPara(dados, opcoes);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data;
}
const comoCliente = (dados, loja = 'A') => pessoas[loja].chamar('post', '/pedidos', corpo(dados, loja));
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const codigo = ({ body }) => body.error?.code ?? 'ok';
const contar = async () => (await sql('select (select count(*)::int from notas) as notas, (select count(*)::int from pedidos) as pedidos, (select count(*)::int from pedido_itens) as itens'))[0];
const status = async () => (await sql('select status from notas order by numero')).map((n) => n.status);
const automaticas = () => sql("select status_antes, status_depois, feito_por, pedido_id, motivo from nota_historico where automatico order by feito_em, id");
const reaberta = (quem) => ({ status_antes: 'confirmada', status_depois: 'aberta', feito_por: ids[quem], pedido_id: null, motivo: null });
const mudarStatus = (id, qual) =>
  sql(
    `update notas set status = $2::status_nota, entregue_por = case when $2 = 'entregue' then $3::uuid end, entregue_em = case when $2 = 'entregue' then now() end where id = $1`,
    [id, qual, ids.admin]
  );
const agir = async (id, acao, dados = {}) => {
  const { marca } = (await pessoas.admin.chamar('get', `/notas/${id}`)).body.data.nota;
  return pessoas.admin.chamar('post', `/notas/${id}/${acao}`, { ...(acao !== 'reabrir' && { marca }), ...dados });
};
const cancelarNota = (id) => agir(id, 'cancelar', { motivo: 'Faltou mercadoria' });

async function esperarFila(quantos) {
  const limite = Date.now() + 5000;
  while (Date.now() < limite) {
    const presos = await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
    if (presos.length >= quantos) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantos} à fila.`);
}
// Faz `trava` em uma transação de fora, põe as ações na fila nesta ordem e solta.
async function emFila(trava, acoes) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query(trava);
    const res = [];
    for (const [i, acao] of acoes.entries()) {
      res.push(acao().then((r) => r));
      await esperarFila(i + 1);
    }
    await db.query('commit');
    return await Promise.all(res);
  } finally {
    db.release(true);
  }
}

describe('criar', () => {
  test.each(['admin', 'funcionario'])('%s pede para hoje depois do horário limite, com catálogo e escrito à mão, na nota do dia do cliente', async (quem) => {
    relogio.agora = NO_PRAZO;
    const doCliente = (await comoCliente()).body.data.pedido;
    relogio.agora = INICIO;
    const amanha = await criado({}, { quem });
    expect(amanha).toEqual({ pedidoId: expect.any(String), notaId: expect.any(String), notaNumero: doCliente.notaNumero, dataEntrega: AMANHA, reabriu: false, repetido: false });
    const hoje = await criado({ dataEntrega: HOJE, observacao: ' Cedo ', itensDigitados: [escrito()] }, { quem });
    expect(hoje.notaId).not.toBe(amanha.notaId);
    expect(await sql('select criado_por, observacao, status from pedidos where id = $1', [hoje.pedidoId])).toEqual([{ criado_por: ids[quem], observacao: 'Cedo', status: 'enviado' }]);
    expect(await sql('select nome, situacao, preco_unitario::text as preco from pedido_itens where pedido_id = $1 order by nome collate "C"', [hoje.pedidoId])).toEqual([
      { nome: 'Tomate', situacao: 'ok', preco: '75.00' }, { nome: 'gilo', situacao: 'aguardando', preco: null },
    ]);
    expect(await sql('select feito_por, automatico from nota_historico where nota_id = $1', [hoje.notaId])).toEqual([{ feito_por: ids[quem], automatico: false }]);
  });

  test('as opções: de hoje até 14 dias, só endereço ativo do cliente, e as duas pontas são aceitas', async () => {
    await sql("insert into enderecos (cliente_id, descricao, ativo) values ($1, 'Fechada', false)", [lojas.A]);
    const { datas, enderecos } = (await pessoas.funcionario.chamar('get', `/pedir-para/${lojas.A}/opcoes-de-entrega`)).body.data;
    expect([datas.length, datas[0], datas.at(-1)]).toEqual([15, { data: HOJE }, { data: '2027-01-10' }]);
    expect(enderecos).toEqual([{ id: ruas.A, descricao: 'Rua de A', referencia: null }]);
    await criado({ dataEntrega: '2027-01-10' });
    await sql("delete from enderecos where descricao = 'Fechada'");
  });

  test('vale a hora de chegada: pedido das 23:59 para hoje, gravado depois da meia-noite', async () => {
    relogio.agora = Date.parse('2026-12-28T02:59:59Z');
    const [res] = await emFila('select 1 from enderecos for update', [
      async () => {
        const indo = pedirPara({ dataEntrega: HOJE }).then((r) => r);
        await esperarFila(1);
        relogio.agora += 60_000;
        return indo;
      },
    ]);
    expect([res.status, res.body.data?.dataEntrega]).toEqual([201, HOJE]);
  });

  test('o catálogo e o que é gravado têm o preço do cliente escolhido, e nunca o de outro', async () => {
    await precificar('Tomate', '60.00', lojas.A);
    const precoDe = async (loja) => {
      const { cliente, produtos: lista } = (await pessoas.funcionario.chamar('get', `/pedir-para/${lojas[loja]}/catalogo`)).body.data;
      return [cliente, lista.find((p) => p.nome === 'Tomate').unidades[0].precoCentavos];
    };
    expect(await precoDe('A')).toEqual([{ id: lojas.A, nome: 'Loja de A' }, 6000]);
    expect(await precoDe('B')).toEqual([{ id: lojas.B, nome: 'Loja de B' }, 7500]);
    const { produtos: daEquipe } = (await pessoas.admin.chamar('get', `/pedir-para/${lojas.A}/catalogo`)).body.data;
    expect(daEquipe).toEqual((await pessoas.A.chamar('get', '/catalogo')).body.data.produtos);

    expect(erroDe(await pedirPara({ itens: [item('Tomate', 1, 6000)] }, { loja: 'B' }))).toEqual([409, 'PRECO_MUDOU', 'itens']);
    const { pedidoId } = await criado({ itens: [item('Tomate', 1, 6000)] });
    expect(await sql('select preco_unitario::text as preco from pedido_itens where pedido_id = $1', [pedidoId])).toEqual([{ preco: '60.00' }]);
  });

  test('a lista de clientes traz só id e nome dos ativos, em ordem', async () => {
    await sql("insert into clientes (nome, telefone, ativo) values ('Árvore', '1', true), ('Fechado', '2', false)");
    const res = await pessoas.funcionario.chamar('get', '/pedir-para');
    expect(res.body.data.clientes.map((c) => c.nome)).toEqual(['Árvore', 'Loja de A', 'Loja de B']);
    expect(Object.keys(res.body.data.clientes[0]).sort()).toEqual(['id', 'nome']);
    await sql("delete from clientes where nome in ('Árvore', 'Fechado')");
  });
});

describe('recusas: nada é gravado, e a nota confirmada continua confirmada', () => {
  let antes;
  let nota;
  beforeEach(async () => {
    nota = await criado();
    expect(codigo(await agir(nota.notaId, 'confirmar'))).toBe('ok');
    antes = await contar();
  });
  afterEach(async () => {
    expect(await contar()).toEqual(antes);
    expect(await status()).toEqual(['confirmada']);
    expect(await automaticas()).toEqual([]);
  });

  test('dados errados', async () => {
    await sql("update produtos set disponivel = false where nome = 'Couve'");
    const casos = [
      [{ dataEntrega: '2026-12-26' }, [400, 'DATA_INVALIDA', 'dataEntrega']], [{ dataEntrega: '2027-01-11' }, [400, 'DATA_INVALIDA', 'dataEntrega']],
      [{ enderecoId: ruas.B }, [404, 'ENDERECO_NAO_ENCONTRADO', 'enderecoId']], [{ itens: [item('Couve')] }, [409, 'PRODUTO_INDISPONIVEL', 'itens']],
      [{ itens: [item('Tomate', 2.5, 7500)] }, [400, 'QUANTIDADE_INTEIRA', 'itens']], [{ itens: [item('Tomate', 1, 7400)] }, [409, 'PRECO_MUDOU', 'itens']],
      [{ itens: [] }, [400, 'PEDIDO_VAZIO', 'itens']],
      ...['clienteId', 'criadoPor', 'usuarioId', 'status', 'daEquipe', 'notaId'].map((campo) => [{ [campo]: lojas.B }, [400, 'CAMPO_DESCONHECIDO', undefined]]),
    ];
    for (const [dados, esperado] of casos) expect([dados, ...erroDe(await pedirPara(dados))]).toEqual([dados, ...esperado]);
    expect((await pedirPara({ dataEntrega: '2026-12-26' })).body.error.message).toBe('Escolha uma data de 27/12 a 10/01.');
    await sql('update enderecos set ativo = false where id = $1', [ruas.A]);
    expect(erroDe(await pedirPara())).toEqual([409, 'ENDERECO_INATIVO', 'enderecoId']);
  });

  test('cliente que não existe ou está desativado, nas três rotas', async () => {
    const tentar = async (clienteId) => [
      erroDe(await pedirPara({}, { clienteId })), ...(await Promise.all(['catalogo', 'opcoes-de-entrega'].map((r) => pessoas.admin.chamar('get', `/pedir-para/${clienteId}/${r}`)))).map(erroDe),
    ];
    for (const id of [randomUUID(), 'abc']) expect(await tentar(id)).toEqual(Array(3).fill([404, 'CLIENTE_NAO_ENCONTRADO', undefined]));
    await sql('update clientes set ativo = false where id = $1', [lojas.A]);
    expect(await tentar(lojas.A)).toEqual(Array(3).fill([409, 'CLIENTE_INATIVO', undefined]));
    expect((await pedirPara()).body.error.message).toBe('Este cliente está desativado. Reative o cadastro para pedir.');
  });

  test('sem sessão, 401; cliente, 403; e sem Origin não grava', async () => {
    for (const [quem, esperado] of [['ninguem', [401, 'SEM_SESSAO', undefined]], ['A', [403, 'SEM_PERMISSAO', undefined]]]) {
      expect(erroDe(await pedirPara({}, { quem }))).toEqual(esperado);
      for (const rota of ['', `/${lojas.A}/catalogo`, `/${lojas.A}/opcoes-de-entrega`]) expect(erroDe(await pessoas[quem].chamar('get', `/pedir-para${rota}`))).toEqual(esperado);
    }
    expect(erroDe(await pedirPara({}, { headers: { Origin: '' } }))).toEqual([403, 'ORIGEM_RECUSADA', undefined]);
    relogio.agora = NO_PRAZO;
    expect(erroDe(await comoCliente({ clienteId: lojas.B }))).toEqual([400, 'CAMPO_DESCONHECIDO', undefined]);
  });
});

describe('RN05', () => {
  test('confirmada volta para aberta com o pedido, no nome de quem pediu, e os preços ficam', async () => {
    const um = await criado({}, { quem: 'admin' });
    await agir(um.notaId, 'confirmar');
    expect(await criado({ itens: [item('Couve')] })).toEqual({ ...um, pedidoId: expect.any(String), reabriu: true });
    expect(await automaticas()).toEqual([reaberta('funcionario')]);
    expect(await sql('select status, confirmada_por, confirmada_em from notas')).toEqual([{ status: 'aberta', confirmada_por: null, confirmada_em: null }]);
    expect(await sql('select preco_unitario::text as preco from pedido_itens where pedido_id = $1', [um.pedidoId])).toEqual([{ preco: '75.00' }]);
  });

  test.each(['em_rota', 'entregue', 'cancelada'])('%s fica como está, e nasce outra; o próximo entra na nova', async (qual) => {
    const um = await criado();
    if (qual === 'cancelada') await cancelarNota(um.notaId);
    else await mudarStatus(um.notaId, qual);
    const dois = await criado();
    expect([dois.notaId === um.notaId, dois.reabriu, await status()]).toEqual([false, false, [qual, 'aberta']]);
    expect((await criado()).notaId).toBe(dois.notaId);
    await agir(dois.notaId, 'confirmar');
    expect(await criado()).toMatchObject({ notaId: dois.notaId, reabriu: true });
    expect(await status()).toEqual([qual, 'aberta']);
  });
});

describe('envio repetido', () => {
  test('dez vezes ao mesmo tempo grava um; repetido depois de a nota sair devolve o gravado, sem reabrir', async () => {
    const id = randomUUID();
    const nota = await criado();
    await agir(nota.notaId, 'confirmar');
    const res = await Promise.all(Array.from({ length: 10 }, () => pedirPara({ id })));
    expect(res.map((r) => r.status).sort()).toEqual([...Array(9).fill(200), 201]);
    expect(res.filter((r) => r.body.data.reabriu)).toHaveLength(1);
    expect(await contar()).toMatchObject({ notas: 1, pedidos: 2 });
    await agir(nota.notaId, 'confirmar');
    const denovo = { pedidoId: id, notaId: nota.notaId, notaNumero: nota.notaNumero, dataEntrega: AMANHA, reabriu: false, repetido: true };
    expect((await pedirPara({ id })).body.data).toEqual(denovo);
    expect(await status()).toEqual(['confirmada']);
    await mudarStatus(nota.notaId, 'em_rota');
    expect((await pedirPara({ id: id.toUpperCase() }, { clienteId: lojas.A.toUpperCase() })).body.data).toEqual(denovo);
  });

  test('o mesmo id para outro cliente, de outra pessoa ou do próprio cliente: recusado sem mostrar nada', async () => {
    const { pedidoId: id } = await criado();
    relogio.agora = NO_PRAZO;
    for (const res of [await pedirPara({ id }, { loja: 'B' }), await pedirPara({ id }, { quem: 'admin' }), await comoCliente({ id }), await comoCliente({ id }, 'B')]) {
      expect([res.status, res.body]).toEqual([409, { success: false, error: { code: 'ID_JA_USADO', message: 'Não foi possível enviar. Tente de novo.' } }]);
    }
    // Ao mesmo tempo, para dois clientes: um só vale.
    const novo = randomUUID();
    const res = await Promise.all([pedirPara({ id: novo }), pedirPara({ id: novo }, { loja: 'B' })]);
    expect(res.map(codigo).sort()).toEqual(['ID_JA_USADO', 'ok']);
    expect((await contar()).pedidos).toBe(2);
  });
});

describe('o que o cliente vê (RN06)', () => {
  test('sabe que foi a equipe, sem nome; o do colega e o próprio não; e pode mudar e cancelar no prazo', async () => {
    relogio.agora = NO_PRAZO;
    const proprio = (await comoCliente()).body.data.pedido;
    const { pedidoId } = await criado({ itensDigitados: [escrito()] }, { quem: 'funcionario' });
    const { pedidoId: doAdmin } = await criado({}, { quem: 'admin' });
    const lista = await pessoas.A.chamar('get', '/pedidos');
    expect(Object.fromEntries(lista.body.data.pedidos.map((p) => [p.id, p.pelaEquipe]))).toEqual({ [proprio.id]: false, [pedidoId]: true, [doAdmin]: true });
    const visto = await pessoas.A.chamar('get', `/pedidos/${pedidoId}`);
    expect(visto.body.data.pedido).toMatchObject({ pelaEquipe: true, podeAlterar: true });
    for (const res of [lista, visto]) expect(res.text).not.toMatch(/Ana|Tio|criadoPor|10900000002/);
    expect((await pessoas.B.chamar('get', `/pedidos/${pedidoId}`)).status).toBe(404);

    const { versao, itens } = visto.body.data.pedido;
    const mudado = await pessoas.A.chamar('put', `/pedidos/${pedidoId}`, { versao, itens: itens.map((i) => ({ id: i.id, quantidade: 3 })) });
    expect(mudado.body.data.pedido).toMatchObject({ pelaEquipe: true, versao: 2 });
    expect(codigo(await pessoas.A.chamar('post', `/pedidos/${pedidoId}/cancelar`, {}))).toBe('ok');
    relogio.agora = INICIO;
    expect((await pessoas.A.chamar('get', `/pedidos/${doAdmin}`)).body.data.pedido.podeAlterar).toBe(false);
  });
});

describe('ao mesmo tempo, nas duas ordens', () => {
  const NOTA = 'select 1 from notas for update';
  const pedido = () => pedirPara({}, { quem: 'admin' });
  // O caso, começando por uma nota com um pedido do cliente. `antes` é o status dela.
  async function preparar(antes) {
    relogio.agora = NO_PRAZO;
    await sql('truncate notas cascade');
    const { id } = (await comoCliente()).body.data.pedido;
    const notaId = (await sql('select id from notas'))[0].id;
    if (antes === 'confirmada') expect(codigo(await agir(notaId, 'confirmar'))).toBe('ok');
    return { id, notaId };
  }
  // O que o outro e o pedido da equipe respondem, os status das notas e quantas linhas automáticas ficam.
  async function rodar(antes, outro, ordem, trava = NOTA) {
    const caso = await preparar(antes);
    const acoes = ordem === 'outro' ? [() => outro(caso), pedido] : [pedido, () => outro(caso)];
    const res = await emFila(trava, acoes);
    const [doOutro, doPedido] = ordem === 'outro' ? res : res.reverse();
    return { outro: codigo(doOutro), pedido: codigo(doPedido), reabriu: doPedido.body.data?.reabriu, notas: await status(), automaticas: (await automaticas()).length };
  }
  const sairParaRota = ({ notaId }) => sql("update notas set status = 'em_rota' where id = $1 and status = 'confirmada'", [notaId]).then(() => ({ body: {} }));

  test.each([
    ['admin confirma', 'aberta', ({ notaId }) => agir(notaId, 'confirmar'),
      { outro: 'ok', pedido: 'ok', reabriu: true, notas: ['aberta'], automaticas: 1 }, { outro: 'NOTA_MUDOU', pedido: 'ok', reabriu: false, notas: ['aberta'], automaticas: 0 }],
    ['admin reabre', 'confirmada', ({ notaId }) => agir(notaId, 'reabrir'),
      { outro: 'ok', pedido: 'ok', reabriu: false, notas: ['aberta'], automaticas: 0 }, { outro: 'ok', pedido: 'ok', reabriu: true, notas: ['aberta'], automaticas: 1 }],
    ['admin cancela a nota', 'confirmada', ({ notaId }) => cancelarNota(notaId),
      { outro: 'ok', pedido: 'ok', reabriu: false, notas: ['cancelada', 'aberta'], automaticas: 0 }, { outro: 'NOTA_MUDOU', pedido: 'ok', reabriu: true, notas: ['aberta'], automaticas: 1 }],
    ['a nota sai para a rota', 'confirmada', sairParaRota,
      { outro: 'ok', pedido: 'ok', reabriu: false, notas: ['em_rota', 'aberta'], automaticas: 0 }, { outro: 'ok', pedido: 'ok', reabriu: true, notas: ['aberta'], automaticas: 1 }],
    ['o cliente pede', 'confirmada', () => comoCliente(),
      { outro: 'NOTA_FECHADA', pedido: 'ok', reabriu: true, notas: ['aberta'], automaticas: 1 }, { outro: 'ok', pedido: 'ok', reabriu: true, notas: ['aberta'], automaticas: 1 }],
    // O cancelamento do último também cancela a nota, com a linha automática dele.
    ['o cliente cancela o último pedido', 'aberta', ({ id }) => pessoas.A.chamar('post', `/pedidos/${id}/cancelar`, {}),
      { outro: 'ok', pedido: 'ok', reabriu: false, notas: ['cancelada', 'aberta'], automaticas: 1 }, { outro: 'ok', pedido: 'ok', reabriu: false, notas: ['aberta'], automaticas: 0 }],
    ['o admin cancela o último pedido', 'aberta', ({ id }) => pessoas.admin.chamar('post', `/notas/pedidos/${id}/cancelar`, { versao: 1, motivo: 'x' }),
      { outro: 'ok', pedido: 'ok', reabriu: false, notas: ['cancelada', 'aberta'], automaticas: 1 }, { outro: 'ok', pedido: 'ok', reabriu: false, notas: ['aberta'], automaticas: 0 }],
    ['outra pessoa da equipe pede', 'confirmada', () => pedirPara({}, { quem: 'funcionario' }),
      { outro: 'ok', pedido: 'ok', reabriu: false, notas: ['aberta'], automaticas: 1 }, { outro: 'ok', pedido: 'ok', reabriu: true, notas: ['aberta'], automaticas: 1 }],
  ])('%s', async (_nome, antes, outro, outroPrimeiro, pedidoPrimeiro) => {
    expect(await rodar(antes, outro, 'outro')).toEqual(outroPrimeiro);
    expect(await rodar(antes, outro, 'pedido')).toEqual(pedidoPrimeiro);
  });

  test('lançamento de preços: quem não viu o preço é avisado, e o que já entrou é preenchido', async () => {
    const TRAVA = `select pg_advisory_xact_lock(${TRAVA_DOS_PRECOS})`;
    const lancar = () => pessoas.admin.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos.Couve, valorCentavos: 300 }] });
    const semPreco = () => pedirPara({ itens: [item('Couve')] });
    const primeiro = await emFila(TRAVA, [semPreco, lancar]);
    expect([codigo(primeiro[0]), primeiro[1].body.data]).toEqual(['ok', { precosSalvos: 1, itensPreenchidos: 1 }]);
    await sql('truncate notas cascade; delete from precos where valor = 3');
    expect((await emFila(TRAVA, [lancar, semPreco])).map(codigo)).toEqual(['ok', 'PRECO_MUDOU']);
    expect((await contar()).notas).toBe(0);
  });

  test('admin desativa o cliente: o pedido depois é recusado, e o de antes fica', async () => {
    const desativar = () => pessoas.admin.chamar('patch', `/clientes/${lojas.B}`, { ativo: false });
    const paraB = () => pedirPara({}, { loja: 'B' });
    const CLIENTE = 'select 1 from clientes for update';
    expect((await emFila(CLIENTE, [desativar, paraB])).map(codigo)).toEqual(['ok', 'CLIENTE_INATIVO']);
    expect((await contar()).notas).toBe(0);
    await sql('update clientes set ativo = true');
    expect((await emFila(CLIENTE, [paraB, desativar])).map(codigo)).toEqual(['ok', 'ok']);
    expect([await status(), await sql('select ativo from clientes where id = $1', [lojas.B])]).toEqual([['aberta'], [{ ativo: false }]]);
  });

  test('vinte pedidos do cliente e da equipe juntos: uma nota só', async () => {
    relogio.agora = NO_PRAZO;
    const res = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? comoCliente() : pedirPara({}, { quem: i % 4 ? 'admin' : 'funcionario' }))));
    expect(res.map((r) => r.status)).toEqual(Array(20).fill(201));
    expect(await contar()).toMatchObject({ notas: 1, pedidos: 20 });
  });

  test('90 ações misturadas: sem travamento, e nenhum pedido aceito some', async () => {
    await preparar('aberta');
    const ultima = async () => (await sql('select id from notas order by numero desc limit 1'))[0].id;
    const acoes = [
      () => pedirPara({}, { quem: 'admin' }), () => comoCliente(), () => pedirPara(), async () => agir(await ultima(), 'confirmar'), async () => agir(await ultima(), 'reabrir'),
      () => pedirPara({ itens: [item('Couve')] }), async () => agir(await ultima(), 'confirmar'), async (i) => (i % 5 === 0 ? cancelarNota(await ultima()) : pedirPara()),
      async () => sairParaRota({ notaId: await ultima() }),
    ];
    const res = await Promise.all(Array.from({ length: 90 }, (_, i) => acoes[i % acoes.length](i)));
    const previstos = ['ok', 'NOTA_FECHADA', 'NOTA_MUDOU', 'NOTA_COM_PENDENCIA'];
    expect([...new Set(res.map(codigo))].filter((c) => !previstos.includes(c))).toEqual([]);
    const daEquipe = res.map((r) => r.body.data?.pedidoId).filter(Boolean);
    // Os 20 das duas primeiras formas da equipe, os 10 com Couve e os 8 no lugar do cancelamento.
    expect(daEquipe).toHaveLength(38);
    expect(await sql('select 1 from pedidos where id = any($1::uuid[])', [daEquipe])).toHaveLength(38);
  });
});
