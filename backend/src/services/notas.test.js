// A nota para o admin (RN04, RN07 a RN10, RN15, RN16, RN29 e seção 4), pela API e com banco de verdade: editar, confirmar, reabrir, cancelar e as corridas.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const AMANHA = '2026-12-28';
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
const resolver = (id, forma, dados) => pessoas.admin.chamar('post', `/itens-aguardando/${id}/${forma}`, dados);
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const codigo = ({ body }) => body.error?.code ?? 'ok';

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

const daNota = async (id, quem = 'admin') => pessoas[quem].chamar('get', `/notas/${id}`);
const abrirNota = async (id) => (await daNota(id)).body.data.nota;
const notaDe = async ({ id }) => (await sql('select nota_id from pedidos where id = $1', [id]))[0].nota_id;
const listar = (filtros = '', quem = 'admin') => pessoas[quem].chamar('get', `/notas${filtros}`);
const mandarEdicao = (id, dados, quem = 'admin') => pessoas[quem].chamar('put', `/notas/itens/${id}`, dados);
// Edita como a tela: manda o que estava nela.
const editar = (visto, dados) =>
  mandarEdicao(visto.id, {
    quantidade: visto.quantidade, quantidadeVista: visto.quantidade, ...(visto.precoCentavos !== null && { precoVistoCentavos: visto.precoCentavos }), motivo: 'Faltou na lavoura', ...dados,
  });
const agir = (id, acao, dados = {}, quem = 'admin') => pessoas[quem].chamar('post', `/notas/${id}/${acao}`, dados);
const confirmar = async (id) => agir(id, 'confirmar', { marca: (await abrirNota(id)).marca });
const cancelarNota = async (id, motivo = 'Faltou mercadoria') => agir(id, 'cancelar', { marca: (await abrirNota(id)).marca, motivo });
const alterar = (pedido, mudar = {}, quem = 'A') =>
  pessoas[quem].chamar('put', `/pedidos/${pedido.id}`, {
    versao: pedido.versao,
    itens: pedido.itens
      .filter((i) => i.situacao !== 'recusado' && i.quantidade > 0)
      .map((i) => ({ id: i.id, quantidade: mudar[i.nome] === undefined ? i.quantidade : mudar[i.nome] }))
      .filter((i) => i.quantidade !== null),
  });
const cancelarPedido = ({ id }, quem = 'A') => pessoas[quem].chamar('post', `/pedidos/${id}/cancelar`, {});
const doItem = ({ itens }, nome) => itens.find((i) => i.nome === nome);
const mensagemDe = ({ body }) => body.error?.message;
const historico = () => sql('select status_antes, status_depois, pedido_id, motivo, automatico, feito_por from nota_historico order by feito_em, id');
const status = async () => (await sql('select status from notas order by numero')).map((n) => n.status);
const mudarStatus = (qual) =>
  sql(
    `update notas set status = $1::status_nota, motivo_cancelamento = case when $1 = 'cancelada' then 'x' end,
            entregue_por = case when $1 = 'entregue' then $2::uuid end, entregue_em = case when $1 = 'entregue' then now() end`,
    [qual, adminId]
  );
const TABELAS = ['notas', 'pedidos', 'pedido_itens', 'pedido_versoes', 'nota_edicoes', 'nota_historico'];
const retrato = () => Promise.all(TABELAS.map((t) => sql(`select * from ${t} order by id`)));
const tomateEcouve = () => ({ itens: [item('Tomate Caixa', 10, 7500), item('Couve Molho', 3)] });
// Pedido só com preço: a nota já pode ser confirmada.
const comPreco = (quem) => pedir({ itens: [item('Tomate Caixa', 10, 7500)] }, quem);
// O que tem de valer sempre: a corrente de cada item editado e nenhuma nota confirmada com pendência.
async function conferirBanco() {
  expect(await sql("select numero from notas_resumo where status = 'confirmada' and (pendencias > 0 or situacao_pagamento is null)")).toEqual([]);
  expect(
    await sql(`select i.id from pedido_itens i cross join lateral (
        select array_agg(qtd_antes order by editado_em, id) as antes, array_agg(qtd_depois order by editado_em, id) as depois from nota_edicoes x where x.pedido_item_id = i.id
      ) e where e.antes is not null and (e.antes[1] <> i.qtd_pedida or e.depois[cardinality(e.depois)] <> i.qtd_entregue or e.antes[2:] <> e.depois[:cardinality(e.depois) - 1])`)
  ).toEqual([]);
  expect(await sql('select 1 from pedidos p where p.versao - 1 <> (select count(*) from pedido_versoes v where v.pedido_id = p.id)')).toEqual([]);
}
afterEach(conferirBanco);

describe('GET /notas', () => {
  const POR_NUMERO = 'insert into notas (cliente_id, endereco_id, data_entrega, status, motivo_cancelamento) values ($1, $2, $3, $4::status_nota, case when $4 = \'cancelada\' then \'x\' end) returning id, numero';
  const criar = async (quem, data, qual = 'aberta') => (await sql(POR_NUMERO, [lojas[quem], ruas[quem], data, qual]))[0];

  test('traz só o que o cartão mostra, com o total e as pendências de notas_resumo', async () => {
    const pedido = await pedir({ ...tomateEcouve(), itensDigitados: [escrito()] });
    const res = await listar();
    expect(res.body.data).toEqual({
      notas: [{ id: await notaDe(pedido), numero: pedido.notaNumero, cliente: 'Loja de A', endereco: 'Rua de A', dataEntrega: AMANHA, status: 'aberta', totalCentavos: 75000, pendencias: 2, saldoCentavos: 75000, situacaoPagamento: 'a_confirmar' }],
      temMais: false,
    });
  });

  test('situação, data, cliente e número, sozinhos e juntos, na ordem certa', async () => {
    const notas = {
      velha: await criar('A', '2026-12-20'), nova: await criar('A', '2026-12-30', 'confirmada'), rota: await criar('B', '2026-12-28', 'em_rota'), cancelada: await criar('B', '2026-12-29', 'cancelada'),
    };
    const achar = async (filtros) => {
      const res = await listar(filtros);
      expect([res.status, res.body.error]).toEqual([200, undefined]);
      return res.body.data.notas.map((n) => Object.keys(notas).find((nome) => notas[nome].id === n.id));
    };
    for (const [filtros, esperadas] of [
      ['', ['velha', 'rota', 'nova']], ['?status=andamento', ['velha', 'rota', 'nova']], ['?status=todas', ['nova', 'cancelada', 'rota', 'velha']],
      ['?status=cancelada', ['cancelada']], ['?status=entregue', []], ['?data=2026-12-28', ['rota']], ['?data=2026-12-29', []], ['?data=2026-12-29&status=todas', ['cancelada']],
      ['?status=atrasadas', ['velha']], ['?status=atrasadas&data=2026-12-20', ['velha']], ['?status=atrasadas&data=2026-12-28', []], [`?status=atrasadas&clienteId=${lojas.B}`, []],
      [`?clienteId=${lojas.B}`, ['rota']], [`?clienteId=${lojas.B.toUpperCase()}&status=todas`, ['cancelada', 'rota']], [`?clienteId=${lojas.A}&status=confirmada&data=2026-12-30`, ['nova']],
      [`?clienteId=${randomUUID()}`, []], [`?numero=${notas.cancelada.numero}`, ['cancelada']], [`?numero=000${notas.velha.numero}`, ['velha']], ['?numero=999999999999999', []],
    ]) {
      expect([filtros, await achar(filtros)]).toEqual([filtros, esperadas]);
    }
    // Notas sem pedido não existem de verdade: não passam na conferência do fim.
    await sql('truncate notas cascade');
  });

  test('atrasadas: abertas, confirmadas e em rota de dia passado, da mais antiga para a mais nova, e o dia vira à meia-noite de São Paulo', async () => {
    const dia = (n) => `2026-12-${n}`;
    const feitas = {};
    for (const [i, qual] of ['em_rota', 'confirmada', 'aberta', 'cancelada'].entries()) feitas[qual] = (await criar('A', dia(22 + i), qual)).id;
    await sql("insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_por, entregue_em) values ($1, $2, $3, 'entregue', $4, now())", [lojas.A, ruas.A, dia(21), adminId]);
    feitas.hoje = (await criar('B', dia(27))).id;
    const achadas = async () => (await listar('?status=atrasadas')).body.data.notas.map((n) => n.id);
    relogio.agora = Date.parse('2026-12-28T02:59:59.999Z');
    expect(await achadas()).toEqual([feitas.em_rota, feitas.confirmada, feitas.aberta]);
    relogio.agora += 1;
    expect(await achadas()).toEqual([feitas.em_rota, feitas.confirmada, feitas.aberta, feitas.hoje]);
    await sql('truncate notas cascade');
  });

  test('filtro inválido, repetido ou desconhecido é recusado', async () => {
    for (const [filtros, codigoEsperado, field] of [
      ['?status=pronta', 'CAMPO_INVALIDO', 'status'], ['?status=constructor', 'CAMPO_INVALIDO', 'status'], ['?status=', 'CAMPO_INVALIDO', 'status'], ['?data=28/12/2026', 'CAMPO_INVALIDO', 'data'], ['?data=2026-02-30', 'CAMPO_INVALIDO', 'data'], ['?data=0000-01-01', 'CAMPO_INVALIDO', 'data'],
      ['?clienteId=1', 'CAMPO_INVALIDO', 'clienteId'], ['?numero=abc', 'CAMPO_INVALIDO', 'numero'], ['?numero=-1', 'CAMPO_INVALIDO', 'numero'], ['?numero=1.5', 'CAMPO_INVALIDO', 'numero'],
      ['?numero=1&status=todas', 'CAMPO_INVALIDO', 'numero'], ['?status=aberta&status=todas', 'CAMPO_INVALIDO', 'status'], ['?data[x]=1', 'CAMPO_DESCONHECIDO', undefined], ['?x=1', 'CAMPO_DESCONHECIDO', undefined],
      ['?numero=99999999999999999999', 'CAMPO_INVALIDO', 'numero'],
    ]) {
      expect([filtros, ...erroDe(await listar(filtros))]).toEqual([filtros, 400, codigoEsperado, field]);
    }
  });

  test('101 notas: vêm 100 e o aviso de que há mais', async () => {
    await sql("insert into notas (cliente_id, endereco_id, data_entrega) select $1, $2, date '2027-01-01' + g from generate_series(1, 100) g", [lojas.A, ruas.A]);
    expect((await listar()).body.data).toMatchObject({ temMais: false, notas: { length: 100 } });
    await criar('A', '2027-08-01');
    const { notas, temMais } = (await listar()).body.data;
    expect([notas.length, temMais, notas[0].dataEntrega]).toEqual([100, true, '2027-01-02']);
    expect((await listar('?status=todas')).body.data.notas[0].dataEntrega).toBe('2027-08-01');
  });
});

