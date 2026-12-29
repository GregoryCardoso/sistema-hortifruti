// Preços do dia (RN11 a RN15) pela API, com banco de verdade: o que é preenchido, o que não muda e as corridas com pedido e resolução.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const itemDigitadoService = require('./itemDigitadoService');
const pedidoService = require('./pedidoService');
const precoService = require('./precoService');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const AMANHA = '2026-12-28';
const TRAVA = 20261230;
const relogio = { agora: INICIO };
let banco;
let sistema;
let adminId;
const pessoas = {};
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
  adminId = (await sql('select id from perfis'))[0].id;
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  for (const [quem, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
    const dados = await sistema.comoCliente(quem, telefone);
    lojas[quem] = dados.clienteId;
    pessoas[quem] = await sistema.dentro(dados);
    ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `Rua de ${quem}`]))[0].id;
  }
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql('truncate produtos, notas cascade; update unidades set ativo = true; update clientes set ativo = true; update enderecos set ativo = true');
  await criarProduto('Tomate', { Caixa: '20 kg', Kg: null });
  await criarProduto('Couve', { Molho: null });
  await precificar('Tomate Caixa', '75.00');
});

async function criarProduto(nome, quais) {
  const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
  produtos[nome] = id;
  for (const [i, [unidade, conteudo]] of Object.entries(quais).entries()) {
    vinculos[`${nome} ${unidade}`] = (
      await sql('insert into produto_unidades (produto_id, unidade_id, conteudo, principal) values ($1, $2, $3, $4) returning id', [id, unidades[unidade], conteudo, i === 0])
    )[0].id;
  }
}
const precificar = (qual, valor, { loja = null, em = INICIO - 1000 } = {}) =>
  sql('insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por) values ($1, $2, $3, $4, $5)', [vinculos[qual], loja, valor, new Date(em), adminId]);
const item = (qual, quantidade = 1, precoCentavos) => ({ produtoUnidadeId: vinculos[qual], quantidade, ...(precoCentavos !== undefined && { precoCentavos }) });
const escrito = (dados) => ({ nome: 'gilo', unidadeId: unidades.Caixa, quantidade: 2, ...dados });
const corpo = (dados, quem = 'A') => ({ id: randomUUID(), dataEntrega: AMANHA, enderecoId: ruas[quem], itens: [], itensDigitados: [], ...dados });
const enviar = (dados, quem = 'A') => pessoas[quem].chamar('post', '/pedidos', dados);
async function pedir(dados, quem) {
  const res = await enviar(corpo(dados, quem), quem);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data.pedido;
}
const ver = async ({ id }, quem = 'A') => (await pessoas[quem].chamar('get', `/pedidos/${id}`)).body.data.pedido;
const preco = (qual, valorCentavos, vistoCentavos) => ({ produtoUnidadeId: vinculos[qual], valorCentavos, ...(vistoCentavos !== undefined && { vistoCentavos }) });
// O relógio parado faria dois preços empatarem: cada lançamento é um segundo depois do anterior.
function lancar(precos, quem = 'admin') {
  relogio.agora += 1000;
  return pessoas[quem].chamar('post', '/precos', { precos });
}
const listar = async (quem = 'admin') => (await pessoas[quem].chamar('get', '/precos')).body.data;
const definir = (id, valorCentavos, quem = 'admin') => pessoas[quem].chamar('post', `/precos/itens/${id}`, { valorCentavos });
const resolver = (id, forma, dados) => pessoas.admin.chamar('post', `/itens-aguardando/${id}/${forma}`, dados);
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const codigo = ({ body }) => body.error?.code ?? 'ok';
const tabela = () => sql('select produto_unidade_id, cliente_id, valor, valido_desde, definido_por from precos order by valido_desde, valor');
const precosDosItens = async (condicao = 'true') => (await sql(`select preco_unitario from pedido_itens where ${condicao} order by preco_unitario`)).map((i) => i.preco_unitario);

