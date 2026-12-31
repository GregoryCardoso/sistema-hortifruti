// Receber, usar crédito e estornar (RN25 a RN30), pela API e com banco de verdade: divisão, repetição, uso simultâneo e quem vê o quê.
const { randomUUID } = require('crypto');
const { criarBanco, pararRelogioDoRls } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { somarDias } = require('../lib/datas');
const { dividir } = require('../lib/dividir');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const HOJE = '2026-12-27';
const codigo = ({ body }) => body.error?.code ?? 'ok';

test('dividir: da mais antiga para a mais nova, até acabar', () => {
  const notas = [{ id: 'a', saldoCentavos: 30000 }, { id: 'b', saldoCentavos: 10000 }, { id: 'c', saldoCentavos: 20000 }];
  const em = (valor) => { const { partes, sobraCentavos } = dividir(valor, notas); return [partes.map((p) => `${p.notaId}${p.valorCentavos}`).join(), sobraCentavos]; };
  expect([1, 30000, 45000, 60000, 65000].map(em)).toEqual([['a1', 0], ['a30000', 0], ['a30000,b10000,c5000', 0], ['a30000,b10000,c20000', 0], ['a30000,b10000,c20000', 5000]]);
});

describe('dinheiro do cliente', () => {
  const relogio = { agora: INICIO };
  const pessoas = {};
  const ids = {};
  const lojas = {};
  const ruas = {};
  let banco;
  let sistema;
  let vinculo;
  let erros;
  const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

  beforeAll(async () => {
    banco = await criarBanco();
    await pararRelogioDoRls(banco.pool, INICIO);
    sistema = await ligar(banco, relogio);
    pessoas.ninguem = sistema.navegador();
    pessoas.admin = await sistema.admin();
    pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
    pessoas.outro = await sistema.dentro({ nome: 'Rui', telefone: '10900000003', papel: 'funcionario' });
    for (const [nome, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
      const dados = await sistema.comoCliente(nome, telefone);
      lojas[nome] = dados.clienteId;
      pessoas[nome] = await sistema.dentro(dados);
      const [{ id }] = await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Rua 1') returning id", [lojas[nome]]);
      ruas[nome] = id;
    }
    for (const [quem, telefone] of [['funcionario', FUNCIONARIO.telefone], ['outro', '10900000003'], ['A', '10900000011'], ['B', '10900000012']]) {
      ids[quem] = (await sql('select id from perfis where telefone = $1', [telefone]))[0].id;
    }
    await sql("insert into produtos (nome) values ('Tomate')");
    vinculo = (await sql("insert into produto_unidades (produto_id, unidade_id) select p.id, u.id from produtos p, unidades u where p.nome = 'Tomate' and u.nome = 'Kg' returning id"))[0].id;
  });
  afterAll(async () => {
    await sistema?.desligar();
    await banco?.apagar();
  });
  beforeEach(async () => {
    erros = jest.spyOn(console, 'error');
    relogio.agora = INICIO;
    await sql('truncate notas, pagamentos cascade');
  });
  // Em nenhum teste: erro inesperado ou impasse, nota paga a mais, pagamento aplicado além do valor, ou algo ativo em pagamento estornado.
  afterEach(async () => {
    expect(erros).not.toHaveBeenCalled();
    erros.mockRestore();
    expect(await sql('select numero from notas_resumo where pago > total')).toEqual([]);
    expect(await sql('select id from pagamentos_resumo where aplicado > valor or sobra < 0')).toEqual([]);
    expect(await sql('select x.id from pagamento_notas x join pagamentos p on p.id = x.pagamento_id where x.desfeita_em is null and p.estornado_em is not null')).toEqual([]);
  });

  // Uma nota com um item só, do valor pedido.
  async function nota(centavos, { dia = -1, status = 'entregue', loja = 'A' } = {}) {
    const [{ id, numero }] = await sql(
      `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_em, entregue_por, motivo_cancelamento) values ($1, $2, $3, $4::status_nota, $5, $6, $7) returning id, numero::int`,
      [lojas[loja], ruas[loja], somarDias(HOJE, dia), status, status === 'entregue' ? new Date(INICIO) : null, status === 'entregue' ? ids.funcionario : null, status === 'cancelada' ? 'x' : null]
    );
    const [{ id: pedido }] = await sql('insert into pedidos (id, nota_id, criado_por) values ($1, $2, $3) returning id', [randomUUID(), id, ids[loja]]);
    const [{ id: item }] = await sql(
      "insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario) values ($1, $2, 'Tomate', 'Kg', 1, 1, $3::numeric / 100) returning id",
      [pedido, vinculo, centavos]
    );
    return { id, numero, item, saldo: centavos };
  }
  const vista = ({ id, saldo }) => ({ id, saldoVistoCentavos: saldo });
  const pagar = (valorCentavos, notas, { quem = 'funcionario', id = randomUUID(), loja = 'A', metodo = 'pix', ...mais } = {}) =>
    pessoas[quem].chamar('post', '/pagamentos', { id, clienteId: lojas[loja], valorCentavos, metodo, notas: notas.map(vista), ...mais });
  const usar = (creditoVistoCentavos, notas, { quem = 'admin', id = randomUUID(), loja = 'A' } = {}) =>
    pessoas[quem].chamar('post', '/pagamentos/credito', { id, clienteId: lojas[loja], creditoVistoCentavos, notas: notas.map(vista) });
  const ver = async (id) => (await pessoas.admin.chamar('get', `/pagamentos/${id}`)).body.data.pagamento;
  const estornar = async (id, { quem = 'admin', motivo = 'Valor errado', vistas } = {}) =>
    pessoas[quem].chamar('post', `/pagamentos/${id}/estornar`, { motivo, aplicacoesVistas: vistas ?? (await ver(id)).aplicacoes.filter((a) => !a.desfeitaEm).map((a) => a.id) });
  const receber = async (quem = 'admin') => (await pessoas[quem].chamar('get', '/receber')).body.data.clientes;
  const saldos = async (...notas) => {
    const linhas = new Map((await sql('select id, (saldo * 100)::int as saldo from notas_resumo')).map((n) => [n.id, n.saldo]));
    return notas.map(({ id }) => linhas.get(id));
  };
  const corrigir = (n, quantidade, vistaAntes = 1) =>
    pessoas.admin.chamar('put', `/notas/itens/${n.item}`, { quantidade, quantidadeVista: vistaAntes, precoVistoCentavos: n.saldo, motivo: 'Conferi' });
  const inicio = async (quem) => (await pessoas[quem].chamar('get', '/inicio')).body.data;

  test('paga da entrega mais antiga para a mais nova, em qualquer ordem de envio; a sobra vira crédito', async () => {
    const c = await nota(20000, { dia: 0 });
    const a = await nota(30000, { dia: -9 });
    const b = await nota(10000, { dia: -3 });
    const res = await pagar(45000, [c, b, a]);
    expect([res.status, res.body.data]).toEqual([201, {
      pagamento: {
        id: expect.any(String), cliente: 'Loja de A', valorCentavos: 45000, metodo: 'pix', recebidoEm: new Date(INICIO).toISOString(), sobraCentavos: 0,
        notas: [{ numero: a.numero, valorCentavos: 30000 }, { numero: b.numero, valorCentavos: 10000 }, { numero: c.numero, valorCentavos: 5000 }],
      },
      repetido: false,
    }]);
    expect(await receber()).toEqual([{ id: lojas.A, nome: 'Loja de A', saldoCentavos: 15000, creditoCentavos: 0, notas: [{ id: c.id, numero: c.numero, saldoCentavos: 15000 }] }]);
    expect((await pagar(20001, [{ ...c, saldo: 15000 }])).body.data.pagamento.sobraCentavos).toBe(5001);
    expect(await receber()).toEqual([{ id: lojas.A, nome: 'Loja de A', saldoCentavos: 0, creditoCentavos: 5001, notas: [] }]);
    expect(await receber('funcionario')).toEqual([]);
  });

  test('nota que não pode receber, valor, forma e corpo errados: nada é gravado', async () => {
    const boa = await nota(1000);
    for (const [ruim, code] of [
      [await nota(1000, { status: 'aberta', dia: 1 }), 'NOTA_NAO_ENTREGUE'], [await nota(1000, { status: 'confirmada', dia: 2 }), 'NOTA_NAO_ENTREGUE'], [await nota(1000, { status: 'em_rota', dia: 3 }), 'NOTA_NAO_ENTREGUE'],
      [await nota(1000, { status: 'cancelada' }), 'NOTA_NAO_ENTREGUE'], [await nota(1000, { loja: 'B' }), 'NOTA_NAO_ENCONTRADA'], [{ id: randomUUID(), saldo: 1000 }, 'NOTA_NAO_ENCONTRADA'],
      [boa, 'CAMPO_INVALIDO'], [{ id: 'x', saldo: 1 }, 'CAMPO_INVALIDO'],
    ]) expect(codigo(await pagar(500, [boa, ruim]))).toBe(code);
    for (const [valor, mais, code] of [
      [0, {}, 'VALOR_INVALIDO'], [-1, {}, 'VALOR_INVALIDO'], [100_000_000, {}, 'VALOR_INVALIDO'], [1.5, {}, 'CAMPO_INVALIDO'], ['1', {}, 'CAMPO_INVALIDO'], [1, { metodo: 'cheque' }, 'METODO_INVALIDO'],
      [1, { id: 'x' }, 'CAMPO_INVALIDO'], [1, { clienteId: randomUUID() }, 'CLIENTE_NAO_ENCONTRADO'], [1, { recebidoPor: ids.outro }, 'CAMPO_DESCONHECIDO'], [1, { recebidoEm: '2026-01-01' }, 'CAMPO_DESCONHECIDO'],
      [1, { notas: [] }, 'CAMPO_INVALIDO'], [1, { notas: Array.from({ length: 101 }, () => ({ id: randomUUID(), saldoVistoCentavos: 1 })) }, 'CAMPO_INVALIDO'], [1, { notas: [{ id: boa.id, saldoVistoCentavos: 999 }] }, 'SALDO_MUDOU'],
    ]) expect([valor, mais, codigo(await pagar(valor, [boa], mais))]).toEqual([valor, mais, code]);
    expect(await sql('select 1 from pagamentos')).toEqual([]);
  });

  test('o mesmo envio dez vezes ao mesmo tempo grava um; com outro valor vale o primeiro; de outra pessoa ou cliente é recusado', async () => {
    const a = await nota(1000);
    const doB = await nota(1000, { loja: 'B' });
    const id = randomUUID();
    const res = await Promise.all(Array.from({ length: 10 }, () => pagar(1500, [a], { id })));
    expect(res.map(({ status }) => status).sort()).toEqual([...Array(9).fill(200), 201]);
    expect((await pagar(700, [a], { id })).body.data).toMatchObject({ repetido: true, pagamento: { valorCentavos: 1500, sobraCentavos: 500 } });
    for (const outro of [pagar(1500, [a], { id, quem: 'outro' }), pagar(1000, [doB], { id, loja: 'B' })]) expect(codigo(await outro)).toBe('ID_JA_USADO');
    expect(await sql('select 1 from pagamentos')).toHaveLength(1);
    const disputa = await Promise.all(Array.from({ length: 10 }, () => pagar(1000, [doB], { loja: 'B' })));
    expect(disputa.map(codigo).sort()).toEqual([...Array(9).fill('SALDO_MUDOU'), 'ok']);
  });

  test('crédito de dois pagamentos em duas notas, dez vezes ao mesmo tempo: usa uma vez, e o caixa não muda', async () => {
    const velha = await nota(100, { dia: -9 });
    await pagar(3100, [velha]);
    relogio.agora += 1000;
    const outra = await nota(100, { dia: -8 });
    await pagar(5100, [outra]);
    const [x, y] = [await nota(6000, { dia: -2 }), await nota(4000)];
    const caixa = () => sql("select sum(valor)::text as valor from pagamentos");
    const antes = await caixa();
    expect(codigo(await usar(7999, [x, y]))).toBe('CREDITO_MUDOU');
    const id = randomUUID();
    const res = await Promise.all(Array.from({ length: 10 }, () => usar(8000, [y, x], { id })));
    expect(res.map(({ status }) => status).sort()).toEqual([...Array(9).fill(200), 201]);
    expect(res[0].body.data.uso).toEqual({ notas: [{ numero: x.numero, valorCentavos: 6000 }, { numero: y.numero, valorCentavos: 2000 }] });
    expect((await sql('select (valor_aplicado * 100)::int as v from pagamento_notas where uso_id = $1 order by 1', [id])).map(({ v }) => v)).toEqual([2000, 3000, 3000]);
    expect(await caixa()).toEqual(antes);
    expect(await inicio('A')).toMatchObject({ emAbertoCentavos: 2000, creditoCentavos: 0 });
    expect(codigo(await usar(0, [{ ...y, saldo: 2000 }]))).toBe('SEM_CREDITO');
  });

  test('o crédito do mesmo pagamento volta a entrar na nota que aumentou', async () => {
    const a = await nota(1000);
    await pagar(1500, [a]);
    expect((await corrigir(a, 1.5)).status).toBe(200);
    expect((await usar(500, [{ ...a, saldo: 500 }])).status).toBe(201);
    expect(await saldos(a)).toEqual([0]);
    expect(codigo(await corrigir(a, 1, 1.5))).toBe('TOTAL_ABAIXO_DO_PAGO');
  });

  test('estornar: todas as notas voltam a dever, também a do crédito; nada é apagado, e reenviar não revive', async () => {
    const [a, b] = [await nota(10000, { dia: -5 }), await nota(5000)];
    const id = randomUUID();
    await pagar(15000, [a], { id });
    const antes = await ver(id);
    await usar(5000, [b]);
    expect(codigo(await estornar(id, { vistas: antes.aplicacoes.map((x) => x.id) }))).toBe('PAGAMENTO_MUDOU');
    for (const [motivo, code] of [['', 'CAMPO_OBRIGATORIO'], ['  ', 'CAMPO_OBRIGATORIO'], ['x'.repeat(201), 'TEXTO_LONGO']]) expect(codigo(await estornar(id, { motivo }))).toBe(code);
    for (const [quem, status] of [['funcionario', 403], ['A', 403], ['ninguem', 401]]) expect((await estornar(id, { quem })).status).toBe(status);
    expect(await saldos(a, b)).toEqual([0, 0]);
    const vistas = (await ver(id)).aplicacoes.map((x) => x.id);
    const res = await Promise.all(Array.from({ length: 10 }, (_, i) => estornar(id, { vistas, motivo: `Motivo ${i}` })));
    expect(new Set(res.map((r) => `${r.status} ${r.body.data.pagamento.estorno.motivo}`)).size).toBe(1);
    expect(await saldos(a, b)).toEqual([10000, 5000]);
    const depois = await ver(id);
    expect(depois).toMatchObject({ valorCentavos: 15000, sobraCentavos: 0, recebidoPor: 'Ana', estorno: { por: 'Tio', em: new Date(INICIO).toISOString() } });
    expect(depois.aplicacoes.map((x) => [x.numero, x.valorCentavos, x.doCredito, x.desfeitaEm !== null])).toEqual([[a.numero, 10000, false, true], [b.numero, 5000, true, true]]);
    expect((await pagar(15000, [a], { id })).body.data).toMatchObject({ repetido: true, pagamento: { valorCentavos: 15000 } });
    expect(await receber()).toMatchObject([{ saldoCentavos: 15000, creditoCentavos: 0 }]);
    // A nota mostra o que foi estornado, e pode ser reduzida e paga de novo.
    expect((await pessoas.admin.chamar('get', `/notas/${a.id}`)).body.data.nota).toMatchObject({
      situacaoPagamento: 'pendente', pagoCentavos: 0, saldoCentavos: 10000, pagamentos: [{ pagamentoId: id, valorCentavos: 10000, valorDoPagamentoCentavos: 15000, recebidoPor: 'Ana', doCredito: false, desfeitaEm: new Date(INICIO).toISOString() }],
    });
    expect((await corrigir(a, 0.5)).status).toBe(200);
    expect((await pagar(5000, [{ ...a, saldo: 5000 }])).status).toBe(201);
  });

  test('quem vê o quê', async () => {
    const antiga = await nota(1000, { dia: -30 });
    const id = randomUUID();
    await pagar(1600, [antiga], { id, metodo: 'dinheiro' });
    await nota(2000, { dia: -20 });
    const [dele] = await receber('funcionario');
    expect([Object.keys(dele).sort(), Object.keys(dele.notas[0]).sort()]).toEqual([['id', 'nome', 'notas', 'saldoCentavos'], ['id', 'numero', 'saldoCentavos']]);
    const listar = async (quem, busca = '') => (await pessoas[quem].chamar('get', `/pagamentos${busca}`)).body.data?.pagamentos;
    expect(await listar('funcionario')).toEqual([{ id, cliente: 'Loja de A', valorCentavos: 1600, metodo: 'dinheiro', recebidoEm: new Date(INICIO).toISOString(), estornadoEm: null }]);
    expect(await listar('outro')).toEqual([]);
    expect(await listar('admin')).toMatchObject([{ id, recebidoPor: 'Ana' }]);
    expect(await listar('admin', '?data=2026-12-26')).toEqual([]);
    expect(await inicio('A')).toMatchObject({ emAbertoCentavos: 2000, creditoCentavos: 600 });
    expect(await inicio('B')).toMatchObject({ emAbertoCentavos: 0, creditoCentavos: 0 });
    for (const quem of ['A', 'ninguem']) {
      const status = quem === 'A' ? 403 : 401;
      for (const res of [await pessoas[quem].chamar('get', '/receber'), await pessoas[quem].chamar('get', '/pagamentos'), await pagar(1, [antiga], { quem }), await usar(600, [antiga], { quem }), await pessoas[quem].chamar('get', `/pagamentos/${id}`)]) expect(res.status).toBe(status);
    }
    for (const res of [await pessoas.funcionario.chamar('get', `/pagamentos/${id}`), await usar(600, [antiga], { quem: 'funcionario' })]) expect(res.status).toBe(403);
    expect(codigo(await pessoas.admin.chamar('get', `/pagamentos/${randomUUID()}`))).toBe('PAGAMENTO_NAO_ENCONTRADO');
  });

  test('entregue e com todos os itens corrigidos para zero: paga, para o admin e para o cliente', async () => {
    const n = await nota(1000);
    expect((await corrigir(n, 0)).status).toBe(200);
    expect((await pessoas.admin.chamar('get', `/notas/${n.id}`)).body.data.nota.situacaoPagamento).toBe('pago');
    expect((await pessoas.A.chamar('get', `/minhas-notas/${n.id}`)).body.data.nota.situacaoPagamento).toBe('pago');
    expect((await pessoas.admin.chamar('get', '/notas?pagamento=pago')).body.data.notas).toMatchObject([{ id: n.id, situacaoPagamento: 'pago' }]);
    expect((await pessoas.admin.chamar('get', '/notas?pagamento=aberto')).body.data.notas).toEqual([]);
  });

  test('o filtro de pagamento em Notas', async () => {
    const [pendente, parcial, paga] = [await nota(1000), await nota(1000, { dia: -2 }), await nota(1000, { dia: -3 })];
    await nota(1000, { status: 'confirmada', dia: 1 });
    await pagar(400, [parcial]);
    await pagar(1000, [paga]);
    const achar = async (busca) => (await pessoas.admin.chamar('get', `/notas?${busca}`)).body.data?.notas.map(({ id }) => id);
    expect(await achar('pagamento=aberto')).toEqual([pendente.id, parcial.id]);
    expect(await achar('pagamento=pendente')).toEqual([pendente.id]);
    expect(await achar('pagamento=parcial&status=entregue')).toEqual([parcial.id]);
    expect(await achar(`pagamento=pago&clienteId=${lojas.A}`)).toEqual([paga.id]);
    for (const busca of ['pagamento=x', 'pagamento=pago&numero=1', 'pagamento=toString']) expect(codigo(await pessoas.admin.chamar('get', `/notas?${busca}`))).toBe('CAMPO_INVALIDO');
  });

  test('ações sorteadas, várias ao mesmo tempo: sem impasse, e saldo, sobra e crédito batem com uma conta à parte', async () => {
    const notas = [await nota(5000, { dia: -4 }), await nota(3000, { dia: -3 }), await nota(700, { dia: -2 })];
    let semente = 7;
    const sorteio = (n) => (semente = (semente * 16807) % 2147483647) % n;
    const aceitas = new Set();
    for (let i = 0; i < 25; i += 1) {
      const [cliente] = await receber();
      const abertas = (cliente?.notas ?? []).map(({ id, saldoCentavos }) => ({ id, saldo: saldoCentavos }));
      const pagos = await sql('select id from pagamentos where estornado_em is null');
      const quantidades = new Map((await sql('select id, qtd_entregue::float as q from pedido_itens')).map(({ id, q }) => [id, q]));
      const alvo = notas[sorteio(3)];
      const usos = abertas.length > 0 && cliente.creditoCentavos > 0 ? [() => usar(cliente.creditoCentavos, abertas)] : [];
      // Junto dos outros, o crédito pode perder sempre: na primeira vez que há crédito, só ele corre, contra ele mesmo.
      const acoes = usos.length > 0 && !aceitas.has('/api/pagamentos/credito') ? [...usos, ...usos] : [
        abertas.length > 0 && (() => pagar(1 + sorteio(4000), abertas.slice(0, 1 + sorteio(3)))),
        abertas.length > 0 && (() => pagar(1 + sorteio(9000), abertas.slice().reverse(), { quem: 'outro' })),
        ...usos,
        pagos.length > 1 && (() => estornar(pagos[sorteio(pagos.length)].id)),
        () => corrigir(alvo, quantidades.get(alvo.item) + (sorteio(2) ? 0.5 : -0.5), quantidades.get(alvo.item)),
      ].filter(Boolean);
      // Quem sai na frente muda a cada volta.
      acoes.push(...acoes.splice(0, sorteio(acoes.length)));
      for (const res of await Promise.all(acoes.map((acao) => acao()))) {
        expect(res.status).toBeLessThan(500);
        if (res.status < 300) aceitas.add(res.req.path.replace(/[\da-f-]{36}/, 'id'));
      }
    }
    expect([...aceitas].sort()).toEqual(['/api/notas/itens/id', '/api/pagamentos', '/api/pagamentos/credito', '/api/pagamentos/id/estornar']);
    const linhas = await sql("select x.nota_id, x.pagamento_id, (x.valor_aplicado * 100)::int as v from pagamento_notas x where x.desfeita_em is null");
    const pagamentos = await sql('select id, (valor * 100)::int as v from pagamentos where estornado_em is null');
    const totais = await sql('select n.id, sum(round(i.qtd_entregue * i.preco_unitario, 2) * 100)::int as v from notas n join pedidos p on p.nota_id = n.id join pedido_itens i on i.pedido_id = p.id group by n.id');
    const soma = (lista) => lista.reduce((s, { v }) => s + v, 0);
    const emAberto = totais.map(({ id, v }) => v - soma(linhas.filter((l) => l.nota_id === id))).reduce((s, v) => s + v, 0);
    const credito = soma(pagamentos) - soma(linhas);
    expect(await inicio('A')).toMatchObject({ emAbertoCentavos: emAberto, creditoCentavos: credito });
    expect((await receber()).map((c) => [c.saldoCentavos, c.creditoCentavos])).toEqual(emAberto + credito > 0 ? [[emAberto, credito]] : []);
  }, 60_000);
});