describe('GET /notas/:id', () => {
  test('pedidos separados, itens, mudanças com autor e histórico', async () => {
    const primeiro = await pedir({ ...tomateEcouve(), observacao: 'cedo' });
    relogio.agora += 60_000;
    const segundo = await pedir({ itens: [item('Tomate Kg', 1.5)] });
    await cancelarPedido(segundo);
    const id = await notaDe(primeiro);
    relogio.agora += 60_000;
    await editar(doItem(primeiro, 'Tomate'), { quantidade: 5 });
    const nota = await abrirNota(id);
    expect(nota).toEqual({
      id, numero: primeiro.notaNumero, cliente: 'Loja de A', endereco: 'Rua de A', dataEntrega: AMANHA, status: 'aberta', totalCentavos: 37500, pendencias: 1, motivoCancelamento: null, semItens: false,
      entregueEm: null, fotos: [], pagamentos: [], pagoCentavos: 0, saldoCentavos: 37500, situacaoPagamento: 'a_confirmar',
      marca: expect.stringMatching(/^[0-9a-f]{64}$/),
      pedidos: [
        { id: primeiro.id, criadoEm: primeiro.criadoEm, criadoPor: expect.any(String), versao: 2, status: 'enviado', observacao: 'cedo', itens: [doItem(primeiro, 'Couve'), expect.objectContaining({ nome: 'Tomate', quantidadePedida: 10, quantidade: 5, subtotalCentavos: 37500, editado: true })] },
        { id: segundo.id, criadoEm: segundo.criadoEm, criadoPor: expect.any(String), versao: 1, status: 'cancelado', observacao: null, itens: segundo.itens },
      ],
      historico: [
        { antes: null, depois: 'aberta', pedidoId: null, motivo: null, automatico: false, por: nota.pedidos[0].criadoPor, em: primeiro.criadoEm, dataAntes: null, dataDepois: null },
        { antes: 'aberta', depois: 'aberta', pedidoId: segundo.id, motivo: null, automatico: false, por: nota.pedidos[0].criadoPor, em: segundo.criadoEm, dataAntes: null, dataDepois: null },
      ],
    });
    const [{ nome: admin }] = await sql('select nome from perfis where id = $1', [adminId]);
    expect(nota.pedidos[0].itens[1].mudancas).toEqual([{
      qtdAntes: 10, qtdDepois: 5, precoAntesCentavos: 7500, precoDepoisCentavos: 7500, motivo: 'Faltou na lavoura', em: new Date(INICIO + 120_000).toISOString(), por: admin,
    }]);
  });

  test('não existe, id errado e quem não é admin', async () => {
    const pedido = await comPreco();
    const id = await notaDe(pedido);
    for (const errado of [randomUUID(), 'abc']) {
      expect(erroDe(await daNota(errado))).toEqual([404, 'NOTA_NAO_ENCONTRADA', undefined]);
      for (const [acao, dados] of [['confirmar', { marca: 'x' }], ['reabrir', {}], ['cancelar', { marca: 'x', motivo: 'x' }]]) expect(erroDe(await agir(errado, acao, dados))).toEqual([404, 'NOTA_NAO_ENCONTRADA', undefined]);
      expect(erroDe(await mandarEdicao(errado, { quantidade: 1, quantidadeVista: 2, motivo: 'x' }))).toEqual([404, 'ITEM_NAO_ENCONTRADO', undefined]);
    }
    const antes = await retrato();
    for (const quem of ['A', 'funcionario']) {
      const res = [
        await listar('', quem), await daNota(id, quem), await mandarEdicao(pedido.itens[0].id, { quantidade: 1, quantidadeVista: 10, precoVistoCentavos: 7500, motivo: 'x' }, quem),
        await agir(id, 'confirmar', { marca: 'x' }, quem), await agir(id, 'reabrir', {}, quem), await agir(id, 'cancelar', { marca: 'x', motivo: 'x' }, quem),
      ];
      expect(res.map((r) => r.status)).toEqual(Array(6).fill(403));
    }
    expect(await retrato()).toEqual(antes);
  });
});

