// Critérios 21 a 24 da fatia 0.2: nota única, situação do pagamento, estorno e resumo financeiro, com os valores.
const { randomUUID } = require('crypto');
const { criarBanco } = require('./bancoTemporario');
const { escrever, lerComo } = require('../src/config/transacao');

let banco;
let pool;
const id = {};

async function inserir(tabela, linha, db = pool) {
  const colunas = Object.keys(linha);
  const { rows } = await db.query(
    `insert into ${tabela} (${colunas.join(', ')}) values (${colunas.map((_, i) => `$${i + 1}`).join(', ')}) returning *`,
    Object.values(linha)
  );
  return rows[0];
}

beforeAll(async () => {
  banco = await criarBanco();
  pool = banco.pool;
  id.cliente = (await inserir('clientes', { nome: 'A', telefone: '1' })).id;
  id.outroCliente = (await inserir('clientes', { nome: 'B', telefone: '2' })).id;
  id.endereco = (await inserir('enderecos', { cliente_id: id.cliente, descricao: 'um' })).id;
  id.outroEndereco = (await inserir('enderecos', { cliente_id: id.cliente, descricao: 'dois' })).id;
  id.enderecoB = (await inserir('enderecos', { cliente_id: id.outroCliente, descricao: 'B' })).id;
  id.admin = (await inserir('perfis', { nome: 'Admin', telefone: '1', papel: 'admin' })).id;
  id.funcionario = (await inserir('perfis', { nome: 'Func', telefone: '2', papel: 'funcionario' })).id;
  id.usuario = (await inserir('perfis', { nome: 'Cliente', telefone: '3', papel: 'cliente', cliente_id: id.cliente })).id;
  id.unidade = (await pool.query("select id from unidades where nome = 'Kg'")).rows[0].id;
});
afterAll(() => banco?.apagar());

// Cada nota ganha um dia só dela, salvo quando o teste escolhe.
let proximoDia = 0;
const diaLivre = () => new Date(Date.UTC(2030, 0, (proximoDia += 1))).toISOString().slice(0, 10);
const novaNota = (campos = {}) => ({ cliente_id: id.cliente, endereco_id: id.endereco, data_entrega: diaLivre(), ...campos });
const entregue = () => ({ status: 'entregue', entregue_por: id.funcionario, entregue_em: new Date() });

// Item: [quantidade entregue, preço, situação].
async function criarNota({ itens = [], cancelados = [], ...campos } = {}) {
  const nota = await inserir('notas', novaNota(campos));
  for (const [status, lista] of [['enviado', itens], ['cancelado', cancelados]]) {
    if (lista.length === 0) continue;
    const pedido = await inserir('pedidos', { nota_id: nota.id, status, criado_por: id.usuario });
    for (const [qtd, preco, situacao = 'ok'] of lista) {
      await inserir('pedido_itens', {
        pedido_id: pedido.id, nome_digitado: 'Jiló', unidade_digitada_id: id.unidade, nome: 'Jiló', unidade: 'Kg', situacao,
        qtd_pedida: '5', qtd_entregue: qtd, preco_unitario: preco,
      });
    }
  }
  return nota.id;
}
async function pagar(valor, aplicacoes, recebidoEm = new Date()) {
  const pagamento = await inserir('pagamentos', {
    id: randomUUID(), cliente_id: id.cliente, valor, metodo: 'pix', recebido_por: id.funcionario, recebido_em: recebidoEm,
  });
  for (const [notaId, aplicado] of aplicacoes) await aplicar(pagamento.id, notaId, aplicado);
  return pagamento.id;
}
const aplicar = (pagamentoId, notaId, valor) =>
  inserir('pagamento_notas', { pagamento_id: pagamentoId, nota_id: notaId, valor_aplicado: valor, aplicado_por: id.funcionario });
const estornar = (pagamentoId, em = new Date()) =>
  escrever(pool, async (db) => {
    await db.query("update pagamentos set estornado_por = $2, estornado_em = $3, motivo_estorno = 'erro' where id = $1", [pagamentoId, id.admin, em]);
    await db.query(
      "update pagamento_notas set desfeita_por = $2, desfeita_em = $3, motivo_desfeita = 'erro' where pagamento_id = $1 and desfeita_em is null",
      [pagamentoId, id.admin, em]
    );
  });