async function esperarFila(quantos) {
  const limite = Date.now() + 5000;
  while (Date.now() < limite) {
    const presos = await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
    if (presos.length >= quantos) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantos} à fila.`);
}
// Faz `trava` em uma transação de fora, põe as ações na fila nesta ordem, faz `durante` e solta.
async function emFila(trava, acoes, durante) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query(trava);
    const res = [];
    for (const [i, acao] of acoes.entries()) {
      res.push(acao().then((r) => r));
      await esperarFila(i + 1);
    }
    await durante?.(db);
    await db.query('commit');
    return await Promise.all(res);
  } finally {
    db.release(true);
  }
}

describe('GET /precos', () => {
  test('uma linha por produto e unidade, com o preço geral e o que falta preencher, e os avulsos', async () => {
    await precificar('Tomate Caixa', '60.00', { em: INICIO - 9e6 });
    await precificar('Tomate Caixa', '99.00', { em: INICIO + 9e6 });
    await precificar('Tomate Caixa', '1.00', { loja: lojas.A });
    await sql("update produtos set disponivel = false, categoria = 'Folhas' where nome = 'Couve'");
    const pedido = await pedir({ itens: [item('Tomate Kg', 2.5)], itensDigitados: [escrito({ observacao: 'verde' }), escrito({ nome: 'caqui' })] });
    const gilo = pedido.itens.find((i) => i.nome === 'gilo');
    await resolver(gilo.id, 'aceitar', { versao: 1 });
    const res = await pessoas.admin.chamar('get', '/precos');
    expect(res.body.data).toEqual({
      precos: [
        { produtoUnidadeId: vinculos['Couve Molho'], nome: 'Couve', categoria: 'Folhas', unidade: 'Molho', conteudo: null, disponivel: false, ativo: true, precoCentavos: null, desde: null, itensSemPreco: 0 },
        { produtoUnidadeId: vinculos['Tomate Caixa'], nome: 'Tomate', categoria: null, unidade: 'Caixa', conteudo: '20 kg', disponivel: true, ativo: true, precoCentavos: 7500, desde: new Date(INICIO - 1000).toISOString(), itensSemPreco: 0 },
        { produtoUnidadeId: vinculos['Tomate Kg'], nome: 'Tomate', categoria: null, unidade: 'Kg', conteudo: null, disponivel: true, ativo: true, precoCentavos: null, desde: null, itensSemPreco: 1 },
      ],
      avulsos: [{ id: gilo.id, nome: 'gilo', unidade: 'Caixa', quantidade: 2, observacao: 'verde', cliente: 'Loja de A', dataEntrega: AMANHA, notaNumero: pedido.notaNumero }],
    });
    expect(JSON.stringify(res.body)).not.toMatch(/telefone|documento|10900000011/);
  });

  test('produto desativado, vínculo retirado e unidade desativada só aparecem com item sem preço, e são preenchidos', async () => {
    const mudancas = [["update produtos set ativo = false where nome = 'Couve'"], ['update produto_unidades set ativo = false where id = $1', [vinculos['Couve Molho']]], ["update unidades set ativo = false where nome = 'Molho'"]];
    for (const [texto, valores] of mudancas) {
      await sql("truncate notas cascade; delete from precos where valor = 3; update produtos set ativo = true; update produto_unidades set ativo = true; update unidades set ativo = true");
      await pedir({ itens: [item('Couve Molho')] });
      await sql(texto, valores);
      expect((await listar()).precos.find((p) => p.nome === 'Couve')).toMatchObject({ ativo: false, itensSemPreco: 1 });
      expect((await lancar([preco('Couve Molho', 300)])).body.data).toEqual({ precosSalvos: 1, itensPreenchidos: 1 });
      expect((await listar()).precos.map((p) => p.nome)).toEqual(['Tomate', 'Tomate']);
    }
  });
});

describe('POST /precos', () => {
  test('grava linha nova com autor e hora, sem cliente, guarda a anterior, e o catálogo mostra o novo', async () => {
    const res = await lancar([preco('Tomate Caixa', 8000, 7500), { ...preco('Couve Molho', 250), produtoUnidadeId: vinculos['Couve Molho'].toUpperCase() }]);
    expect([res.status, res.body.data]).toEqual([200, { precosSalvos: 2, itensPreenchidos: 0 }]);
    const novo = { cliente_id: null, valido_desde: new Date(relogio.agora), definido_por: adminId };
    expect(await tabela()).toEqual([
      { ...novo, produto_unidade_id: vinculos['Tomate Caixa'], valor: '75.00', valido_desde: new Date(INICIO - 1000) },
      { ...novo, produto_unidade_id: vinculos['Couve Molho'], valor: '2.50' },
      { ...novo, produto_unidade_id: vinculos['Tomate Caixa'], valor: '80.00' },
    ]);
    const { produtos: catalogo } = (await pessoas.A.chamar('get', '/catalogo')).body.data;
    expect(catalogo.map((p) => [p.nome, p.unidades.map((u) => u.precoCentavos)])).toEqual([['Couve', [250]], ['Tomate', [8000, null]]]);
  });

  test('preenche de uma vez as notas abertas de clientes e datas diferentes, com o preço de cada cliente e o total certo', async () => {
    await precificar('Tomate Kg', '9.00', { loja: lojas.B });
    // O preço próprio passou a existir depois do pedido.
    await sql('update precos set valido_desde = $1 where cliente_id is not null', [new Date(INICIO + 500)]);
    const deA = [];
    for (const [dia, quantidade] of [[28, 0.125], [29, 1.005], [30, 2], [31, 3]]) deA.push(await pedir({ dataEntrega: `2026-12-${dia}`, itens: [item('Tomate Kg', quantidade), item('Couve Molho')] }));
    const deB = await pedir({ itens: [item('Tomate Kg', 1.005)] }, 'B');
    await sql("update notas set data_entrega = '2026-12-20' where numero = $1", [deA[3].notaNumero]);
    expect((await lancar([preco('Tomate Kg', 100)])).body.data).toEqual({ precosSalvos: 1, itensPreenchidos: 5 });
    const [pedidoB, ...pedidosA] = [await ver(deB, 'B'), ...(await Promise.all(deA.map((p) => ver(p))))];
    expect(pedidoB).toMatchObject({ totalCentavos: 905, itensSemPreco: 0, versao: 1 });
    // Só parte de cada nota: a couve continua a confirmar. O pedido não ganha versão.
    expect(pedidosA.map((p) => [p.totalCentavos, p.itensSemPreco, p.versao])).toEqual([[13, 1, 1], [101, 1, 1], [200, 1, 1], [300, 1, 1]]);
    expect(await sql('select total, pendencias::int from notas_resumo order by numero')).toEqual([['0.13', 1], ['1.01', 1], ['2.00', 1], ['3.00', 1], ['9.05', 0]].map(([total, pendencias]) => ({ total, pendencias })));
    expect(await sql('select 1 from pedido_versoes')).toEqual([]);
  });

  test('não muda item com preço, zero, cancelado, aguardando, recusado, removido, de nota fechada nem de outra unidade', async () => {
    const casos = {
      'com preço': 'preco_unitario = 5', zero: 'preco_unitario = 0', aguardando: "situacao = 'aguardando'", recusado: "situacao = 'recusado', qtd_entregue = 0", removido: 'qtd_entregue = 0',
    };
    const antes = {};
    for (const [nome, mudanca] of Object.entries(casos)) {
      const { itens } = await pedir({ itens: [item('Couve Molho')] });
      await sql(`update pedido_itens set ${mudanca} where id = $1`, [itens[0].id]);
      antes[nome] = itens[0].id;
    }
    const { id } = await pedir({ itens: [item('Couve Molho')] });
    await sql("update pedidos set status = 'cancelado' where id = $1", [id]);
    await pedir({ itens: [item('Tomate Kg')] });
    for (const [dia, mudanca] of [[29, "status = 'confirmada'"], [30, "status = 'em_rota'"], [31, `status = 'entregue', entregue_por = '${adminId}', entregue_em = now()`], [29, "status = 'cancelada', motivo_cancelamento = 'x'"]]) {
      const { notaNumero } = await pedir({ dataEntrega: `2026-12-${dia}`, itens: [item('Couve Molho')] }, dia === 29 && mudanca.includes('cancelada') ? 'B' : 'A');
      await sql(`update notas set ${mudanca} where numero = $1`, [notaNumero]);
    }
    const retrato = () => sql('select id, situacao, qtd_entregue, preco_unitario from pedido_itens order by id');
    const estava = await retrato();
    expect((await listar()).precos.find((p) => p.nome === 'Couve').itensSemPreco).toBe(0);
    expect((await lancar([preco('Couve Molho', 300)])).body.data).toEqual({ precosSalvos: 1, itensPreenchidos: 0 });
    expect(await retrato()).toEqual(estava);
  });

  test('preço igual não cria linha e ainda preenche; dez iguais ao mesmo tempo dão uma linha só; zero é preço', async () => {
    const { itens } = await pedir({ itens: [item('Tomate Caixa', 1, 7500)] });
    await sql('update pedido_itens set preco_unitario = null where id = $1', [itens[0].id]);
    // Sem o visto: o valor é o que já vale, e não há o que conferir.
    expect((await lancar([preco('Tomate Caixa', 7500)])).body.data).toEqual({ precosSalvos: 0, itensPreenchidos: 1 });
    expect(await tabela()).toHaveLength(1);
    await pedir({ itens: [item('Couve Molho')] });
    const res = await Promise.all(Array.from({ length: 10 }, () => pessoas.admin.chamar('post', '/precos', { precos: [preco('Couve Molho', 0)] })));
    expect(res.map(codigo)).toEqual(Array(10).fill('ok'));
    expect(res.map((r) => r.body.data.precosSalvos).sort()).toEqual([...Array(9).fill(0), 1]);
    expect(await tabela()).toHaveLength(2);
    expect(await sql('select pendencias::int from notas_resumo')).toEqual([{ pendencias: 0 }]);
  });

  test('relógio do servidor que voltou: o preço lançado por último vale na hora e continua valendo; o do cliente não conta', async () => {
    const vigente = async () => (await listar()).precos.find((p) => p.produtoUnidadeId === vinculos['Tomate Caixa']).precoCentavos;
    await precificar('Tomate Caixa', '1.00', { loja: lojas.B, em: INICIO + 9e6 });
    expect((await lancar([preco('Tomate Caixa', 9000, 7500)])).status).toBe(200);
    relogio.agora = INICIO - 1000 + 1;
    const visto = await vigente();
    expect(visto).toBe(7500);
    expect((await lancar([preco('Tomate Caixa', 5000, visto)])).status).toBe(200);
    expect(await vigente()).toBe(5000);
    const antes = await tabela();
    // Repetir não cria linha.
    relogio.agora = INICIO - 500;
    expect((await lancar([preco('Tomate Caixa', 5000, 5000)])).body.data.precosSalvos).toBe(0);
    expect(await tabela()).toEqual(antes);
    for (const depois of [2000, 60_000, 36e5]) {
      relogio.agora = INICIO + depois;
      expect(await vigente()).toBe(5000);
    }
    // Igual ao vigente, mas diferente do que está à frente: também fica.
    await precificar('Tomate Caixa', '80.00', { em: INICIO + 72e5 });
    expect((await lancar([preco('Tomate Caixa', 5000, 5000)])).status).toBe(200);
    relogio.agora = INICIO + 73e5;
    expect(await vigente()).toBe(5000);
  });

  test('visto antigo: PRECO_JA_MUDOU com o nome, e nada é gravado, nem o resto do envio', async () => {
    await pedir({ itens: [item('Couve Molho')] });
    const antes = await tabela();
    for (const visto of [undefined, 7000, 0, -1]) {
      const res = await lancar([preco('Couve Molho', 300), preco('Tomate Caixa', 8000, visto)]);
      expect([...erroDe(res), res.body.error.message]).toEqual([409, 'PRECO_JA_MUDOU', 'precos', 'Outra pessoa mudou o preço: Tomate. Confira e salve de novo.']);
    }
    // Havia preço na tela, e no banco não há.
    expect(codigo(await lancar([preco('Couve Molho', 300, 200)]))).toBe('PRECO_JA_MUDOU');
    expect(await tabela()).toEqual(antes);
    expect(await precosDosItens()).toEqual([null]);
  });

  test('corpo errado é recusado sem gravar nada', async () => {
    const certo = preco('Couve Molho', 300);
    const muitos = Array.from({ length: 501 }, () => ({ produtoUnidadeId: randomUUID(), valorCentavos: 1 }));
    const casos = [
      [{ precos: [] }, 'SEM_PRECO_NOVO', 'precos'], [{}, 'CAMPO_OBRIGATORIO', 'precos'], [{ precos: 'x' }, 'CAMPO_INVALIDO', 'precos'], [{ precos: muitos }, 'CAMPO_INVALIDO', 'precos'],
      [{ precos: [certo, { ...certo, produtoUnidadeId: certo.produtoUnidadeId.toUpperCase() }] }, 'CAMPO_INVALIDO', 'precos'],
      ...['x', randomUUID()].map((produtoUnidadeId) => [{ precos: [preco('Tomate Caixa', 1, 7500), { ...certo, produtoUnidadeId }] }, 'CAMPO_INVALIDO', 'precos']),
      ...[-1, 10_000_000].map((valorCentavos) => [{ precos: [{ ...certo, valorCentavos }] }, 'PRECO_INVALIDO', 'precos']),
      ...[1.5, '300', null].map((valorCentavos) => [{ precos: [{ ...certo, valorCentavos }] }, 'CAMPO_INVALIDO', 'precos']),
      ...['7500', null, 1.5].map((vistoCentavos) => [{ precos: [{ ...certo, vistoCentavos }] }, 'CAMPO_INVALIDO', 'precos']),
      ...['clienteId', 'definidoPor', 'validoDesde'].map((campo) => [{ precos: [{ ...certo, [campo]: adminId }] }, 'CAMPO_DESCONHECIDO', 'precos']),
      [{ precos: [certo], clienteId: lojas.A }, 'CAMPO_DESCONHECIDO', undefined],
    ];
    for (const [dados, ...esperado] of casos) expect([esperado, ...erroDe(await pessoas.admin.chamar('post', '/precos', dados))]).toEqual([esperado, 400, ...esperado]);
    expect(await tabela()).toHaveLength(1);
    expect((await lancar([preco('Couve Molho', 9_999_999)])).body.data.precosSalvos).toBe(1);
  });
});

describe('POST /precos/itens/:id', () => {
  const aceito = async (quem = 'A') => {
    const pedido = await pedir({ itensDigitados: [escrito()], observacao: 'cedo' }, quem);
    await resolver(pedido.itens[0].id, 'aceitar', { versao: 1 });
    return { pedido, id: pedido.itens[0].id };
  };

  test('grava o preço, guarda a versão com autor e hora, e a pendência cai', async () => {
    const { pedido, id } = await aceito();
    relogio.agora += 60_000;
    const res = await definir(id.toUpperCase(), 7550);
    expect([res.status, res.body.data]).toEqual([200, { item: { id, nome: 'gilo', precoCentavos: 7550 } }]);
    expect(await ver(pedido)).toMatchObject({ versao: 3, observacao: 'cedo', totalCentavos: 15100, itensSemPreco: 0 });
    expect(await sql('select total, pendencias::int from notas_resumo')).toEqual([{ total: '151.00', pendencias: 0 }]);
    const versao = (await sql('select conteudo, alterado_por, alterado_em from pedido_versoes order by alterado_em')).at(-1);
    expect(versao).toMatchObject({ alterado_por: adminId, alterado_em: new Date(relogio.agora), conteudo: { itens: [{ id, situacao: 'ok', precoCentavos: null }] } });
    expect((await listar()).avulsos).toEqual([]);
    expect(await tabela()).toHaveLength(1);
  });

  test('cada situação que não serve tem o seu erro, e nada muda', async () => {
    const { itens } = await pedir({ itens: [item('Couve Molho'), item('Tomate Caixa', 1, 7500)], itensDigitados: [escrito()] });
    const de = (nome) => itens.find((i) => i.nome === nome).id;
    const { id, pedido } = await aceito('B');
    const tentar = async (qual, valor = 100) => erroDe(await definir(qual, valor)).slice(0, 2);
    expect(await tentar(de('Couve'))).toEqual([409, 'ITEM_DO_CATALOGO']);
    expect(await tentar(de('Tomate'))).toEqual([409, 'ITEM_COM_PRECO']);
    expect(await tentar(de('gilo'))).toEqual([409, 'ITEM_AGUARDANDO']);
    for (const nenhum of ['x', randomUUID()]) expect(await tentar(nenhum)).toEqual([404, 'ITEM_NAO_ENCONTRADO']);
    for (const [valor, code] of [[-1, 'PRECO_INVALIDO'], [10_000_000, 'PRECO_INVALIDO'], [1.5, 'CAMPO_INVALIDO'], ['1', 'CAMPO_INVALIDO'], [null, 'CAMPO_INVALIDO'], [undefined, 'CAMPO_OBRIGATORIO']]) {
      expect(erroDe(await definir(id, valor))).toEqual([400, code, 'valorCentavos']);
    }
    expect(erroDe(await pessoas.admin.chamar('post', `/precos/itens/${id}`, { valorCentavos: 1, clienteId: lojas.B }))).toEqual([400, 'CAMPO_DESCONHECIDO', undefined]);
    await sql('update pedido_itens set qtd_entregue = 0 where id = $1', [id]);
    expect(await tentar(id)).toEqual([404, 'ITEM_NAO_ENCONTRADO']);
    await sql("update pedido_itens set situacao = 'recusado' where id = $1", [id]);
    expect(await tentar(id)).toEqual([409, 'ITEM_RESOLVIDO']);
    await sql("update pedido_itens set situacao = 'ok', qtd_entregue = 2 where id = $1", [id]);
    for (const mudanca of ["status = 'confirmada'", "status = 'em_rota'", "status = 'cancelada', motivo_cancelamento = 'x'"]) {
      await sql(`update notas set ${mudanca}`);
      expect(await tentar(id)).toEqual([409, 'ITEM_FECHADO']);
    }
    await sql("update notas set status = 'aberta'; update pedidos set status = 'cancelado'");
    expect(await tentar(id)).toEqual([409, 'ITEM_FECHADO']);
    expect(await precosDosItens()).toEqual(['75.00', null, null, null]);
    expect((await ver(pedido, 'B')).versao).toBe(2);
  });

  test('dois admins ao mesmo tempo: um salva, o outro recebe ITEM_COM_PRECO', async () => {
    const { id } = await aceito();
    const res = await emFila('select 1 from notas for update', [() => definir(id, 100), () => definir(id, 200)]);
    expect(res.map(codigo)).toEqual(['ok', 'ITEM_COM_PRECO']);
    expect(await precosDosItens()).toEqual(['1.00']);
    expect(await sql('select 1 from pedido_versoes')).toHaveLength(2);
  });
});

describe('ao mesmo tempo', () => {
  test('envio primeiro: o lançamento o espera e preenche, também na nota que ainda não existia', async () => {
    const [envio, lancado] = await emFila('select 1 from enderecos for update', [() => enviar(corpo({ itens: [item('Couve Molho', 2)] })), () => lancar([preco('Couve Molho', 300)])]);
    expect([codigo(envio), envio.body.data.pedido.itensSemPreco, lancado.body.data]).toEqual(['ok', 1, { precosSalvos: 1, itensPreenchidos: 1 }]);
    expect(await precosDosItens()).toEqual(['3.00']);
  });

  test('lançamento primeiro: o envio que esperou recebe PRECO_MUDOU, sem item vazio, e reenviado grava o preço do seu cliente', async () => {
    await pedir({ itens: [item('Couve Molho')] });
    await precificar('Couve Molho', '1.00', { loja: lojas.B, em: INICIO + 500 });
    const dados = corpo({ itens: [item('Couve Molho')] }, 'B');
    const [lancado, envio] = await emFila('select 1 from notas for update', [() => lancar([preco('Couve Molho', 300)]), () => enviar(dados, 'B')]);
    expect([lancado.body.data.itensPreenchidos, codigo(envio)]).toEqual([1, 'PRECO_MUDOU']);
    expect(await precosDosItens()).toEqual(['3.00']);
    expect(codigo(await enviar({ ...dados, itens: [item('Couve Molho', 1, 100)] }, 'B'))).toBe('ok');
    expect(await precosDosItens()).toEqual(['1.00', '3.00']);
  });

  // O preço entra com hora depois da chegada de quem espera: com a hora de chegada, ele não seria visto.
  const lancarDeFora = async (db) => {
    relogio.agora += 60_000;
    await db.query('insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, 3, $2, $3)', [vinculos['Couve Molho'], new Date(relogio.agora), adminId]);
  };

  test('a hora do preço é a de depois da espera, e a do horário limite continua a de chegada', async () => {
    relogio.agora = Date.parse('2026-12-27T17:59:30-03:00');
    const chegada = new Date(relogio.agora);
    const envios = [() => enviar(corpo({ itens: [item('Couve Molho')] })), () => enviar(corpo({ itens: [item('Couve Molho', 1, 300)] }))];
    const res = await emFila(`select pg_advisory_xact_lock(${TRAVA})`, envios, lancarDeFora);
    expect(res.map(codigo)).toEqual(['PRECO_MUDOU', 'ok']);
    expect(await sql('select criado_em from pedidos')).toEqual([{ criado_em: chegada }]);
    expect(await precosDosItens()).toEqual(['3.00']);
    expect(codigo(await enviar(corpo({ itens: [item('Couve Molho', 1, 300)] })))).not.toBe('ok');
  });

  test('ligar durante um lançamento, nas duas ordens: o item nunca fica vazio', async () => {
    await criarProduto('Jiló', { Caixa: null });
    const novo = async () => (await pedir({ itensDigitados: [escrito()] })).itens[0].id;
    const ligarItem = (id) => () => resolver(id, 'ligar', { versao: 1, produtoId: produtos['Jiló'] });
    const depois = await novo();
    const lancarJilo = async (db) => {
      relogio.agora += 60_000;
      await db.query('insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, 40, $2, $3)', [vinculos['Jiló Caixa'], new Date(relogio.agora), adminId]);
    };
    expect((await emFila(`select pg_advisory_xact_lock(${TRAVA})`, [ligarItem(depois)], lancarJilo)).map(codigo)).toEqual(['ok']);
    expect(await precosDosItens()).toEqual(['40.00']);

    await sql('truncate notas, precos cascade');
    const antes = await novo();
    const [ligado, lancado] = await emFila('select 1 from notas for update', [ligarItem(antes), () => lancar([preco('Jiló Caixa', 5000)])]);
    expect([codigo(ligado), lancado.body.data]).toEqual(['ok', { precosSalvos: 1, itensPreenchidos: 1 }]);
    expect(await precosDosItens()).toEqual(['50.00']);

    await sql('truncate notas, precos cascade');
    await pedir({ itens: [item('Jiló Caixa')] }, 'B');
    const outro = await novo();
    const [primeiro, segundo] = await emFila('select 1 from notas for update', [() => lancar([preco('Jiló Caixa', 6000)]), ligarItem(outro)]);
    expect([primeiro.body.data.itensPreenchidos, codigo(segundo)]).toEqual([1, 'ok']);
    expect(await precosDosItens()).toEqual(['60.00', '60.00']);
  });

  test('a trava dos preços é o primeiro comando de quem envia, resolve e lança', async () => {
    const primeiros = [];
    const pool = {
      connect: async () => {
        const db = await banco.pool.connect();
        const comandos = [];
        primeiros.push(comandos);
        return { query: (...args) => (comandos.push(args[0]), db.query(...args)), on: (...a) => db.on(...a), off: (...a) => db.off(...a), release: (e) => db.release(e) };
      },
    };
    const contexto = { pool, now: () => new Date(relogio.agora) };
    const { id } = (await pedir({ itensDigitados: [escrito()] })).itens[0];
    const forma = (qual, dados) => itemDigitadoService[qual](contexto, adminId, id, { versao: 99, ...dados }).catch((err) => err.code);
    const mudou = [await forma('ligar', { produtoId: produtos.Tomate }), await forma('cadastrar', { nome: 'Novo' }), await forma('aceitar'), await forma('recusar', { motivo: 'x' })];
    expect(mudou).toEqual(Array(4).fill('PEDIDO_MUDOU'));
    const [{ id: usuarioId }] = await sql('select id from perfis where cliente_id = $1', [lojas.A]);
    await pedidoService.criar(contexto, { usuarioId, clienteId: lojas.A }, corpo({ itens: [item('Couve Molho')] }));
    await precoService.lancar(contexto, adminId, { precos: [preco('Couve Molho', 300)] });
    expect(primeiros.map((comandos) => comandos.slice(0, 2))).toEqual([
      ...Array(5).fill(['begin', 'select pg_advisory_xact_lock_shared($1)']), ['begin', 'select pg_advisory_xact_lock($1)'],
    ]);
  });

  test('quem envia não espera outro envio pela trava dos preços; o lançamento espera', async () => {
    const db = await banco.pool.connect();
    try {
      await db.query('begin');
      await db.query(`select pg_advisory_xact_lock_shared(${TRAVA})`);
      expect(codigo(await enviar(corpo({ itens: [item('Couve Molho')] })))).toBe('ok');
      const lancando = lancar([preco('Couve Molho', 300)]).then((r) => r);
      await esperarFila(1);
      await db.query('commit');
      expect((await lancando).body.data.itensPreenchidos).toBe(1);
    } finally {
      db.release(true);
    }
  });

  test('a nota que fecha e o pedido cancelado enquanto o lançamento espera não são tocados', async () => {
    const { id } = await pedir({ itens: [item('Couve Molho')] });
    const lancarCouve = () => lancar([preco('Couve Molho', 300)]);
    const [fechada] = await emFila('select 1 from notas for update', [lancarCouve], (db) => db.query("update notas set status = 'confirmada'"));
    expect(fechada.body.data).toEqual({ precosSalvos: 1, itensPreenchidos: 0 });
    await sql("update notas set status = 'aberta'; delete from precos where valor = 3");
    const res = await emFila('select 1 from notas for update', [() => pessoas.A.chamar('post', `/pedidos/${id}/cancelar`), lancarCouve]);
    expect([codigo(res[0]), res[1].body.data]).toEqual(['ok', { precosSalvos: 1, itensPreenchidos: 0 }]);
    expect(await precosDosItens()).toEqual([null]);
  });

  test('com "Alterar pedido" aberto, o cliente salva depois do lançamento, e o preço fica', async () => {
    const pedido = await pedir({ itens: [item('Couve Molho')] });
    await lancar([preco('Couve Molho', 300)]);
    const res = await pessoas.A.chamar('put', `/pedidos/${pedido.id}`, { versao: pedido.versao, itens: [{ id: pedido.itens[0].id, quantidade: 4 }] });
    expect(res.body.data.pedido).toMatchObject({ totalCentavos: 1200, itens: [{ precoCentavos: 300, quantidade: 4 }] });
  });

  test('dois admins no mesmo produto: valores diferentes, um salva; em ordem trocada, terminam sem travamento', async () => {
    const res = await Promise.all([300, 400].map((valor) => pessoas.admin.chamar('post', '/precos', { precos: [preco('Couve Molho', valor)] })));
    expect(res.map(codigo).sort()).toEqual(['PRECO_JA_MUDOU', 'ok']);
    for (let vez = 0; vez < 10; vez += 1) {
      await sql('truncate notas, precos cascade');
      for (const [quem, dia] of [['A', 28], ['B', 28], ['A', 29], ['B', 30]]) await pedir({ dataEntrega: `2026-12-${dia}`, itens: [item('Couve Molho'), item('Tomate Kg')] }, quem);
      relogio.agora += 1000;
      const [um, dois] = [preco('Couve Molho', 300), preco('Tomate Kg', 400)];
      const vezes = await Promise.all([[um, dois], [dois, um]].map((precos) => pessoas.admin.chamar('post', '/precos', { precos })));
      expect(vezes.map(codigo)).toEqual(['ok', 'ok']);
      expect(await precosDosItens()).toEqual([...Array(4).fill('3.00'), ...Array(4).fill('4.00')]);
    }
  });

  // Vinte clientes, com o relógio de verdade. Um deles tem preço próprio.
  test('vinte envios durante um lançamento: nenhum item fica vazio, e cada um tem o preço do seu cliente', async () => {
    const contexto = { pool: banco.pool, now: () => new Date() };
    const clientes = await sql("insert into clientes (nome, telefone) select 'Loja ' || g, 'l' || g from generate_series(1, 20) g returning id");
    const quem = [];
    for (const [i, { id }] of clientes.entries()) {
      const [{ id: usuarioId }] = await sql("insert into perfis (nome, telefone, papel, cliente_id) values ('x', $1, 'cliente', $2) returning id", [`p${i}`, id]);
      const [{ id: enderecoId }] = await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Rua') returning id", [id]);
      quem.push({ usuarioId, clienteId: id, enderecoId });
    }
    const dia = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
    const pedirComo = ({ usuarioId, clienteId, enderecoId }, precoCentavos) =>
      pedidoService.criar(contexto, { usuarioId, clienteId }, { id: randomUUID(), dataEntrega: dia, enderecoId, itens: [item('Couve Molho', 1, precoCentavos)] }).then(() => 'ok', (err) => err.code);
    const vistos = new Set();
    for (let vez = 0; vez < 6; vez += 1) {
      await sql('truncate notas, precos cascade');
      await precificar('Couve Molho', '1.00', { loja: quem[0].clienteId });
      const envios = quem.map((pessoa, i) => () => pedirComo(pessoa, i === 0 ? 100 : undefined));
      // O lançamento entra no meio da fila, em um ponto diferente a cada vez.
      const posicao = vez * 4;
      const lancarAgora = () => precoService.lancar(contexto, adminId, { precos: [preco('Couve Molho', 300)] }).then(() => 'lançado');
      const res = await Promise.all([...envios.slice(0, posicao), lancarAgora, ...envios.slice(posicao)].map((acao) => acao()));
      const doEnvio = res.filter((r) => r !== 'lançado');
      doEnvio.forEach((r) => vistos.add(r));
      expect(doEnvio.filter((r) => !['ok', 'PRECO_MUDOU'].includes(r))).toEqual([]);
      expect(doEnvio[0]).toBe('ok');
      expect(await precosDosItens()).toEqual(['1.00', ...Array(doEnvio.filter((r) => r === 'ok').length - 1).fill('3.00')]);
      // Quem foi avisado envia de novo com o preço novo.
      for (const [i, r] of doEnvio.entries()) if (r === 'PRECO_MUDOU') expect(await pedirComo(quem[i], 300)).toBe('ok');
      expect(await precosDosItens()).toEqual(['1.00', ...Array(19).fill('3.00')]);
    }
    expect([...vistos].sort()).toEqual(['PRECO_MUDOU', 'ok']);
  });

  test('tudo junto, muitas vezes: envio, ligar, alterar, cancelar, preço do avulso, nota fechando e lançamentos, sem travamento', async () => {
    await criarProduto('Jiló', { Caixa: null });
    const previstos = ['ok', 'PRECO_MUDOU', 'PEDIDO_MUDOU', 'PEDIDO_FECHADO', 'ITEM_FECHADO', 'ITEM_NAO_ENCONTRADO', 'ITEM_AGUARDANDO', 'ITEM_COM_PRECO', 'ITEM_DO_CATALOGO', 'NOTA_FECHADA', 'PRECO_JA_MUDOU'];
    for (let vez = 0; vez < 12; vez += 1) {
      await sql('truncate notas, precos cascade');
      relogio.agora += 1000;
      const pedido = await pedir({ itens: [item('Couve Molho')], itensDigitados: [escrito()] });
      const digitado = pedido.itens.find((i) => i.nomeDigitado).id;
      const couve = pedido.itens.find((i) => !i.nomeDigitado).id;
      const acoes = [
        () => enviar(corpo({ itens: [item('Couve Molho'), item('Jiló Caixa')] })), () => enviar(corpo({ itens: [item('Jiló Caixa')] }, 'B'), 'B'),
        () => resolver(digitado, vez % 2 ? 'ligar' : 'aceitar', { versao: 1, ...(vez % 2 && { produtoId: produtos['Jiló'] }) }), () => definir(digitado, 900),
        () => pessoas.A.chamar('put', `/pedidos/${pedido.id}`, { versao: 1, itens: [{ id: couve, quantidade: 3 }, { id: digitado, quantidade: 1 }] }),
        ...(vez % 3 === 0 ? [() => pessoas.A.chamar('post', `/pedidos/${pedido.id}/cancelar`)] : []),
        ...(vez % 3 === 1 ? [() => sql("update notas set status = 'confirmada' where cliente_id = $1", [lojas.A]).then(() => ({ body: {} }))] : []),
        () => pessoas.admin.chamar('post', '/precos', { precos: [preco('Couve Molho', 300), preco('Jiló Caixa', 400)] }), () => pessoas.admin.chamar('post', '/precos', { precos: [preco('Jiló Caixa', 400), preco('Couve Molho', 300)] }),
      ];
      const res = await Promise.all((vez % 2 ? acoes : acoes.reverse()).map((acao) => acao()));
      for (const r of res) expect(previstos).toContain(codigo(r));
      // Do catálogo, em pedido enviado e nota aberta: nenhum ficou vazio.
      expect(
        await sql("select i.nome from pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id where n.status = 'aberta' and p.status = 'enviado' and i.situacao = 'ok' and i.produto_unidade_id is not null and i.preco_unitario is null")
      ).toEqual([]);
    }
  });
});

test('cliente e funcionário não veem nem gravam, e sem Origin não grava', async () => {
  const { itens } = await pedir({ itensDigitados: [escrito()] });
  for (const quem of ['A', 'funcionario']) {
    expect(erroDe(await pessoas[quem].chamar('get', '/precos'))).toEqual([403, 'SEM_PERMISSAO', undefined]);
    expect(erroDe(await lancar([preco('Couve Molho', 300)], quem))).toEqual([403, 'SEM_PERMISSAO', undefined]);
    expect(erroDe(await definir(itens[0].id, 300, quem))).toEqual([403, 'SEM_PERMISSAO', undefined]);
  }
  for (const url of ['/precos', `/precos/itens/${itens[0].id}`]) expect((await pessoas.admin.chamar('post', url, {}, { Origin: 'http://outro.exemplo' })).status).toBe(403);
  expect(await tabela()).toHaveLength(1);
});