describe('editar item', () => {
  test('reduzir, aumentar, remover, devolver e corrigir preço: uma linha e uma versão cada, e o cliente vê sem saber quem foi', async () => {
    let pedido = await pedir(tomateEcouve());
    const { id } = doItem(pedido, 'Tomate');
    const passos = [
      [{ quantidade: 5, motivo: '  Faltou  na lavoura ' }, 'Faltou na lavoura'], [{ quantidade: 12, motivo: 'b' }, 'b'], [{ quantidade: 0, motivo: 'c' }, 'c'], [{ quantidade: 10, motivo: 'd' }, 'd'],
      [{ precoCentavos: 7000, motivo: 'e' }, 'e'], [{ quantidade: 4, precoCentavos: 0, motivo: 'f' }, 'f'],
    ];
    for (const [i, [dados]] of passos.entries()) {
      relogio.agora += 1000;
      const res = await editar(doItem(pedido, 'Tomate'), dados);
      expect([i, res.status, res.body.error]).toEqual([i, 200, undefined]);
      pedido = await ver(pedido);
      const { total } = (await sql('select total from notas_resumo'))[0];
      expect([pedido.totalCentavos, res.body.data.nota.totalCentavos]).toEqual([Math.round(total * 100), Math.round(total * 100)]);
      if (dados.quantidade === 0) expect([pedido.quantosItens, res.body.data.nota.semItens]).toEqual([1, false]);
    }
    expect(await sql('select qtd_antes, qtd_depois, preco_antes, preco_depois, motivo, editado_por, editado_em from nota_edicoes order by editado_em')).toEqual(
      [['10.000', '5.000', '75.00', '75.00'], ['5.000', '12.000', '75.00', '75.00'], ['12.000', '0.000', '75.00', '75.00'], ['0.000', '10.000', '75.00', '75.00'], ['10.000', '10.000', '75.00', '70.00'], ['10.000', '4.000', '70.00', '0.00']].map(
        ([qtd_antes, qtd_depois, preco_antes, preco_depois], i) => ({ qtd_antes, qtd_depois, preco_antes, preco_depois, motivo: passos[i][1], editado_por: adminId, editado_em: new Date(INICIO + (i + 1) * 1000) })
      )
    );
    expect(await sql('select qtd_pedida, qtd_entregue, preco_unitario from pedido_itens where id = $1', [id])).toEqual([{ qtd_pedida: '10.000', qtd_entregue: '4.000', preco_unitario: '0.00' }]);
    expect(await sql('select alterado_por from pedido_versoes')).toEqual(Array(6).fill({ alterado_por: adminId }));
    const { mudancas, ...resto } = doItem(pedido, 'Tomate');
    expect(resto).toMatchObject({ quantidadePedida: 10, quantidade: 4, editado: true, precoCentavos: 0, subtotalCentavos: 0 });
    expect(mudancas).toHaveLength(6);
    expect(mudancas[0]).toEqual({ qtdAntes: 10, qtdDepois: 5, precoAntesCentavos: 7500, precoDepoisCentavos: 7500, motivo: 'Faltou na lavoura', em: new Date(INICIO + 1000).toISOString() });
    expect(doItem(pedido, 'Couve')).toMatchObject({ editado: false, mudancas: [] });
    expect((await pessoas.B.chamar('get', `/pedidos/${pedido.id}`)).status).toBe(404);
  });

  test('0,125 e 1,005 Kg: API, cliente e banco dão o mesmo total', async () => {
    await precificar('Tomate Kg', '3.33');
    let pedido = await pedir({ itens: [item('Tomate Kg', 1, 333), item('Tomate Caixa', 1, 7500)] });
    for (const [quantidade, esperado] of [[0.125, 7542], [1.005, 7835]]) {
      const res = await editar(pedido.itens.find((i) => i.unidade === 'Kg'), { quantidade });
      pedido = await ver(pedido);
      const [{ total }] = await sql('select total from notas_resumo');
      expect([res.body.data.nota.totalCentavos, pedido.totalCentavos, total]).toEqual([esperado, esperado, (esperado / 100).toFixed(2)]);
    }
  });

  test('recusa o que está errado sem gravar nada', async () => {
    const pedido = await pedir({ ...tomateEcouve(), itensDigitados: [escrito(), escrito({ nome: 'caqui' })] });
    await resolver(doItem(pedido, 'caqui').id, 'recusar', { versao: 1, motivo: 'x' });
    const { itens } = await ver(pedido);
    const [tomate, gilo, caqui] = ['Tomate', 'gilo', 'caqui'].map((nome) => doItem({ itens }, nome));
    const antes = await retrato();
    for (const [visto, dados, esperado] of [
      [tomate, { quantidade: 5, motivo: '' }, [400, 'CAMPO_OBRIGATORIO', 'motivo']], [tomate, { quantidade: 5, motivo: '  ' }, [400, 'CAMPO_OBRIGATORIO', 'motivo']], [tomate, { quantidade: 5, motivo: 'a'.repeat(201) }, [400, 'TEXTO_LONGO', 'motivo']],
      [tomate, { quantidade: 5, motivo: undefined }, [400, 'CAMPO_OBRIGATORIO', 'motivo']],
      [tomate, {}, [400, 'SEM_MUDANCA', 'quantidade']], [tomate, { precoCentavos: 7500 }, [400, 'SEM_MUDANCA', 'quantidade']], [tomate, { quantidade: 2.5 }, [400, 'QUANTIDADE_INTEIRA', 'quantidade']],
      [tomate, { quantidade: -1 }, [400, 'CAMPO_INVALIDO', 'quantidade']], [tomate, { quantidade: '5' }, [400, 'CAMPO_INVALIDO', 'quantidade']], [tomate, { quantidade: 5, editadoPor: adminId }, [400, 'CAMPO_DESCONHECIDO', undefined]],
      [tomate, { precoCentavos: -1 }, [400, 'PRECO_INVALIDO', 'precoCentavos']], [tomate, { precoCentavos: 10_000_000 }, [400, 'PRECO_INVALIDO', 'precoCentavos']], [tomate, { precoCentavos: null }, [400, 'CAMPO_INVALIDO', 'precoCentavos']],
      [tomate, { quantidade: 5, quantidadeVista: 9 }, [409, 'ITEM_MUDOU', undefined]], [tomate, { quantidade: 5, precoVistoCentavos: 1 }, [409, 'ITEM_MUDOU', undefined]], [tomate, { quantidade: 5, precoVistoCentavos: undefined }, [409, 'ITEM_MUDOU', undefined]],
      [gilo, { quantidade: 1 }, [409, 'ITEM_AGUARDANDO', undefined]], [caqui, { quantidade: 1 }, [409, 'ITEM_RECUSADO', undefined]],
    ]) {
      expect([dados, erroDe(await editar(visto, dados))]).toEqual([dados, esperado]);
    }
    expect(mensagemDe(await editar(gilo, { quantidade: 1 }))).toBe('Resolva este item em Pedidos antes de mudar.');
    expect(await retrato()).toEqual(antes);
  });

  test('a mesma edição enviada duas vezes: a segunda recebe ITEM_MUDOU, sem linha nova', async () => {
    const pedido = await comPreco();
    const res = [await editar(pedido.itens[0], { quantidade: 5 }), await editar(pedido.itens[0], { quantidade: 5 })];
    expect(res.map(codigo)).toEqual(['ok', 'ITEM_MUDOU']);
    expect(await sql('select 1 from nota_edicoes')).toHaveLength(1);
  });

  test('pedido cancelado ou nota cancelada: ITEM_FECHADO', async () => {
    const pedido = await comPreco();
    const outro = await comPreco();
    await cancelarPedido(pedido);
    expect(codigo(await editar(pedido.itens[0], { quantidade: 5 }))).toBe('ITEM_FECHADO');
    await cancelarNota(await notaDe(outro));
    expect(codigo(await editar(outro.itens[0], { quantidade: 5 }))).toBe('ITEM_FECHADO');
  });

  test('produto em falta não impede o aumento; avulso e item sem preço também se editam, sem mexer na tabela de preços', async () => {
    const pedido = await pedir({ itens: [item('Couve Molho', 3)], itensDigitados: [escrito()] });
    await resolver(doItem(pedido, 'gilo').id, 'aceitar', { versao: 1 });
    await sql('update produtos set disponivel = false, ativo = false');
    const tabela = await sql('select * from precos order by id');
    expect(codigo(await editar(doItem(pedido, 'Couve'), { quantidade: 8, precoCentavos: 300 }))).toBe('ok');
    expect(codigo(await editar(doItem(pedido, 'gilo'), { quantidade: 3 }))).toBe('ok');
    expect(await sql('select preco_antes, preco_depois from nota_edicoes order by qtd_depois')).toEqual([{ preco_antes: null, preco_depois: null }, { preco_antes: null, preco_depois: '3.00' }]);
    expect(await sql('select * from precos order by id')).toEqual(tabela);
  });

  test.each(['confirmada', 'em_rota'])('%s: edita sem mudar o status, mas não fica sem preço nem sem item', async (qual) => {
    const pedido = await pedir({ itens: [item('Tomate Caixa', 10, 7500), item('Couve Molho', 3)] });
    await editar(doItem(pedido, 'Couve'), { quantidade: 0 });
    await mudarStatus(qual);
    const atual = await ver(pedido);
    const antes = await retrato();
    const semPreco = await editar(doItem(atual, 'Couve'), { quantidade: 1 });
    expect([...erroDe(semPreco), mensagemDe(semPreco)]).toEqual([409, 'PRECO_OBRIGATORIO', 'precoCentavos', 'Esta nota já foi emitida. Ponha também o preço.']);
    expect(erroDe(await editar(doItem(atual, 'Tomate'), { quantidade: 0 }))).toEqual([409, 'NOTA_SEM_ITENS', undefined]);
    expect(await retrato()).toEqual(antes);
    expect(codigo(await editar(doItem(atual, 'Couve'), { quantidade: 1, precoCentavos: 300 }))).toBe('ok');
    expect(codigo(await editar(doItem(atual, 'Tomate'), { quantidade: 0 }))).toBe('ok');
    expect(await status()).toEqual([qual]);
  });

  test('entregue: o total não fica menor que o já pago; aplicação desfeita não conta (RN29)', async () => {
    const pedido = await comPreco();
    const nota = await notaDe(pedido);
    await mudarStatus('entregue');
    const [{ id: pagamento }] = await sql("insert into pagamentos (id, cliente_id, valor, metodo, recebido_por) values (gen_random_uuid(), $1, 100, 'pix', $2) returning id", [lojas.A, adminId]);
    await sql('insert into pagamento_notas (pagamento_id, nota_id, valor_aplicado, aplicado_por) values ($1, $2, 100, $3)', [pagamento, nota, adminId]);
    const menor = await editar(pedido.itens[0], { quantidade: 1, precoCentavos: 9999 });
    expect([...erroDe(menor), mensagemDe(menor)]).toEqual([409, 'TOTAL_ABAIXO_DO_PAGO', undefined, 'O cliente já pagou R$ 100,00 desta nota. O total não pode ficar menor.']);
    expect(codigo(await editar(pedido.itens[0], { quantidade: 0 }))).toBe('TOTAL_ABAIXO_DO_PAGO');
    expect((await editar(pedido.itens[0], { quantidade: 1, precoCentavos: 10000 })).body.data.nota).toMatchObject({ status: 'entregue', totalCentavos: 10000 });
    await sql("update pagamento_notas set desfeita_em = now(), desfeita_por = $1, motivo_desfeita = 'x'", [adminId]);
    expect(codigo(await editar((await ver(pedido)).itens[0], { precoCentavos: 1 }))).toBe('ok');
  });
});