const resumir = async (notaId) =>
  (await pool.query('select total, pago, saldo, pendencias, situacao_pagamento as situacao from notas_resumo where id = $1', [notaId])).rows[0];

describe('21: uma nota por cliente, endereço e dia', () => {
  test('dez pedidos ao mesmo tempo deixam uma nota só', async () => {
    const nota = novaNota();
    const resultados = await Promise.allSettled(Array.from({ length: 10 }, () => inserir('notas', nota)));
    const recusas = resultados.filter((r) => r.status === 'rejected').map((r) => [r.reason.code, r.reason.constraint]);
    expect(recusas).toEqual(Array(9).fill(['23505', 'nota_unica_do_dia']));
    expect((await pool.query('select 1 from notas where data_entrega = $1', [nota.data_entrega])).rowCount).toBe(1);
  });

  test.each([
    ['confirma', 'commit', 'rejected', 1],
    ['desiste', 'rollback', 'fulfilled', 1],
  ])('a segunda espera a primeira terminar: se a primeira %s, a segunda sai certa', async (_nome, fim, esperado, total) => {
    const nota = novaNota();
    const primeira = await pool.connect();
    const segunda = await pool.connect();
    try {
      await primeira.query('begin');
      await inserir('notas', nota, primeira);
      const { pid } = (await segunda.query('select pg_backend_pid() as pid')).rows[0];
      const espera = Promise.allSettled([inserir('notas', nota, segunda)]);
      const esperando = async () => (await pool.query("select wait_event_type as w from pg_stat_activity where pid = $1", [pid])).rows[0].w === 'Lock';
      const limite = Date.now() + 5000;
      while (!(await esperando())) {
        if (Date.now() > limite) throw new Error('A segunda nota não esperou a primeira.');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await primeira.query(fim);
      expect((await espera)[0].status).toBe(esperado);
    } finally {
      // Descarta as duas: em falha, a transação ainda estaria aberta.
      primeira.release(true);
      segunda.release(true);
    }
    expect((await pool.query('select 1 from notas where data_entrega = $1', [nota.data_entrega])).rowCount).toBe(total);
  });

  test.each([
    ['aberta', {}, false],
    ['confirmada', { status: 'confirmada' }, false],
    ['em_rota', { status: 'em_rota' }, true],
    ['entregue', null, true],
    ['cancelada', { status: 'cancelada', motivo_cancelamento: 'x' }, true],
  ])('com a primeira %s, a segunda é aceita ou não', async (_nome, campos, aceita) => {
    const nota = novaNota();
    await inserir('notas', { ...nota, ...(campos ?? entregue()) });
    const segunda = inserir('notas', nota);
    if (aceita) await expect(segunda).resolves.toMatchObject({ status: 'aberta', data_entrega: nota.data_entrega });
    else await expect(segunda).rejects.toMatchObject({ constraint: 'nota_unica_do_dia' });
  });

  test('outro endereço ou outro cliente no mesmo dia é outra nota', async () => {
    const nota = novaNota();
    await inserir('notas', nota);
    await inserir('notas', { ...nota, endereco_id: id.outroEndereco });
    await inserir('notas', { ...nota, cliente_id: id.outroCliente, endereco_id: id.enderecoB });
    // Endereço de outro cliente nunca entra na nota.
    await expect(inserir('notas', novaNota({ endereco_id: id.enderecoB }))).rejects.toMatchObject({ code: '23503' });
  });
});

describe('22: situação do pagamento e valores da nota', () => {
  const cancelada = { status: 'cancelada', motivo_cancelamento: 'desistiu' };
  test.each([
    ['item aguardando', { itens: [['2', '10.00'], ['1', null, 'aguardando']] }, [], ['20.00', '0', '20.00', '1', 'a_confirmar']],
    ['item sem preço', { itens: [['2', '10.00'], ['1', null]] }, [], ['20.00', '0', '20.00', '1', 'a_confirmar']],
    ['pendente', { itens: [['2.5', '10.10'], ['3', '4.00']] }, [], ['37.25', '0', '37.25', '0', 'pendente']],
    ['parcial', { itens: [['2', '50.00']] }, ['0.01'], ['100.00', '0.01', '99.99', '0', 'parcial']],
    ['parcial por um centavo', { itens: [['2', '50.00']] }, ['60.00', '39.99'], ['100.00', '99.99', '0.01', '0', 'parcial']],
    ['paga em duas vezes', { itens: [['2', '50.00']] }, ['60.00', '40.00'], ['100.00', '100.00', '0.00', '0', 'pago']],
    ['paga, mas com item sem preço', { itens: [['2', '50.00'], ['1', null]] }, ['100.00'], ['100.00', '100.00', '0.00', '1', 'a_confirmar']],
    ['cancelada', { ...cancelada, itens: [['2', '10.00']] }, [], ['20.00', '0', '20.00', '0', null]],
    ['cancelada com item aguardando', { ...cancelada, itens: [['1', null, 'aguardando']] }, [], ['0', '0', '0', '1', null]],
    ['só itens removidos', { itens: [['0', '10.00'], ['0', null], ['0', null, 'recusado']] }, [], ['0.00', '0', '0.00', '0', null]],
    ['item removido não conta', { itens: [['1', '10.00'], ['0', '99.00'], ['0', null]] }, [], ['10.00', '0', '10.00', '0', 'pendente']],
    ['pedido cancelado não conta', { itens: [['1', '10.00']], cancelados: [['4', '99.00'], ['1', null, 'aguardando']] }, [], ['10.00', '0', '10.00', '0', 'pendente']],
    ['só pedido cancelado', { cancelados: [['4', '99.00']] }, [], ['0', '0', '0', '0', null]],
    ['nota sem pedido', {}, [], ['0', '0', '0', '0', null]],
    // 0,335 vira 0,34 em cada item: soma 0,68, e não 0,67.
    ['centavos arredondados por item', { itens: [['0.335', '1.00'], ['0.335', '1.00']] }, [], ['0.68', '0', '0.68', '0', 'pendente']],
  ])('%s', async (_nome, nota, pagamentos, [total, pago, saldo, pendencias, situacao]) => {
    const notaId = await criarNota(nota);
    for (const valor of pagamentos) await pagar(valor, [[notaId, valor]]);
    expect(await resumir(notaId)).toEqual({ total, pago, saldo, pendencias, situacao });
  });

  test('um pagamento em várias notas aplica em cada uma só a sua parte', async () => {
    const [n1, n2] = [await criarNota({ itens: [['1', '30.00']] }), await criarNota({ itens: [['1', '50.00']] })];
    await pagar('90.00', [[n1, '30.00'], [n2, '20.00']]);
    expect(await resumir(n1)).toMatchObject({ pago: '30.00', saldo: '0.00', situacao: 'pago' });
    expect(await resumir(n2)).toMatchObject({ pago: '20.00', saldo: '30.00', situacao: 'parcial' });
  });
});

test('23: estorno devolve o saldo, mantém o registro e permite pagar de novo', async () => {
  const notaId = await criarNota({ ...entregue(), itens: [['4', '25.00']] });
  const errado = await pagar('100.00', [[notaId, '100.00']]);
  await pagar('10.00', []);
  expect(await resumir(notaId)).toMatchObject({ pago: '100.00', situacao: 'pago' });

  // Enquanto vale, a mesma aplicação não entra duas vezes.
  await expect(aplicar(errado, notaId, '1.00')).rejects.toMatchObject({ constraint: 'aplicacao_ativa' });
  await estornar(errado);
  expect(await resumir(notaId)).toMatchObject({ total: '100.00', pago: '0', saldo: '100.00', situacao: 'pendente' });

  await pagar('40.00', [[notaId, '40.00']]);
  expect(await resumir(notaId)).toMatchObject({ pago: '40.00', saldo: '60.00', situacao: 'parcial' });
  const { rows } = await pool.query(
    'select valor_aplicado as valor, desfeita_por, motivo_desfeita as motivo, desfeita_em is not null as desfeita from pagamento_notas where nota_id = $1 order by 1 desc',
    [notaId]
  );
  expect(rows).toEqual([
    { valor: '100.00', desfeita_por: id.admin, motivo: 'erro', desfeita: true },
    { valor: '40.00', desfeita_por: null, motivo: null, desfeita: false },
  ]);
  expect((await pool.query('select valor from pagamentos where id = $1', [errado])).rows).toEqual([{ valor: '100.00' }]);
});

describe('24: resumo financeiro', () => {
  // Cada teste usa um ano só dele.
  const resumo = async (inicio, fim) => {
    const { rows } = await lerComo(pool, id.admin, (db) => db.query('select * from resumo_financeiro($1, $2)', [inicio, fim]));
    expect(rows).toHaveLength(1);
    return Object.fromEntries(Object.entries(rows[0]).map(([campo, valor]) => [campo, Number(valor)]));
  };
  const ZERO = { vendido_notas: 0, vendido_pedra: 0, receitas_avulsas: 0, compras: 0, despesas: 0, resultado: 0, entrou: 0, saiu: 0, movimento_caixa: 0 };

  async function lancar(tipo, valor, data, pagoEm, extra = {}) {
    const { rows } = await pool.query('select id from categorias_financeiras where tipo = $1 limit 1', [tipo]);
    return inserir('lancamentos', {
      id: randomUUID(), tipo, categoria_id: rows[0].id, valor, data, pago_em: pagoEm, criado_por: id.admin,
      socio_id: tipo === 'retirada' ? id.admin : null, ...extra,
    });
  }
  const vender = (data, [pix, dinheiro, cartao]) =>
    inserir('vendas_pedra', { id: randomUUID(), data, valor_pix: pix, valor_dinheiro: dinheiro, valor_cartao: cartao, vendido_por: id.funcionario });
  const anular = (tabela, coluna, linhaId) =>
    pool.query(`update ${tabela} set ${coluna}_por = $2, ${coluna}_em = now(), motivo_anulacao = 'erro' where id = $1`, [linhaId, id.admin]);

  test('retirada reduz o caixa e não o resultado', async () => {
    await lancar('retirada', '150.00', '2001-03-10', '2001-03-10');
    expect(await resumo('2001-03-01', '2001-03-31')).toEqual({ ...ZERO, saiu: 150, movimento_caixa: -150 });
  });

  test('despesa não paga reduz o resultado; o caixa só muda no mês em que for paga', async () => {
    const { id: despesa } = await lancar('despesa', '300.50', '2002-03-10', null);
    const marco = { ...ZERO, despesas: 300.5, resultado: -300.5 };
    expect(await resumo('2002-03-01', '2002-03-31')).toEqual(marco);
    await pool.query("update lancamentos set pago_em = '2002-04-05', metodo = 'pix' where id = $1", [despesa]);
    expect(await resumo('2002-03-01', '2002-03-31')).toEqual(marco);
    expect(await resumo('2002-04-01', '2002-04-30')).toEqual({ ...ZERO, saiu: 300.5, movimento_caixa: -300.5 });
  });

  test('venda na pedra entra nos dois e, anulada, sai dos dois', async () => {
    await vender('2003-03-10', ['10.00', '20.00', '30.00']);
    const errada = await vender('2003-03-11', ['0', '70.00', '0']);
    expect(errada.valor_total).toBe('70.00');
    const com = (v) => ({ ...ZERO, vendido_pedra: v, resultado: v, entrou: v, movimento_caixa: v });
    expect(await resumo('2003-03-01', '2003-03-31')).toEqual(com(130));
    await anular('vendas_pedra', 'anulada', errada.id);
    expect(await resumo('2003-03-01', '2003-03-31')).toEqual(com(60));
  });

  test('estorno em outro mês sai do caixa no mês dele, sem mudar o mês original', async () => {
    const notaId = await criarNota({ ...entregue(), data_entrega: '2004-03-10', itens: [['5', '100.00']] });
    // 23h30 de 31/03 em São Paulo já é abril em UTC: conta em março.
    const pagamento = await pagar('500.00', [[notaId, '500.00']], '2004-03-31T23:30:00-03:00');
    const marco = { ...ZERO, vendido_notas: 500, resultado: 500, entrou: 500, movimento_caixa: 500 };
    expect(await resumo('2004-03-01', '2004-03-31')).toEqual(marco);
    expect(await resumo('2004-04-01', '2004-04-30')).toEqual(ZERO);
    await estornar(pagamento, '2004-04-05T10:00:00-03:00');
    expect(await resumo('2004-03-01', '2004-03-31')).toEqual(marco);
    expect(await resumo('2004-04-01', '2004-04-30')).toEqual({ ...ZERO, saiu: 500, movimento_caixa: -500 });
  });

  test('o mês completo soma só o que vale, nos limites do período', async () => {
    const dia = (d) => `2005-03-${d}`;
    // Só a nota entregue é venda. Pedido cancelado e item removido não somam.
    await criarNota({ ...entregue(), data_entrega: dia('01'), itens: [['2', '100.00'], ['0', '50.00']], cancelados: [['1', '999.00']] });
    await criarNota({ ...entregue(), data_entrega: '2005-02-28', itens: [['1', '7000.00']] });
    await criarNota({ status: 'em_rota', data_entrega: dia('10'), itens: [['1', '8000.00']] });
    await criarNota({ status: 'cancelada', motivo_cancelamento: 'x', data_entrega: dia('11'), itens: [['1', '9000.00']] });
    await pagar('80.00', [], '2005-03-15T12:00:00Z');
    await vender(dia('31'), ['25.00', '0', '0']);
    await vender('2005-04-01', ['6000.00', '0', '0']);
    await lancar('receita_avulsa', '60.00', dia('20'), dia('20'));
    await lancar('receita_avulsa', '15.00', dia('31'), '2005-04-02');
    await lancar('despesa', '45.00', dia('05'), dia('06'));
    await lancar('despesa', '12.00', '2005-02-27', dia('01'));
    await lancar('retirada', '30.00', dia('07'), dia('07'));
    const errado = await lancar('despesa', '5000.00', dia('08'), dia('08'));
    await anular('lancamentos', 'anulado', errado.id);
    expect(await resumo(dia('01'), dia('31'))).toEqual({
      vendido_notas: 200, vendido_pedra: 25, receitas_avulsas: 75, compras: 0, despesas: 45, resultado: 255,
      entrou: 165, saiu: 87, movimento_caixa: 78,
    });
  });

  test('sem nenhum dado, devolve uma linha com zeros', async () => {
    expect(await resumo('1990-01-01', '1990-01-31')).toEqual(ZERO);
  });
});

describe('o banco recusa registro incompleto', () => {
  const venda = () => ({ id: randomUUID(), data: '2030-01-01', vendido_por: id.funcionario });
  const pagamento = () => ({ id: randomUUID(), cliente_id: id.cliente, valor: '1.00', metodo: 'pix', recebido_por: id.funcionario });
  test.each([
    ['entrega sem autor', 'notas', () => novaNota({ status: 'entregue' })],
    ['cancelamento sem motivo', 'notas', () => novaNota({ status: 'cancelada' })],
    ['estorno sem motivo', 'pagamentos', () => ({ ...pagamento(), estornado_em: new Date(), estornado_por: id.admin })],
    ['pagamento de valor zero', 'pagamentos', () => ({ ...pagamento(), valor: '0' })],
    ['venda na pedra sem valor', 'vendas_pedra', venda],
    ['venda anulada sem motivo', 'vendas_pedra', () => ({ ...venda(), valor_pix: '1.00', anulada_em: new Date(), anulada_por: id.admin })],
    ['perfil de cliente sem cliente', 'perfis', () => ({ nome: 'x', telefone: randomUUID(), papel: 'cliente' })],
    ['funcionário ligado a um cliente', 'perfis', () => ({ nome: 'x', telefone: randomUUID(), papel: 'funcionario', cliente_id: id.cliente })],
  ])('%s', async (_nome, tabela, linha) => {
    await expect(inserir(tabela, linha())).rejects.toMatchObject({ code: '23514' });
  });

  test('edição da nota com observação em branco', async () => {
    const notaId = await criarNota({ itens: [['1', '1.00']] });
    const item = (await pool.query('select i.id from pedido_itens i join pedidos p on p.id = i.pedido_id where p.nota_id = $1', [notaId])).rows[0].id;
    const edicao = { nota_id: notaId, pedido_item_id: item, qtd_antes: '1', qtd_depois: '2', editado_por: id.admin };
    await expect(inserir('nota_edicoes', { ...edicao, motivo: '  ' })).rejects.toMatchObject({ code: '23514' });
    await expect(inserir('nota_edicoes', edicao)).rejects.toMatchObject({ code: '23502' });
  });
});