describe('observação do pedido, pelo admin', () => {
  const mudar = (id, dados, quem = 'admin') => pessoas[quem].chamar('put', `/notas/pedidos/${id}`, dados);
  const versoes = () => sql('select conteudo, alterado_por, alterado_em from pedido_versoes order by alterado_em, id');

  test('guarda a versão anterior, com autor e hora, também depois do horário limite e com cliente e endereço desativados', async () => {
    const pedido = await pedir({ ...tomateEcouve(), observacao: 'cedo' });
    const { marca } = await abrirNota(await notaDe(pedido));
    relogio.agora = INICIO + 3 * 86_400_000;
    await sql('update clientes set ativo = false; update enderecos set ativo = false');
    const res = await mudar(pedido.id, { versao: 1, observacao: '  Entregar  nos fundos ' });
    expect([res.status, res.body.error]).toEqual([200, undefined]);
    const { nota } = res.body.data;
    expect(nota.pedidos[0]).toMatchObject({ id: pedido.id, versao: 2, observacao: 'Entregar nos fundos', status: 'enviado' });
    expect(nota.pedidos[0].itens.map(({ quantidade, precoCentavos, editado }) => [quantidade, precoCentavos, editado])).toEqual([[3, null, false], [10, 7500, false]]);
    // Quem ia confirmar precisa ver a observação nova.
    expect(nota.marca).not.toBe(marca);
    const [versao, ...outras] = await versoes();
    expect([outras.length, versao.conteudo.observacao, versao.conteudo.itens.length, versao.alterado_por, versao.alterado_em]).toEqual([0, 'cedo', 2, adminId, new Date(relogio.agora)]);
    await sql('update clientes set ativo = true');
    expect(await ver(pedido)).toMatchObject({ observacao: 'Entregar nos fundos', versao: 2 });
  });

  test('sem mudança não grava, vazia apaga, sem o campo fica como está, e o id vale em maiúsculas', async () => {
    const pedido = await pedir({ ...tomateEcouve(), observacao: 'cedo' });
    for (const dados of [{ observacao: ' cedo ' }, {}]) expect(codigo(await mudar(pedido.id, { versao: 1, ...dados }))).toBe('ok');
    expect(await versoes()).toEqual([]);
    expect((await mudar(pedido.id.toUpperCase(), { versao: 1, observacao: '' })).body.data.nota.pedidos[0]).toMatchObject({ observacao: null, versao: 2 });
    expect(await versoes()).toHaveLength(1);
  });

  test('recusa sem gravar: versão antiga, texto, corpo, id, nota que não está aberta e pedido cancelado', async () => {
    const [pedido, sai] = [await comPreco(), await comPreco()];
    await cancelarPedido(sai);
    const antes = await retrato();
    for (const [id, dados, esperado] of [
      [pedido.id, { versao: 2, observacao: 'x' }, [409, 'PEDIDO_MUDOU', undefined]], [pedido.id, { versao: 1, observacao: 'x'.repeat(201) }, [400, 'TEXTO_LONGO', 'observacao']],
      [pedido.id, { versao: 1, observacao: 5 }, [400, 'CAMPO_INVALIDO', 'observacao']], [pedido.id, { observacao: 'x' }, [400, 'CAMPO_OBRIGATORIO', 'versao']],
      [pedido.id, { versao: 1, observacao: 'x', status: 'cancelado' }, [400, 'CAMPO_DESCONHECIDO', undefined]], [sai.id, { versao: 1, observacao: 'x' }, [409, 'PEDIDO_FECHADO', undefined]],
      [randomUUID(), { versao: 1, observacao: 'x' }, [404, 'PEDIDO_NAO_ENCONTRADO', undefined]], ['abc', { versao: 1, observacao: 'x' }, [404, 'PEDIDO_NAO_ENCONTRADO', undefined]],
    ]) {
      expect(erroDe(await mudar(id, dados))).toEqual(esperado);
    }
    expect(mensagemDe(await mudar(sai.id, { versao: 1, observacao: 'x' }))).toBe('Este pedido já foi cancelado.');
    for (const quem of ['A', 'funcionario']) expect((await mudar(pedido.id, { versao: 1, observacao: 'x' }, quem)).status).toBe(403);
    expect((await pessoas.admin.chamar('put', `/notas/pedidos/${pedido.id}`, { versao: 1, observacao: 'x' }, { Origin: '' })).status).toBe(403);
    expect(await retrato()).toEqual(antes);
    for (const qual of ['confirmada', 'em_rota', 'entregue', 'cancelada']) {
      await mudarStatus(qual);
      const res = await mudar(pedido.id, { versao: 1, observacao: 'x' });
      expect([qual, ...erroDe(res)]).toEqual([qual, 409, 'PEDIDO_FECHADO', undefined]);
      expect(mensagemDe(res)).toBe('Só dá para mudar pedido de nota aberta. Se ela estiver emitida, reabra antes.');
    }
    expect(await versoes()).toEqual([]);
  });

  // Os dois esperam a mesma nota, na ordem da lista.
  test.each([
    ['confirmar', ({ id, marca }) => agir(id, 'confirmar', { marca }), 'NOTA_MUDOU', 'PEDIDO_FECHADO'],
    ['cancelar a nota', ({ id, marca }) => agir(id, 'cancelar', { marca, motivo: 'x' }), 'NOTA_MUDOU', 'PEDIDO_FECHADO'],
    ['editar item', ({ pedido }) => editar(pedido.itens[0], { quantidade: 9 }), 'ok', 'PEDIDO_MUDOU'],
    ['cliente alterar', ({ pedido }) => alterar(pedido, { Tomate: 9 }), 'PEDIDO_MUDOU', 'PEDIDO_MUDOU'],
    ['cliente cancelar', ({ pedido }) => cancelarPedido(pedido), 'ok', 'PEDIDO_FECHADO'],
    ['outro admin', ({ pedido }) => mudar(pedido.id, { versao: 1, observacao: 'outra' }), 'PEDIDO_MUDOU', 'PEDIDO_MUDOU'],
  ])('ao mesmo tempo que %s, nas duas ordens', async (_, outro, depoisDela, elaDepois) => {
    const novo = async () => {
      const pedido = await comPreco();
      const id = await notaDe(pedido);
      return { pedido, id, marca: (await abrirNota(id)).marca };
    };
    const NOTA = 'select 1 from notas for update';
    let caso = await novo();
    const observar = () => mudar(caso.pedido.id, { versao: 1, observacao: 'nova' });
    expect((await emFila(NOTA, [observar, () => outro(caso)])).map(codigo)).toEqual(['ok', depoisDela]);
    await conferirBanco();
    await sql('truncate notas cascade');
    caso = await novo();
    expect((await emFila(NOTA, [() => outro(caso), observar])).map(codigo)).toEqual(['ok', elaDepois]);
  });

  test('ao mesmo tempo que lançar preços e resolver, sem ordem: as duas valem ou a recusa é a prevista, sem travamento', async () => {
    const erros = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (let i = 0; i < 10; i += 1) {
        await sql('truncate notas, precos cascade');
        const pedido = await pedir({ itens: [item('Couve Molho', 3)], itensDigitados: [escrito()] });
        const res = await Promise.all([
          mudar(pedido.id, { versao: 1, observacao: 'nova' }), pessoas.admin.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos['Couve Molho'], valorCentavos: 300 }] }),
          resolver(doItem(pedido, 'gilo').id, 'aceitar', { versao: 1 }),
        ]);
        // Observação e resolução mudam a versão: só uma das duas vale. O preço em lote não a muda e sempre entra.
        expect([codigo(res[0]), codigo(res[2])].sort()).toEqual(['PEDIDO_MUDOU', 'ok']);
        expect([codigo(res[1]), doItem(await ver(pedido), 'Couve').precoCentavos]).toEqual(['ok', 300]);
      }
      expect(erros.mock.calls.map(String)).toEqual([]);
    } finally {
      erros.mockRestore();
    }
  });
});

describe('cancelar um pedido, pelo admin', () => {
  const MOTIVO = 'Acabou na lavoura';
  const cancelar = ({ id }, dados, quem = 'admin') => pessoas[quem].chamar('post', `/notas/pedidos/${id}/cancelar`, { versao: 1, motivo: MOTIVO, ...dados });
  const AUTOMATICO = 'Todos os pedidos foram cancelados.';
  const linha = (dados) => ({ status_antes: 'aberta', status_depois: 'aberta', pedido_id: null, motivo: MOTIVO, automatico: false, feito_por: adminId, ...dados });
  const semPedido = () => sql("select numero from notas n where status = 'aberta' and not exists (select 1 from pedidos p where p.nota_id = n.id and p.status = 'enviado')");
  afterEach(async () => expect(await semPedido()).toEqual([]));

  test('um de dois mantém a nota; o último a cancela na mesma hora, com uma linha automática; também fora do prazo e com tudo desativado', async () => {
    const um = await comPreco();
    // Com a mesma hora, os pedidos viriam em qualquer ordem.
    relogio.agora += 1000;
    const dois = await comPreco();
    const id = await notaDe(um);
    relogio.agora = INICIO + 3 * 86_400_000;
    await sql('update clientes set ativo = false; update enderecos set ativo = false');
    const primeiro = await cancelar(um, { motivo: `  ${MOTIVO.replace(' ', '   ')} ` });
    expect([primeiro.status, primeiro.body.error]).toEqual([200, undefined]);
    expect(primeiro.body.data.nota).toMatchObject({ id, status: 'aberta', totalCentavos: 75000, motivoCancelamento: null });
    expect(primeiro.body.data.nota.pedidos.map((p) => [p.id, p.status])).toEqual([[um.id, 'cancelado'], [dois.id, 'enviado']]);
    expect((await historico()).slice(1)).toEqual([linha({ pedido_id: um.id })]);
    const ultimo = (await cancelar({ id: dois.id.toUpperCase() })).body.data.nota;
    expect(ultimo).toMatchObject({ id, status: 'cancelada', totalCentavos: 0, motivoCancelamento: AUTOMATICO });
    expect((await historico()).slice(2)).toEqual([linha({ pedido_id: dois.id }), linha({ status_depois: 'cancelada', motivo: AUTOMATICO, automatico: true })]);
    expect(ultimo.historico.slice(2).map(({ pedidoId, motivo, automatico }) => [pedidoId, motivo, automatico])).toEqual([[dois.id, MOTIVO, false], [null, AUTOMATICO, true]]);
    // Pedido novo do cliente cria outra nota.
    relogio.agora = INICIO;
    await sql('update clientes set ativo = true; update enderecos set ativo = true');
    expect((await comPreco()).notaNumero).not.toBe(um.notaNumero);
  });

  test('se a nota não puder ser cancelada junto, nada é gravado', async () => {
    const pedido = await comPreco();
    const antes = await retrato();
    const erros = jest.spyOn(console, 'error').mockImplementation(() => {});
    await sql("alter table notas add constraint quebra check (status <> 'cancelada')");
    try {
      expect((await cancelar(pedido)).status).toBe(500);
    } finally {
      await sql('alter table notas drop constraint quebra');
      erros.mockRestore();
    }
    expect(await retrato()).toEqual(antes);
  });

  test('o cliente vê o motivo, e nunca quem foi nem o texto automático; outro cliente e o funcionário não veem nada', async () => {
    const [doAdmin, doCliente, ultimo] = [await comPreco(), await comPreco(), await comPreco()];
    await cancelar(doAdmin);
    await cancelarPedido(doCliente);
    await cancelar(ultimo, { motivo: 'Não vai ter' });
    const [{ nome }] = await sql('select nome from perfis where id = $1', [adminId]);
    for (const [pedido, motivoCancelamento] of [[doAdmin, MOTIVO], [doCliente, null], [ultimo, 'Não vai ter']]) {
      const visto = await ver(pedido);
      expect(visto).toMatchObject({ situacao: 'cancelado', motivoCancelamento, podeAlterar: false });
      expect(Object.keys(visto).sort()).toEqual(Object.keys(doAdmin).sort());
      for (const proibido of [adminId, `"${nome}"`, AUTOMATICO]) expect(JSON.stringify(visto)).not.toContain(proibido);
      // Cancelar de novo, agora pelo cliente, não troca o motivo.
      expect((await cancelarPedido(pedido)).body.data.pedido).toMatchObject({ motivoCancelamento });
      const deOutro = await pessoas.B.chamar('get', `/pedidos/${pedido.id}`);
      expect([deOutro.status, codigo(deOutro)]).toEqual([404, 'PEDIDO_NAO_ENCONTRADO']);
    }
    expect(await historico()).toHaveLength(5);
    expect(JSON.stringify((await pessoas.A.chamar('get', '/pedidos')).body)).not.toContain(MOTIVO);
    const id = await notaDe(doAdmin);
    for (const caminho of [`/notas/${id}`, `/pedidos/${doAdmin.id}`]) expect((await pessoas.funcionario.chamar('get', caminho)).status).toBe(403);
    expect(JSON.stringify((await pessoas.funcionario.chamar('get', `/painel/notas/${id}`)).body)).not.toContain(MOTIVO);
  });

  test('item editado, removido e recusado e as mudanças deles ficam como estão', async () => {
    const pedido = await pedir({ ...tomateEcouve(), itensDigitados: [escrito()] });
    await editar(doItem(pedido, 'Tomate'), { quantidade: 6 });
    await editar(doItem(pedido, 'Couve'), { quantidade: 0 });
    await resolver(doItem(pedido, 'gilo').id, 'recusar', { versao: 3, motivo: 'Não achamos' });
    const guardado = async () => (await retrato()).slice(2, 5);
    const antes = await guardado();
    expect(antes.map((linhas) => linhas.length)).toEqual([3, 3, 3]);
    expect(mensagemDe(await cancelar(pedido, { versao: 3 }))).toBe('Este pedido mudou depois que você abriu. Veja como ficou antes de cancelar.');
    expect(codigo(await cancelar(pedido, { versao: 4 }))).toBe('ok');
    expect(await guardado()).toEqual(antes);
  });

  test('recusa sem gravar: motivo, corpo, versão, id, papel, origem e nota que não está aberta', async () => {
    const pedido = await comPreco();
    const antes = await retrato();
    for (const [id, dados, esperado] of [
      [pedido.id, { motivo: undefined }, [400, 'CAMPO_OBRIGATORIO', 'motivo']], [pedido.id, { motivo: '' }, [400, 'CAMPO_OBRIGATORIO', 'motivo']], [pedido.id, { motivo: ' ' }, [400, 'CAMPO_OBRIGATORIO', 'motivo']],
      [pedido.id, { motivo: 'x'.repeat(201) }, [400, 'TEXTO_LONGO', 'motivo']], [pedido.id, { versao: undefined }, [400, 'CAMPO_OBRIGATORIO', 'versao']], [pedido.id, { feitoPor: adminId }, [400, 'CAMPO_DESCONHECIDO', undefined]],
      [pedido.id, { versao: 2 }, [409, 'PEDIDO_MUDOU', undefined]], [randomUUID(), {}, [404, 'PEDIDO_NAO_ENCONTRADO', undefined]], ['abc', {}, [404, 'PEDIDO_NAO_ENCONTRADO', undefined]],
    ]) {
      expect(erroDe(await cancelar({ id }, dados))).toEqual(esperado);
    }
    for (const quem of ['A', 'B', 'funcionario']) expect((await cancelar(pedido, {}, quem)).status).toBe(403);
    expect((await sistema.navegador().chamar('post', `/notas/pedidos/${pedido.id}/cancelar`, { versao: 1, motivo: 'x' })).status).toBe(401);
    expect((await pessoas.admin.chamar('post', `/notas/pedidos/${pedido.id}/cancelar`, { versao: 1, motivo: 'x' }, { Origin: '' })).status).toBe(403);
    expect(await retrato()).toEqual(antes);
    for (const qual of ['confirmada', 'em_rota', 'entregue', 'cancelada']) {
      await mudarStatus(qual);
      expect([qual, ...erroDe(await cancelar(pedido))]).toEqual([qual, 409, 'PEDIDO_FECHADO', undefined]);
    }
    expect([await historico(), await sql("select 1 from pedidos where status = 'cancelado'")]).toMatchObject([{ length: 1 }, []]);
  });

  test('repetir devolve a nota sem gravar, com qualquer versão, mesmo com a nota já confirmada; dez vezes ao mesmo tempo, um registro só', async () => {
    const [fica, sai] = [await comPreco(), await comPreco()];
    const dez = (pedido) => Promise.all(Array.from({ length: 10 }, (_, i) => cancelar(pedido, { motivo: `Motivo ${i}` })));
    expect((await dez(sai)).map((r) => r.body.data?.nota.status)).toEqual(Array(10).fill('aberta'));
    expect(await historico()).toHaveLength(2);
    expect(codigo(await confirmar(await notaDe(fica)))).toBe('ok');
    const antes = await retrato();
    expect((await cancelar(sai, { versao: 9, motivo: 'outro' })).body.data.nota).toMatchObject({ status: 'confirmada' });
    expect(await retrato()).toEqual(antes);
    await sql('truncate notas cascade');
    expect((await dez(await comPreco())).map((r) => r.body.data?.nota.status)).toEqual(Array(10).fill('cancelada'));
    expect((await historico()).map((h) => h.automatico)).toEqual([false, false, true]);
  });

  // Os dois esperam a mesma nota, na ordem da lista. Com um pedido só, cancelar também cancela a nota; com dois, ela continua.
  test.each([
    ['confirmar', ({ id, marca }) => agir(id, 'confirmar', { marca }), ['STATUS_NAO_PERMITE', 'NOTA_MUDOU'], 'PEDIDO_FECHADO'],
    ['cancelar a nota', ({ id, marca }) => agir(id, 'cancelar', { marca, motivo: 'x' }), ['ok', 'NOTA_MUDOU'], 'PEDIDO_FECHADO'],
    ['editar item', ({ pedido }) => editar(pedido.itens[0], { quantidade: 9 }), ['ITEM_FECHADO', 'ITEM_FECHADO'], 'PEDIDO_MUDOU'],
    ['mudar a observação', ({ pedido }) => pessoas.admin.chamar('put', `/notas/pedidos/${pedido.id}`, { versao: 1, observacao: 'x' }), ['PEDIDO_FECHADO', 'PEDIDO_FECHADO'], 'PEDIDO_MUDOU'],
    ['cliente alterar', ({ pedido }) => alterar(pedido, { Tomate: 9 }), ['PEDIDO_FECHADO', 'PEDIDO_FECHADO'], 'PEDIDO_MUDOU'],
    ['cliente cancelar', ({ pedido }) => cancelarPedido(pedido), ['ok', 'ok'], 'ok'],
    ['resolver', ({ pedido }) => resolver(doItem(pedido, 'gilo').id, 'aceitar', { versao: 1 }), ['ITEM_FECHADO', 'ITEM_FECHADO'], 'PEDIDO_MUDOU', () => ({ itensDigitados: [escrito()] })],
    ['lançar preços', () => pessoas.admin.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos['Couve Molho'], valorCentavos: 300 }] }), ['ok', 'ok'], 'ok', () => ({ itens: [item('Couve Molho', 3)] })],
  ])('ao mesmo tempo que %s, nas duas ordens', async (_, outro, depoisDele, eleDepois, dados = () => ({ itens: [item('Tomate Caixa', 10, 7500)] })) => {
    const NOTA = 'select 1 from notas for update';
    const erros = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const quantos of [1, 2]) {
        const novo = async () => {
          await sql('truncate notas, precos cascade');
          await precificar('Tomate Caixa', '75.00');
          const pedido = await pedir(dados());
          if (quantos === 2) await comPreco();
          const id = await notaDe(pedido);
          return { pedido, id, marca: (await abrirNota(id)).marca };
        };
        let caso = await novo();
        expect([quantos, (await emFila(NOTA, [() => cancelar(caso.pedido), () => outro(caso)])).map(codigo)]).toEqual([quantos, ['ok', depoisDele[quantos - 1]]]);
        expect(await ver(caso.pedido)).toMatchObject({ situacao: 'cancelado', motivoCancelamento: MOTIVO });
        expect(await status()).toEqual([quantos === 1 ? 'cancelada' : 'aberta']);
        await conferirBanco();
        caso = await novo();
        expect([quantos, (await emFila(NOTA, [() => outro(caso), () => cancelar(caso.pedido)])).map(codigo)]).toEqual([quantos, ['ok', eleDepois]]);
        expect(await semPedido()).toEqual([]);
        await conferirBanco();
      }
      expect(erros.mock.calls.map(String)).toEqual([]);
    } finally {
      erros.mockRestore();
    }
  });

  test('os dois últimos pedidos ao mesmo tempo, um pelo admin e outro pelo cliente: a nota é cancelada uma vez, com um registro para cada', async () => {
    for (let i = 0; i < 10; i += 1) {
      await sql('truncate notas cascade');
      const [um, dois] = [await comPreco(), await comPreco()];
      expect((await Promise.all([cancelar(um), cancelarPedido(dois)])).map(codigo)).toEqual(['ok', 'ok']);
      expect([await status(), (await historico()).map((h) => h.automatico)]).toEqual([['cancelada'], [false, false, false, true]]);
      expect([(await ver(um)).motivoCancelamento, (await ver(dois)).motivoCancelamento]).toEqual([MOTIVO, null]);
    }
  });

  test('60 ações misturadas, sem ordem: sem travamento, e nunca nota aberta sem pedido', async () => {
    const erros = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const pedidos = [];
      for (let i = 0; i < 6; i += 1) pedidos.push(await pedir({ ...tomateEcouve(), itensDigitados: [escrito()] }));
      const id = await notaDe(pedidos[0]);
      const acoes = [
        async (pedido) => cancelar(pedido, { versao: (await ver(pedido)).versao }),
        (pedido) => cancelarPedido(pedido),
        async (pedido) => alterar(await ver(pedido), { Couve: 1 }),
        async (pedido) => editar(doItem(await ver(pedido), 'Tomate'), { quantidade: 5 }),
        async (pedido) => resolver(doItem(pedido, 'gilo').id, 'recusar', { versao: (await ver(pedido)).versao, motivo: 'x' }),
        () => pessoas.admin.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos['Couve Molho'], valorCentavos: 300 }] }),
        () => confirmar(id),
        () => agir(id, 'reabrir'),
        () => comPreco().catch(() => ({ body: {} })),
        () => comPreco('B').catch(() => ({ body: {} })),
      ];
      const res = await Promise.all(Array.from({ length: 60 }, (_, i) => acoes[i % acoes.length](pedidos[Math.floor(i / acoes.length)])));
      expect(erros.mock.calls.map(String)).toEqual([]);
      expect(res.filter((r) => r.status === 500)).toEqual([]);
      expect(await sql("select 1 from pedidos p where (p.status = 'cancelado')::int <> (select count(*) from nota_historico h where h.pedido_id = p.id)")).toEqual([]);
    } finally {
      erros.mockRestore();
    }
  });
});

describe('confirmar, reabrir e cancelar', () => {
  test('confirmar exige tudo resolvido, com preço e com algum item (RN16)', async () => {
    const pedido = await pedir({ itens: [item('Tomate Kg', 1), item('Couve Molho', 3)], itensDigitados: [escrito()] });
    const id = await notaDe(pedido);
    const falta = await confirmar(id);
    expect([...erroDe(falta), mensagemDe(falta)]).toEqual([409, 'NOTA_COM_PENDENCIA', undefined, 'Falta resolver: gilo. Falta preço: Couve e Tomate.']);
    await resolver(doItem(pedido, 'gilo').id, 'recusar', { versao: 1, motivo: 'x' });
    expect(mensagemDe(await confirmar(id))).toBe('Falta preço: Couve e Tomate.');
    await editar(doItem(pedido, 'Couve'), { quantidade: 0 });
    await editar(doItem(pedido, 'Tomate'), { quantidade: 0 });
    expect(await abrirNota(id)).toMatchObject({ status: 'aberta', semItens: true, pendencias: 0 });
    expect(erroDe(await confirmar(id))).toEqual([409, 'NOTA_SEM_ITENS', undefined]);
    expect(await status()).toEqual(['aberta']);
    // Um item sem preço removido não atrapalha.
    await editar(doItem(await ver(pedido), 'Tomate'), { quantidade: 1, precoCentavos: 0 });
    relogio.agora += 5000;
    expect((await confirmar(id)).body.data.nota).toMatchObject({ status: 'confirmada', totalCentavos: 0 });
    expect(await sql('select confirmada_por, confirmada_em from notas')).toEqual([{ confirmada_por: adminId, confirmada_em: new Date(relogio.agora) }]);
    expect((await historico()).at(-1)).toEqual({ status_antes: 'aberta', status_depois: 'confirmada', pedido_id: null, motivo: null, automatico: false, feito_por: adminId });
  });

  test('reabrir limpa a confirmação e devolve o pedido ao cliente, só no prazo; preço novo não muda o que já tem preço', async () => {
    const pedido = await comPreco();
    const id = await notaDe(pedido);
    await confirmar(id);
    await pessoas.admin.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos['Tomate Caixa'], valorCentavos: 9900, vistoCentavos: 7500 }] });
    expect([codigo(await alterar(pedido, { Tomate: 9 })), codigo(await cancelarPedido(pedido)), codigo(await enviar(corpo({ itens: [item('Tomate Caixa', 1, 9900)] })))]).toEqual(['PEDIDO_FECHADO', 'PEDIDO_FECHADO', 'NOTA_FECHADA']);
    relogio.agora += 1000;
    expect((await agir(id, 'reabrir')).body.data.nota).toMatchObject({ status: 'aberta', totalCentavos: 75000 });
    expect(await sql('select confirmada_por, confirmada_em from notas')).toEqual([{ confirmada_por: null, confirmada_em: null }]);
    expect((await historico()).at(-1)).toEqual({ status_antes: 'confirmada', status_depois: 'aberta', pedido_id: null, motivo: null, automatico: false, feito_por: adminId });
    expect((await ver(pedido)).podeAlterar).toBe(true);
    expect(codigo(await alterar(pedido, { Tomate: 9 }))).toBe('ok');
    const outro = (await enviar(corpo({ itens: [item('Tomate Caixa', 1, 9900)] }))).body.data.pedido;
    expect([outro.notaNumero, codigo(await cancelarPedido(outro))]).toEqual([pedido.notaNumero, 'ok']);
    relogio.agora = Date.parse('2026-12-27T21:00:00Z');
    expect([codigo(await alterar(await ver(pedido), { Tomate: 8 })), codigo(await cancelarPedido(pedido))]).toEqual(['PEDIDO_FECHADO', 'PEDIDO_FECHADO']);
  });

  test('status que não permite a ação', async () => {
    const id = await notaDe(await comPreco());
    const { marca } = await abrirNota(id);
    const tentar = (acao) => agir(id, acao, { confirmar: { marca }, reabrir: {}, cancelar: { marca, motivo: 'x' } }[acao]);
    for (const [qual, acao, mensagem] of [
      ['em_rota', 'confirmar', 'Esta nota está em rota e não pode ser emitida.'], ['entregue', 'confirmar', 'Esta nota está entregue e não pode ser emitida.'], ['cancelada', 'confirmar', 'Esta nota está cancelada e não pode ser emitida.'],
      ['em_rota', 'reabrir', 'Esta nota está em rota e não pode ser reaberta.'], ['entregue', 'reabrir', 'Esta nota está entregue e não pode ser reaberta.'], ['cancelada', 'reabrir', 'Esta nota está cancelada e não pode ser reaberta.'],
      ['entregue', 'cancelar', 'Esta nota está entregue e não pode ser cancelada.'],
    ]) {
      await mudarStatus(qual);
      const res = await tentar(acao);
      expect([...erroDe(res), mensagemDe(res)]).toEqual([409, 'STATUS_NAO_PERMITE', undefined, mensagem]);
      expect(await status()).toEqual([qual]);
    }
    expect(await historico()).toHaveLength(1);
  });

  test('cancelar: motivo obrigatório, pedidos como estavam, e pedido novo cria outra nota', async () => {
    const pedido = await pedir({ ...tomateEcouve(), itensDigitados: [escrito()] });
    const id = await notaDe(pedido);
    const { marca } = await abrirNota(id);
    for (const [motivo, esperado] of [['', 'CAMPO_OBRIGATORIO'], [' ', 'CAMPO_OBRIGATORIO'], ['a'.repeat(201), 'TEXTO_LONGO']]) expect(erroDe(await agir(id, 'cancelar', { marca, motivo }))).toEqual([400, esperado, 'motivo']);
    expect(await status()).toEqual(['aberta']);
    expect((await cancelarNota(id)).body.data.nota).toMatchObject({ status: 'cancelada', motivoCancelamento: 'Faltou mercadoria', pedidos: [{ status: 'enviado' }] });
    expect((await historico()).at(-1)).toEqual({ status_antes: 'aberta', status_depois: 'cancelada', pedido_id: null, motivo: 'Faltou mercadoria', automatico: false, feito_por: adminId });
    expect((await pessoas.admin.chamar('get', '/itens-aguardando')).body.data.itens).toEqual([]);
    expect((await pessoas.admin.chamar('get', '/precos')).body.data.precos.every((p) => p.itensSemPreco === 0)).toBe(true);
    const novo = await comPreco();
    expect(novo.notaNumero).not.toBe(pedido.notaNumero);
    expect(await status()).toEqual(['cancelada', 'aberta']);
  });

  test.each(['confirmada', 'em_rota'])('cancelar uma nota %s', async (qual) => {
    const id = await notaDe(await comPreco());
    await mudarStatus(qual);
    expect(codigo(await cancelarNota(id))).toBe('ok');
    expect((await historico()).at(-1)).toMatchObject({ status_antes: qual, status_depois: 'cancelada' });
  });

  test('o cliente vê o motivo do admin, nunca quem cancelou; quem cancelou o próprio pedido não vê motivo nenhum', async () => {
    const doAdmin = await comPreco();
    const doCliente = await comPreco();
    expect(doAdmin.motivoCancelamento).toBe(null);
    // Pedido cancelado pelo cliente, e a nota cancelada depois pelo admin.
    expect((await cancelarPedido(doCliente)).body.data.pedido).toMatchObject({ situacao: 'cancelado', motivoCancelamento: null });
    await cancelarNota(await notaDe(doAdmin));
    expect(await ver(doAdmin)).toMatchObject({ situacao: 'cancelado', motivoCancelamento: 'Faltou mercadoria' });
    expect(await ver(doCliente)).toMatchObject({ situacao: 'cancelado', motivoCancelamento: null });
    const texto = JSON.stringify(await ver(doAdmin));
    expect(texto).not.toContain(adminId);
    expect(texto).not.toContain((await sql('select nome from perfis where id = $1', [adminId]))[0].nome);
    const deOutro = await pessoas.B.chamar('get', `/pedidos/${doAdmin.id}`);
    expect([deOutro.status, JSON.stringify(deOutro.body).includes('Faltou')]).toEqual([404, false]);
    // O último pedido, cancelado pelo cliente: a nota tem o texto automático, que ele não vê.
    const sozinho = await comPreco('B');
    expect((await cancelarPedido(sozinho, 'B')).body.data.pedido).toMatchObject({ situacao: 'cancelado', motivoCancelamento: null });
    expect(await sql('select motivo_cancelamento from notas where cliente_id = $1', [lojas.B])).toEqual([{ motivo_cancelamento: 'Todos os pedidos foram cancelados.' }]);
  });

  test('dez vezes ao mesmo tempo: todas respondem a nota e o histórico ganha uma linha', async () => {
    const id = await notaDe(await comPreco());
    const { marca } = await abrirNota(id);
    for (const [i, [acao, dados, depois]] of [['confirmar', { marca }, 'confirmada'], ['reabrir', {}, 'aberta'], ['cancelar', { marca, motivo: 'x' }, 'cancelada']].entries()) {
      const res = await Promise.all(Array.from({ length: 10 }, () => agir(id, acao, dados)));
      expect(res.map((r) => r.body.data?.nota.status)).toEqual(Array(10).fill(depois));
      expect(await historico()).toHaveLength(i + 2);
    }
  });

  test('cliente e endereço desativados não atrapalham o admin', async () => {
    const pedido = await comPreco();
    const id = await notaDe(pedido);
    await sql('update clientes set ativo = false where id = $1', [lojas.A]);
    await sql('update enderecos set ativo = false');
    expect([codigo(await editar(pedido.itens[0], { quantidade: 1 })), codigo(await confirmar(id)), codigo(await agir(id, 'reabrir')), codigo(await cancelarNota(id))]).toEqual(Array(4).fill('ok'));
  });
});

describe('o cliente muda o pedido depois do admin', () => {
  const ajustado = async () => {
    const pedido = await pedir(tomateEcouve());
    await editar(doItem(pedido, 'Tomate'), { quantidade: 6 });
    return ver(pedido);
  };
  const linhas = () => sql('select qtd_antes::float, qtd_depois::float, preco_antes, preco_depois, motivo, editado_por from nota_edicoes order by editado_em, id');
  const idDeA = async () => (await sql('select id from perfis where cliente_id = $1', [lojas.A]))[0].id;

  test('não mexer, diminuir e tirar', async () => {
    let pedido = await ajustado();
    pedido = (await alterar(pedido, { Couve: 1 })).body.data.pedido;
    expect(await linhas()).toHaveLength(1);
    expect(doItem(pedido, 'Couve')).toMatchObject({ quantidadePedida: 1, quantidade: 1, editado: false });
    expect(doItem(pedido, 'Tomate')).toMatchObject({ quantidadePedida: 10, quantidade: 6 });
    pedido = (await alterar(pedido, { Tomate: 4 })).body.data.pedido;
    expect(doItem(pedido, 'Tomate')).toMatchObject({ quantidadePedida: 10, quantidade: 4 });
    pedido = (await alterar(pedido, { Tomate: null })).body.data.pedido;
    expect(doItem(pedido, 'Tomate')).toMatchObject({ quantidadePedida: 10, quantidade: 0, editado: true });
    expect(pedido.quantosItens).toBe(1);
    const doCliente = { preco_antes: '75.00', preco_depois: '75.00', editado_por: await idDeA() };
    expect((await linhas()).slice(1)).toEqual([{ qtd_antes: 6, qtd_depois: 4, motivo: 'Diminuído pelo cliente.', ...doCliente }, { qtd_antes: 4, qtd_depois: 0, motivo: 'Tirado pelo cliente.', ...doCliente }]);
    // O removido não vem mais no formulário, e continua quando ele muda outra coisa.
    const comRemovido = await pessoas.A.chamar('put', `/pedidos/${pedido.id}`, { versao: pedido.versao, itens: pedido.itens.map(({ id }) => ({ id, quantidade: 1 })) });
    expect(erroDe(comRemovido)).toEqual([400, 'CAMPO_INVALIDO', 'itens']);
    expect(codigo(await alterar(pedido, { Couve: 2 }))).toBe('ok');
    expect(await linhas()).toHaveLength(3);
    expect(await sql('select 1 from pedido_itens')).toHaveLength(2);
  });

  test('aumentar é recusado, também até o que tinha pedido; outro pedido entra na mesma nota', async () => {
    const pedido = await ajustado();
    const antes = await retrato();
    for (const quantidade of [7, 10, 11]) {
      const res = await alterar(pedido, { Tomate: quantidade, Couve: 1 });
      expect([...erroDe(res), mensagemDe(res)]).toEqual([409, 'ITEM_AJUSTADO', 'itens', 'Já ajustado por nós: Tomate. Dá para diminuir, mas não aumentar. Se precisar de mais, faça outro pedido.']);
    }
    expect(await retrato()).toEqual(antes);
    expect((await comPreco()).notaNumero).toBe(pedido.notaNumero);
  });

  test('cancelar o pedido guarda itens e mudanças; quem estava com ele aberto recebe PEDIDO_MUDOU', async () => {
    const original = await pedir(tomateEcouve());
    await editar(doItem(original, 'Tomate'), { quantidade: 6 });
    expect(codigo(await alterar(original, { Couve: 1 }))).toBe('PEDIDO_MUDOU');
    expect(codigo(await cancelarPedido(original))).toBe('ok');
    expect([await linhas(), await sql('select 1 from pedido_itens')]).toMatchObject([{ length: 1 }, { length: 2 }]);
  });
});

// Cada linha da tabela do plano, nas duas ordens. Os dois esperam a mesma nota, na ordem da lista.
describe('ao mesmo tempo que confirmar', () => {
  const NOTA = 'select 1 from notas for update';
  async function correr(outro, { itensDigitados = [], ordem }) {
    const pedido = await pedir({ itens: [item('Tomate Caixa', 10, 7500)], itensDigitados });
    const id = await notaDe(pedido);
    const { marca } = await abrirNota(id);
    const acoes = [() => outro({ pedido, id, marca }), () => agir(id, 'confirmar', { marca })];
    if (ordem === 'outro') return (await emFila(NOTA, acoes)).map(codigo);
    return (await emFila(NOTA, acoes.reverse())).reverse().map(codigo);
  }

  test.each([
    ['envio', () => enviar(corpo({ itens: [item('Tomate Caixa', 1, 7500)] })), ['ok', 'NOTA_MUDOU'], ['NOTA_FECHADA', 'ok']],
    ['alteração', ({ pedido }) => alterar(pedido, { Tomate: 9 }), ['ok', 'NOTA_MUDOU'], ['PEDIDO_FECHADO', 'ok']],
    ['cancelamento do último pedido', ({ pedido }) => cancelarPedido(pedido), ['ok', 'STATUS_NAO_PERMITE'], ['PEDIDO_FECHADO', 'ok']],
    ['edição', ({ pedido }) => editar(pedido.itens[0], { quantidade: 9 }), ['ok', 'NOTA_MUDOU'], ['ok', 'ok']],
    ['outra confirmação', ({ id, marca }) => agir(id, 'confirmar', { marca }), ['ok', 'ok'], ['ok', 'ok']],
    ['cancelamento da nota', ({ id, marca }) => agir(id, 'cancelar', { marca, motivo: 'x' }), ['ok', 'STATUS_NAO_PERMITE'], ['ok', 'ok']],
  ])('%s', async (_, outro, antes, depois) => {
    expect(await correr(outro, { ordem: 'outro' })).toEqual(antes);
    await conferirBanco();
    await sql('truncate notas cascade');
    expect(await correr(outro, { ordem: 'confirmar' })).toEqual(depois);
  });

  test('cancelamento de um pedido, com outro na nota', async () => {
    const [fica, sai] = [await comPreco(), await comPreco()];
    const id = await notaDe(fica);
    const { marca } = await abrirNota(id);
    expect((await emFila(NOTA, [() => cancelarPedido(sai), () => agir(id, 'confirmar', { marca })])).map(codigo)).toEqual(['ok', 'NOTA_MUDOU']);
  });

  // Com pendência, confirmar nunca passa: quem chega primeiro ainda a encontra, e quem chega depois vê que a nota mudou.
  test('lançamento de preços, resolução e preço do avulso', async () => {
    const lancar = () => pessoas.admin.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos['Couve Molho'], valorCentavos: 300 }] });
    const semPreco = async () => {
      await sql('truncate notas, precos cascade');
      await precificar('Tomate Caixa', '75.00');
      const pedido = await pedir(tomateEcouve());
      const id = await notaDe(pedido);
      return { id, marca: (await abrirNota(id)).marca };
    };
    let nota = await semPreco();
    const confirma = () => agir(nota.id, 'confirmar', { marca: nota.marca });
    expect((await emFila(NOTA, [lancar, confirma])).map(codigo)).toEqual(['ok', 'NOTA_MUDOU']);
    expect(codigo(await confirmar(nota.id))).toBe('ok');
    nota = await semPreco();
    expect((await emFila(NOTA, [confirma, lancar])).map(codigo)).toEqual(['NOTA_COM_PENDENCIA', 'ok']);

    for (const primeiro of ['resolver', 'preco']) {
      await sql('truncate notas cascade');
      const { id: itemId, ...pedido } = { ...(await pedir({ itens: [item('Tomate Caixa', 1, 7500)], itensDigitados: [escrito()] })) };
      const gilo = doItem(pedido, 'gilo');
      const id = await notaDe({ id: itemId });
      if (primeiro === 'preco') await resolver(gilo.id, 'aceitar', { versao: 1 });
      nota = { id, marca: (await abrirNota(id)).marca };
      const acao = primeiro === 'resolver' ? () => resolver(gilo.id, 'recusar', { versao: 1, motivo: 'x' }) : () => pessoas.admin.chamar('post', `/precos/itens/${gilo.id}`, { valorCentavos: 100 });
      expect((await emFila(NOTA, [confirma, acao])).map(codigo)).toEqual(['NOTA_COM_PENDENCIA', 'ok']);
      expect(codigo(await confirma())).toBe('NOTA_MUDOU');
    }
  });

  test('nota confirmada na frente: resolver, pôr preço no avulso e lançar não a tocam', async () => {
    const pedido = await pedir({ itens: [item('Tomate Caixa', 1, 7500), item('Couve Molho')], itensDigitados: [escrito(), escrito({ nome: 'caqui' })] });
    await resolver(doItem(pedido, 'caqui').id, 'aceitar', { versao: 1 });
    const antes = await sql('select * from pedido_itens order by id');
    const acoes = [
      () => resolver(doItem(pedido, 'gilo').id, 'recusar', { versao: 2, motivo: 'x' }), () => pessoas.admin.chamar('post', `/precos/itens/${doItem(pedido, 'caqui').id}`, { valorCentavos: 100 }),
      () => pessoas.admin.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos['Couve Molho'], valorCentavos: 300 }] }),
    ];
    const res = await emFila(NOTA, acoes, (db) => db.query("update notas set status = 'confirmada'"));
    expect([...res.slice(0, 2).map(codigo), res[2].body.data.itensPreenchidos]).toEqual(['ITEM_FECHADO', 'ITEM_FECHADO', 0]);
    expect(await sql('select * from pedido_itens order by id')).toEqual(antes);
    await sql("update notas set status = 'aberta'");
  });

  test('dois admins: no mesmo item, um recebe ITEM_MUDOU; em itens diferentes, os dois valem', async () => {
    const pedido = await pedir(tomateEcouve());
    const [tomate, couve] = [doItem(pedido, 'Tomate'), doItem(pedido, 'Couve')];
    expect((await emFila(NOTA, [() => editar(tomate, { quantidade: 5 }), () => editar(tomate, { quantidade: 4 }), () => editar(couve, { quantidade: 2 })])).map(codigo)).toEqual(['ok', 'ITEM_MUDOU', 'ok']);
    const lancar = () => pessoas.admin.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos['Couve Molho'], valorCentavos: 300 }] });
    const atual = doItem(await ver(pedido), 'Couve');
    expect((await emFila(NOTA, [lancar, () => editar(atual, { precoCentavos: 500 })])).map(codigo)).toEqual(['ok', 'ITEM_MUDOU']);
  });

  test('edição e alteração do cliente, nas duas ordens', async () => {
    const pedido = await pedir(tomateEcouve());
    const tomate = doItem(pedido, 'Tomate');
    expect((await emFila(NOTA, [() => editar(tomate, { quantidade: 5 }), () => alterar(pedido, { Tomate: 20 })])).map(codigo)).toEqual(['ok', 'PEDIDO_MUDOU']);
    const atual = await ver(pedido);
    expect((await emFila(NOTA, [() => alterar(atual, { Tomate: null }), () => editar(doItem(atual, 'Tomate'), { quantidade: 6 })])).map(codigo)).toEqual(['ok', 'ITEM_MUDOU']);
  });

  test('90 ações misturadas: sem travamento, e a corrente de cada item fecha', async () => {
    const erros = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const pedidos = [];
      for (let i = 0; i < 3; i += 1) pedidos.push(await pedir({ ...tomateEcouve(), itensDigitados: [escrito()] }));
      const id = await notaDe(pedidos[0]);
      // O Tomate dos dois primeiros já foi editado, e nunca mais sai. O do terceiro o cliente ainda pode tirar de vez.
      const editados = pedidos.slice(0, 2).map((pedido) => doItem(pedido, 'Tomate'));
      for (const tomate of editados) expect(codigo(await editar(tomate, { quantidade: 5 }))).toBe('ok');
      const qual = (i) => pedidos[i % pedidos.length];
      const acoes = [
        async (i) => {
          const atual = await ver(qual(i));
          const alvo = atual.itens[i % atual.itens.length];
          return editar(alvo, { quantidade: (i * 7) % 11, ...(i % 2 && { precoCentavos: 100 + i }) });
        },
        async (i) => {
          const atual = await ver(qual(i));
          const menos = Object.fromEntries(atual.itens.map((x) => [x.nome, i % 5 === 0 && x.nome === 'Tomate' ? null : Math.max(1, x.quantidade - 1)]));
          return alterar(atual, menos);
        },
        () => confirmar(id),
        () => agir(id, 'reabrir'),
        () => pessoas.admin.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos['Couve Molho'], valorCentavos: 300 }] }),
        async (i) => resolver(doItem(pedidos[i % 3], 'gilo').id, 'aceitar', { versao: (await ver(qual(i))).versao }),
      ];
      const res = await Promise.all(Array.from({ length: 90 }, (_, i) => acoes[i % acoes.length](Math.floor(i / acoes.length) + (i % 3))));
      expect(erros.mock.calls.map(String)).toEqual([]);
      const previstos = ['ok', 'SEM_MUDANCA', 'ITEM_MUDOU', 'ITEM_AGUARDANDO', 'ITEM_RESOLVIDO', 'ITEM_FECHADO', 'ITEM_AJUSTADO', 'ITEM_NAO_ENCONTRADO', 'PEDIDO_MUDOU', 'PEDIDO_FECHADO', 'PEDIDO_VAZIO', 'PRECO_OBRIGATORIO', 'PRECO_MUDOU', 'NOTA_SEM_ITENS', 'NOTA_MUDOU', 'NOTA_COM_PENDENCIA'];
      expect([...new Set(res.map(codigo))].filter((c) => !previstos.includes(c))).toEqual([]);
      expect(res.filter((r) => codigo(r) === 'ok').length).toBeGreaterThan(5);
      // Nenhum item editado some, nem o que ninguém tira.
      const ficam = [...editados, ...pedidos.map((pedido) => doItem(pedido, 'gilo'))].map((x) => x.id);
      expect(await sql('select 1 from pedido_itens where id = any($1::uuid[])', [ficam])).toHaveLength(5);
    } finally {
      erros.mockRestore();
    }
  });
});
