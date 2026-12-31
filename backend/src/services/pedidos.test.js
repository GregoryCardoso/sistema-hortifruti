// Pedido e nota única pela API, com banco de verdade: uma nota só, envio repetido, horário, preço, quantidade e posse.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { lerComo } = require('../config/transacao');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const AMANHA = '2026-12-28';
const relogio = { agora: INICIO };
let banco;
let sistema;
let adminId;
const pessoas = {};
const ids = {};
const lojas = {};
const enderecos = {};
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
    ids[quem] = await sistema.idDe(telefone);
    if (quem === 'A') {
      pessoas.A2 = await sistema.dentro({ ...dados, nome: 'A2', telefone: '10900000013' });
      ids.A2 = await sistema.idDe('10900000013');
    }
    for (const rua of ['Rua 1', 'Rua 2']) {
      enderecos[`${quem} ${rua}`] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], rua]))[0].id;
    }
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql(`
    truncate produtos, notas cascade;
    update configuracoes set limite_dias_antes = 1, limite_hora = '18:00';
    update enderecos set ativo = true; update unidades set ativo = true`);
  for (const [nome, unidade, preco, conteudo] of [
    ['Tomate', 'Caixa', '75.00', '20 kg'], ['Tomate', 'Kg', '4.50'], ['Alface', 'Molho', '3.00'], ['Rúcula', 'Molho', null],
  ]) {
    await sql('insert into produtos (nome) values ($1) on conflict do nothing', [nome]);
    const [{ id }] = await sql(
      `insert into produto_unidades (produto_id, unidade_id, conteudo)
       select p.id, u.id, $3 from produtos p, unidades u where p.nome = $1 and u.nome = $2 returning id`,
      [nome, unidade, conteudo]
    );
    vinculos[`${nome} ${unidade}`] = id;
    if (preco) await precificar(`${nome} ${unidade}`, preco);
  }
});

const precificar = (qual, valor, { loja = null, em = relogio.agora - 1000 } = {}) =>
  sql('insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por) values ($1, $2, $3, $4, $5)', [
    vinculos[qual], loja, valor, new Date(em), adminId,
  ]);
const item = (qual, quantidade, precoCentavos) => ({ produtoUnidadeId: vinculos[qual], quantidade, ...(precoCentavos !== undefined && { precoCentavos }) });
const corpo = (dados) => ({
  id: randomUUID(), dataEntrega: AMANHA, enderecoId: enderecos['A Rua 1'], itens: [item('Tomate Caixa', 2, 7500)], ...dados,
});
const enviar = (dados, quem = 'A') => pessoas[quem].chamar('post', '/pedidos', dados);
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const mensagemDe = ({ body }) => body.error?.message;
async function pedir(dados, quem) {
  const res = await enviar(corpo(dados), quem);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data.pedido;
}
const contar = async () =>
  (await sql('select (select count(*)::int from notas) as notas, (select count(*)::int from pedidos) as pedidos, (select count(*)::int from pedido_itens) as itens, (select count(*)::int from nota_historico) as historico'))[0];
// O que todo item do catálogo traz a mais: nada escrito à mão.
const DO_CATALOGO = { situacao: 'ok', nomeDigitado: null, observacao: null, motivoDaRecusa: null, editado: false, mudancas: [] };
const NADA = { notas: 0, pedidos: 0, itens: 0, historico: 0 };
const mudarNota = (status) =>
  sql(
    `update notas set status = $1::status_nota, motivo_cancelamento = case when $1 = 'cancelada' then 'x' end,
            entregue_por = case when $1 = 'entregue' then $2::uuid end, entregue_em = case when $1 = 'entregue' then now() end`,
    [status, adminId]
  );
async function esperarFila(quantos) {
  const limite = Date.now() + 5000;
  while (Date.now() < limite) {
    const presos = await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
    if (presos.length >= quantos) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantos} à fila.`);
}
// Segura as linhas de `trava` enquanto os envios chegam, faz `durante` e solta.
async function comFila(trava, enviosNaFila, durante) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query(trava);
    const envios = enviosNaFila();
    await esperarFila(1);
    if (durante) await db.query(durante);
    await db.query('commit');
    return await envios;
  } finally {
    db.release(true);
  }
}

describe('envio', () => {
  test('grava o que vem da sessão e do banco, e responde só o que a tela mostra', async () => {
    const pedido = await pedir({
      observacao: '  Sem  folha murcha ', itens: [item('Tomate Kg', 2.5, 450), item('Rúcula Molho', 3), item('Tomate Caixa', 2, 7500)],
    });
    expect(pedido).toEqual({
      id: expect.any(String), criadoEm: '2026-12-27T18:00:00.000Z', dataEntrega: AMANHA, endereco: 'Rua 1', notaNumero: expect.any(Number), situacao: 'aberta', pelaEquipe: false,
      quantosItens: 3, totalCentavos: 16125, itensSemPreco: 1, observacao: 'Sem folha murcha', versao: 1, outrosPedidos: [],
      podeAlterar: true, alterarAte: '2026-12-27T21:00:00.000Z', motivoCancelamento: null, dataMudou: null, entregueEm: null, fotos: [], notaId: null,
      itens: [
        { id: expect.any(String), produtoUnidadeId: vinculos['Rúcula Molho'], nome: 'Rúcula', unidade: 'Molho', conteudo: null, aceitaFracao: false, quantidadePedida: 3, quantidade: 3, precoCentavos: null, subtotalCentavos: null, ...DO_CATALOGO },
        { id: expect.any(String), produtoUnidadeId: vinculos['Tomate Caixa'], nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', aceitaFracao: false, quantidadePedida: 2, quantidade: 2, precoCentavos: 7500, subtotalCentavos: 15000, ...DO_CATALOGO },
        { id: expect.any(String), produtoUnidadeId: vinculos['Tomate Kg'], nome: 'Tomate', unidade: 'Kg', conteudo: null, aceitaFracao: true, quantidadePedida: 2.5, quantidade: 2.5, precoCentavos: 450, subtotalCentavos: 1125, ...DO_CATALOGO },
      ],
    });
    expect(await sql('select n.cliente_id, n.status, p.criado_por, p.criado_em, h.status_antes, h.status_depois, h.feito_por, h.automatico from notas n join pedidos p on p.nota_id = n.id join nota_historico h on h.nota_id = n.id')).toEqual([
      { cliente_id: lojas.A, status: 'aberta', criado_por: ids.A, criado_em: new Date(INICIO), status_antes: null, status_depois: 'aberta', feito_por: ids.A, automatico: false },
    ]);
    expect((await sql('select 1 from pedido_itens where qtd_pedida <> qtd_entregue')).length).toBe(0);
    const lido = await pessoas.A.chamar('get', `/pedidos/${pedido.id}`);
    expect(lido.body.data.pedido).toEqual(pedido);
  });

  test('recusa corpo errado sem gravar nada', async () => {
    const casos = [
      [{ clienteId: lojas.B }, 'CAMPO_DESCONHECIDO', undefined], [{ criadoPor: ids.B }, 'CAMPO_DESCONHECIDO', undefined],
      [{ status: 'x' }, 'CAMPO_DESCONHECIDO', undefined], [{ total: 1 }, 'CAMPO_DESCONHECIDO', undefined],
      [{ itens: [{ ...item('Tomate Kg', 1), nome: 'x' }] }, 'CAMPO_DESCONHECIDO', 'itens'],
      [{ id: 'x' }, 'CAMPO_INVALIDO', 'id'], [{ enderecoId: 'x' }, 'CAMPO_INVALIDO', 'enderecoId'],
      [{ dataEntrega: '2026-02-30' }, 'CAMPO_INVALIDO', 'dataEntrega'], [{ dataEntrega: 'amanhã' }, 'CAMPO_INVALIDO', 'dataEntrega'],
      [{ observacao: 'a'.repeat(201) }, 'TEXTO_LONGO', 'observacao'],
      [{ itens: [] }, 'PEDIDO_VAZIO', 'itens'], [{ itens: Array.from({ length: 301 }, () => ({ produtoUnidadeId: randomUUID(), quantidade: 1 })) }, 'CAMPO_INVALIDO', 'itens'],
      [{ itens: [item('Tomate Kg', 1, 450), { ...item('Tomate Kg', 1, 450), produtoUnidadeId: vinculos['Tomate Kg'].toUpperCase() }] }, 'ITEM_REPETIDO', 'itens'],
      [{ itens: [{ produtoUnidadeId: randomUUID(), quantidade: 1 }] }, 'CAMPO_INVALIDO', 'itens'],
      ...[0, -1, 1.2345, '2', null, 100000].map((q) => [{ itens: [item('Tomate Kg', q, 450)] }, 'CAMPO_INVALIDO', 'itens']),
    ];
    for (const [dados, code, field] of casos) expect([dados, ...erroDe(await enviar(corpo(dados)))]).toEqual([dados, 400, code, field]);
    expect(await contar()).toEqual(NADA);
  });

  test('endereço, produto, preço e quantidade recusados com o motivo, sem deixar nota vazia', async () => {
    const recusa = async (dados, ...esperado) => {
      const res = await enviar(corpo(dados));
      expect([...erroDe(res), mensagemDe(res)]).toEqual(esperado);
      expect(await contar()).toEqual(NADA);
    };
    for (const enderecoId of [enderecos['B Rua 1'], randomUUID()]) {
      await recusa({ enderecoId }, 404, 'ENDERECO_NAO_ENCONTRADO', 'enderecoId', 'Endereço não encontrado.');
    }
    await sql('update enderecos set ativo = false where id = $1', [enderecos['A Rua 2']]);
    await recusa({ enderecoId: enderecos['A Rua 2'] }, 409, 'ENDERECO_INATIVO', 'enderecoId', 'Este endereço não está mais disponível. Escolha outro.');

    const todos = [item('Tomate Caixa', 1, 7500), item('Tomate Kg', 1, 450), item('Alface Molho', 1, 300), item('Rúcula Molho', 1)];
    await sql("update produtos set disponivel = false where nome = 'Tomate'");
    await recusa({ itens: todos }, 409, 'PRODUTO_INDISPONIVEL', 'itens', 'Tomate não está disponível agora. Tire do pedido para enviar.');
    await sql("update produtos set ativo = false where nome = 'Alface'");
    await recusa({ itens: todos }, 409, 'PRODUTO_INDISPONIVEL', 'itens', 'Alface e Tomate não estão disponíveis agora. Tire do pedido para enviar.');
    await sql('update produto_unidades set ativo = false where id = $1', [vinculos['Rúcula Molho']]);
    await recusa({ itens: todos }, 409, 'PRODUTO_INDISPONIVEL', 'itens', 'Alface, Rúcula e mais 1 produto não estão disponíveis agora. Tire do pedido para enviar.');
    await sql('update produtos set disponivel = true, ativo = true; update produto_unidades set ativo = true');

    await recusa({ itens: [item('Tomate Caixa', 2.5, 7500), item('Tomate Kg', 0.125, 450)] }, 400, 'QUANTIDADE_INTEIRA', 'itens', 'Use número inteiro em: Tomate (Caixa).');
    await recusa({ itens: [item('Tomate Caixa', 1, 7400), item('Tomate Kg', 1)] }, 409, 'PRECO_MUDOU', 'itens', 'O preço mudou: Tomate. Confira o valor e envie de novo.');
    await recusa({ itens: [item('Rúcula Molho', 1, 100)] }, 409, 'PRECO_MUDOU', 'itens', 'O preço mudou: Rúcula. Confira o valor e envie de novo.');
  });

  test('RN57: a regra segue a marca, e não o nome', async () => {
    await sql("update unidades set nome = 'Quilo' where nome = 'Kg'");
    try {
      const pedido = await pedir({ itens: [item('Tomate Kg', 0.125, 450)] });
      expect(pedido.itens[0]).toMatchObject({ unidade: 'Quilo', quantidade: 0.125, subtotalCentavos: 56 });
    } finally {
      await sql("update unidades set nome = 'Kg' where nome = 'Quilo'");
    }
  });

  test('o preço do cliente vale mais, o do outro nunca entra, e o do futuro ainda não vale', async () => {
    await precificar('Tomate Caixa', '70.00', { loja: lojas.A, em: INICIO - 9e8 });
    await precificar('Tomate Caixa', '1.00', { loja: lojas.B });
    await precificar('Tomate Caixa', '99.00', { em: INICIO + 1 });
    expect(erroDe(await enviar(corpo()))).toEqual([409, 'PRECO_MUDOU', 'itens']);
    expect((await pedir({ itens: [item('Tomate Caixa', 1, 7000)] })).totalCentavos).toBe(7000);
  });

  test('total arredondado por item, igual a notas_resumo; mudar o cadastro depois não altera o pedido', async () => {
    await precificar('Tomate Kg', '3.00', { em: INICIO - 500 });
    await precificar('Alface Molho', '0.99', { em: INICIO - 500 });
    const pedido = await pedir({ itens: [item('Tomate Kg', 0.125, 300), item('Alface Molho', 7, 99), item('Rúcula Molho', 1)] });
    expect(pedido.totalCentavos).toBe(38 + 693);
    expect(await sql('select total, pendencias from notas_resumo')).toEqual([{ total: '7.31', pendencias: '1' }]);
    await sql("update produtos set nome = nome || ' novo'; update produto_unidades set conteudo = 'outro'");
    await precificar('Tomate Kg', '9.00', { em: INICIO });
    expect((await pessoas.A.chamar('get', `/pedidos/${pedido.id}`)).body.data.pedido).toEqual(pedido);
  });
});

describe('horário limite', () => {
  const em = (iso) => (relogio.agora = Date.parse(iso));
  const tentar = async (dataEntrega) => {
    const res = await enviar(corpo({ dataEntrega }));
    return res.status === 201 ? 'ok' : res.body.error.code;
  };
  test('vale até o segundo anterior, no fuso de São Paulo, também na virada do ano', async () => {
    em('2026-12-27T17:59:59.999-03:00');
    expect(await tentar(AMANHA)).toBe('ok');
    em('2026-12-27T18:00:00-03:00');
    const res = await enviar(corpo());
    expect([...erroDe(res), mensagemDe(res)]).toEqual([409, 'HORARIO_LIMITE', 'dataEntrega', 'O horário para pedir para 28/12 acabou. Escolha outra data.']);
    expect(await tentar('2020-01-01')).toBe('HORARIO_LIMITE');
    expect(await tentar('0001-01-01')).toBe('HORARIO_LIMITE');
    em('2026-12-31T17:59:59-03:00');
    expect(await tentar('2027-01-01')).toBe('ok');
    // Já é dia 1 em UTC, e ainda é 31 em São Paulo.
    em('2026-12-31T21:30:00-03:00');
    expect([await tentar('2027-01-01'), await tentar('2027-01-02'), await tentar('2027-01-14'), await tentar('2027-01-15')]).toEqual(['HORARIO_LIMITE', 'ok', 'ok', 'DATA_INVALIDA']);
  });

  test('segue `configuracoes`, e as opções oferecem exatamente o que o envio aceita', async () => {
    for (const [dias, hora, primeira] of [[0, '18:00', '2026-12-27'], [0, '15:00', '2026-12-28'], [1, '18:00', '2026-12-28'], [2, '18:00', '2026-12-29'], [2, '09:00', '2026-12-30']]) {
      await sql('update configuracoes set limite_dias_antes = $1, limite_hora = $2', [dias, hora]);
      const { datas } = (await pessoas.A.chamar('get', '/opcoes-de-entrega')).body.data;
      expect([dias, hora, datas[0].data, datas.at(-1).data]).toEqual([dias, hora, primeira, '2027-01-10']);
      const aceitas = [];
      for (let i = 0; i <= 15; i += 1) {
        const dia = new Date(Date.UTC(2026, 11, 27 + i)).toISOString().slice(0, 10);
        if ((await tentar(dia)) === 'ok') aceitas.push(dia);
      }
      expect(aceitas).toEqual(datas.map((d) => d.data));
    }
    const res = await enviar(corpo({ dataEntrega: '2027-01-11' }));
    expect([...erroDe(res), mensagemDe(res)]).toEqual([400, 'DATA_INVALIDA', 'dataEntrega', 'Escolha uma data até 10/01.']);
  });

  test('opções: até quando pedir e só os endereços ativos do próprio cliente, em ordem', async () => {
    await sql('update enderecos set ativo = false where id = $1', [enderecos['A Rua 1']]);
    const { datas, enderecos: lista } = (await pessoas.A.chamar('get', '/opcoes-de-entrega')).body.data;
    expect(datas[0]).toEqual({ data: AMANHA, pedirAte: '2026-12-27T21:00:00.000Z' });
    expect(lista).toEqual([{ id: enderecos['A Rua 2'], descricao: 'Rua 2', referencia: null }]);
  });

  test('quem chegou às 17:59:59 e esperou a vez não perde o horário', async () => {
    em('2026-12-27T17:59:59-03:00');
    const res = await comFila(`select 1 from enderecos where id = '${enderecos['A Rua 1']}' for update`, () => {
      const envio = enviar(corpo()).then((r) => r);
      return envio;
    }).finally(() => em('2026-12-27T18:05:00-03:00'));
    expect(res.status).toBe(201);
  });
});

describe('RN01 e RN02: nota única', () => {
  test('cinco seguidos dão uma nota; outra data, outro endereço e outro cliente, outra', async () => {
    const numeros = [];
    for (let i = 0; i < 5; i += 1) numeros.push((await pedir()).notaNumero);
    expect(new Set(numeros).size).toBe(1);
    expect(await contar()).toEqual({ notas: 1, pedidos: 5, itens: 5, historico: 1 });
    await pedir({ dataEntrega: '2026-12-29' });
    await pedir({ enderecoId: enderecos['A Rua 2'] });
    await pedir({ enderecoId: enderecos['B Rua 1'] }, 'B');
    expect((await contar()).notas).toBe(4);
  });

  test('vinte simultâneos, de duas pessoas do cliente, dão uma nota e uma linha de criação', async () => {
    const res = await Promise.all(Array.from({ length: 20 }, (_, i) => enviar(corpo(), i % 2 ? 'A' : 'A2')));
    expect(res.map((r) => r.status)).toEqual(Array(20).fill(201));
    expect(await contar()).toEqual({ notas: 1, pedidos: 20, itens: 20, historico: 1 });
    const { outrosPedidos } = (await pessoas.A.chamar('get', `/pedidos/${res[0].body.data.pedido.id}`)).body.data.pedido;
    expect(outrosPedidos).toHaveLength(19);
  });

  test.each(['confirmada', 'em_rota', 'entregue'])('nota %s recusa a data, também se mudar durante a espera', async (status) => {
    await pedir();
    await mudarNota(status);
    const res = await enviar(corpo());
    expect([...erroDe(res), mensagemDe(res)]).toEqual([409, 'NOTA_FECHADA', 'dataEntrega', 'A entrega de 28/12 neste endereço já foi fechada. Escolha outra data.']);
    await mudarNota('aberta');
    const entrega = status === 'entregue' ? `, entregue_por = '${adminId}', entregue_em = now()` : '';
    const presos = await comFila('select 1 from notas for update', () => Promise.all([enviar(corpo()), enviar(corpo())]), `update notas set status = '${status}'${entrega}`);
    expect(presos.map(erroDe)).toEqual(Array(2).fill([409, 'NOTA_FECHADA', 'dataEntrega']));
    expect(await contar()).toEqual({ notas: 1, pedidos: 1, itens: 1, historico: 1 });
  });

  test('só cancelada: nota nova, também se for cancelada durante a espera; em rota e outra aberta: entra na aberta', async () => {
    const { notaNumero: primeira } = await pedir();
    await mudarNota('cancelada');
    const { notaNumero: segunda } = await pedir();
    expect(segunda).not.toBe(primeira);
    const [{ status, body }] = await comFila(
      'select 1 from notas for update', () => Promise.all([enviar(corpo())]), "update notas set status = 'cancelada', motivo_cancelamento = 'x'"
    );
    expect([status, [primeira, segunda].includes(body.data.pedido.notaNumero)]).toEqual([201, false]);
    expect(await sql('select status, count(*)::int as n from notas group by 1 order by 1')).toEqual([{ status: 'aberta', n: 1 }, { status: 'cancelada', n: 2 }]);

    await sql("update notas set status = 'em_rota' where status = 'aberta'");
    const [{ numero }] = await sql('insert into notas (cliente_id, endereco_id, data_entrega) values ($1, $2, $3) returning numero::int', [lojas.A, enderecos['A Rua 1'], AMANHA]);
    expect((await pedir()).notaNumero).toBe(numero);
  });
});

describe('mesmo id', () => {
  test('dez ao mesmo tempo: um 201 e nove 200 com o mesmo conteúdo', async () => {
    const dados = corpo();
    const res = await Promise.all(Array.from({ length: 10 }, () => enviar(dados)));
    expect(res.map((r) => r.status).sort()).toEqual([...Array(9).fill(200), 201]);
    expect(res.every((r) => r.body.data.repetido === (r.status === 200))).toBe(true);
    expect(new Set(res.map((r) => JSON.stringify(r.body.data.pedido))).size).toBe(1);
    expect(await contar()).toEqual({ notas: 1, pedidos: 1, itens: 1, historico: 1 });
  });

  test('em endereços diferentes, e de pessoas diferentes, ao mesmo tempo: um pedido e nenhuma nota vazia', async () => {
    for (let vez = 0; vez < 5; vez += 1) {
      await sql('truncate notas cascade');
      const dados = corpo();
      const outro = { ...dados, enderecoId: enderecos['A Rua 2'] };
      const res = await Promise.all([enviar(dados), enviar(outro), enviar(dados), enviar(outro)]);
      expect(res.map((r) => r.status).sort()).toEqual([200, 200, 200, 201]);
      expect(await contar()).toEqual({ notas: 1, pedidos: 1, itens: 1, historico: 1 });
      const disputado = corpo();
      const dois = await Promise.all([enviar(disputado), enviar({ ...disputado, enderecoId: enderecos['B Rua 1'] }, 'B')]);
      expect(dois.map((r) => r.body.error?.code ?? 'ok').sort()).toEqual(['ID_JA_USADO', 'ok']);
      expect(await contar()).toMatchObject({ pedidos: 2, itens: 2 });
      expect(await sql('select 1 from notas n where not exists (select 1 from pedidos p where p.nota_id = n.id)')).toEqual([]);
    }
  });

  test('reenvio devolve o gravado, sem conferir mais nada nem gravar o conteúdo novo', async () => {
    const dados = corpo();
    const gravado = (await enviar(dados)).body.data.pedido;
    relogio.agora += 5 * 24 * 60 * 60 * 1000;
    await sql('update produtos set disponivel = false; update enderecos set ativo = false');
    await precificar('Tomate Caixa', '99.00', { em: INICIO });
    await mudarNota('confirmada');
    for (const mudanca of [{}, { itens: [item('Tomate Caixa', 9.5, 1)], observacao: 'outra' }, { enderecoId: randomUUID() }, { enderecoId: enderecos['B Rua 1'] }, { id: dados.id.toUpperCase() }]) {
      const res = await enviar({ ...dados, ...mudanca });
      expect([res.status, res.body.data]).toEqual([200, { pedido: { ...gravado, situacao: 'confirmada', podeAlterar: false }, repetido: true }]);
    }
    expect((await contar()).pedidos).toBe(1);
  });

  test('de outra pessoa, do mesmo cliente ou não: recusa sem mostrar nem mudar nada', async () => {
    const dados = corpo({ observacao: 'segredo de A' });
    await enviar(dados);
    const antes = await sql('select * from pedidos join pedido_itens i on i.pedido_id = pedidos.id');
    for (const [quem, enderecoId] of [['A2', dados.enderecoId], ['B', enderecos['B Rua 1']], ['B', dados.enderecoId]]) {
      const res = await enviar({ ...dados, enderecoId }, quem);
      expect(res.body).toEqual({ success: false, error: { code: 'ID_JA_USADO', message: 'Não foi possível enviar. Tente de novo.' } });
      expect(res.status).toBe(409);
    }
    expect(await sql('select * from pedidos join pedido_itens i on i.pedido_id = pedidos.id')).toEqual(antes);
    expect((await contar()).notas).toBe(1);
  });
});

describe('quem vê', () => {
  test('a loja toda vê o pedido; outra loja, não; a lista traz os 50 mais novos', async () => {
    const deA = await pedir();
    const deB = await pedir({ enderecoId: enderecos['B Rua 1'] }, 'B');
    expect((await pessoas.A2.chamar('get', `/pedidos/${deA.id}`)).status).toBe(200);
    for (const id of [deB.id, randomUUID(), 'x']) {
      const res = await pessoas.A.chamar('get', `/pedidos/${id}`);
      expect([...erroDe(res), mensagemDe(res)]).toEqual([404, 'PEDIDO_NAO_ENCONTRADO', undefined, 'Pedido não encontrado.']);
    }
    for (let i = 1; i <= 50; i += 1) {
      relogio.agora = INICIO + i * 1000;
      await pedir({ observacao: `n${i}` });
    }
    const { pedidos } = (await pessoas.A.chamar('get', '/pedidos')).body.data;
    expect(pedidos).toHaveLength(50);
    expect([pedidos[0].criadoEm, pedidos[49].criadoEm]).toEqual(['2026-12-27T18:00:50.000Z', '2026-12-27T18:00:01.000Z']);
    expect(pedidos[0]).toEqual({
      id: expect.any(String), criadoEm: expect.any(String), dataEntrega: AMANHA, endereco: 'Rua 1', notaNumero: deA.notaNumero, situacao: 'aberta', pelaEquipe: false,
      quantosItens: 1, totalCentavos: 15000, itensSemPreco: 0,
    });
    expect((await pessoas.B.chamar('get', '/pedidos')).body.data.pedidos.map((p) => p.id)).toEqual([deB.id]);
  });

  test('cancelado o pedido ou a nota, a situação é cancelado, e ele sai dos outros da entrega', async () => {
    const [um, dois] = [await pedir(), await pedir()];
    const ver = async ({ id }) => (await pessoas.A.chamar('get', `/pedidos/${id}`)).body.data.pedido;
    await sql("update pedidos set status = 'cancelado' where id = $1", [um.id]);
    expect((await ver(um)).situacao).toBe('cancelado');
    expect(await ver(dois)).toMatchObject({ situacao: 'aberta', outrosPedidos: [] });
    await mudarNota('cancelada');
    expect(await ver(dois)).toMatchObject({ situacao: 'cancelado', outrosPedidos: [] });
  });

  test('escrita sem Origin é recusada, e a equipe não pede por aqui', async () => {
    expect(erroDe(await pessoas.A.chamar('post', '/pedidos', corpo(), { Origin: '' }))).toEqual([403, 'ORIGEM_RECUSADA', undefined]);
    for (const quem of ['admin', 'funcionario']) expect(erroDe(await enviar(corpo(), quem))).toEqual([403, 'SEM_PERMISSAO', undefined]);
    expect(await contar()).toEqual(NADA);
  });

  test('cliente desativado enquanto o pedido espera: 401 e nada gravado', async () => {
    const [res] = await comFila('select 1 from clientes for update', () => Promise.all([enviar(corpo())]), 'update clientes set ativo = false');
    await sql('update clientes set ativo = true');
    expect(erroDe(res)).toEqual([401, 'SEM_SESSAO', undefined]);
    expect(await contar()).toEqual(NADA);
  });
});

const ver = async (id, quem = 'A') => (await pessoas[quem].chamar('get', `/pedidos/${id}`)).body.data.pedido;
const alterar = (id, dados, quem = 'A') => pessoas[quem].chamar('put', `/pedidos/${id}`, dados);
const cancelar = (id, quem = 'A') => pessoas[quem].chamar('post', `/pedidos/${id}/cancelar`);
// O corpo que não muda nada, com as quantidades de `mudar`, pelo nome e unidade. `null` tira o item.
const comoEsta = ({ versao, observacao, itens }, mudar = {}) => ({
  versao, observacao: observacao ?? '',
  itens: itens.map(({ id, nome, unidade, quantidade }) => ({ id, quantidade: mudar[`${nome} ${unidade}`] === undefined ? quantidade : mudar[`${nome} ${unidade}`] })).filter((i) => i.quantidade !== null),
});
const FECHADO = [409, 'PEDIDO_FECHADO', undefined, 'Este pedido não pode mais ser mudado.'];
const NAO_ENCONTRADO = [404, 'PEDIDO_NAO_ENCONTRADO', undefined, 'Pedido não encontrado.'];
const comMensagem = (res) => [...erroDe(res), mensagemDe(res)];
const retrato = () =>
  sql(`select n.status as nota, n.motivo_cancelamento, p.id, p.status, p.versao, p.observacao, i.id as item, i.qtd_pedida, i.qtd_entregue, i.preco_unitario,
              (select count(*)::int from pedido_versoes) as versoes, (select count(*)::int from nota_historico) as historico
       from notas n join pedidos p on p.nota_id = n.id left join pedido_itens i on i.pedido_id = p.id order by p.id, i.id`);

describe('RN04: alterar', () => {
  const TRES = () => [item('Tomate Kg', 2, 450), item('Tomate Caixa', 2, 7500), item('Rúcula Molho', 3)];

  test('muda quantidade, tira item e muda a observação, com o preço e o nome da época, e guarda como estava', async () => {
    const antes = await pedir({ itens: TRES(), observacao: 'antiga' });
    await precificar('Tomate Kg', '9.00', { em: INICIO - 1 });
    await sql("update produtos set nome = 'Tomatão' where nome = 'Tomate'");
    relogio.agora = INICIO + 60_000;
    const res = await alterar(antes.id, { ...comoEsta(antes, { 'Tomate Kg': 2.5, 'Rúcula Molho': null }), observacao: ' nova  aqui ' }, 'A2');
    expect(res.status).toBe(200);
    const { pedido } = res.body.data;
    expect(pedido).toEqual({
      ...antes, versao: 2, observacao: 'nova aqui', quantosItens: 2, itensSemPreco: 0, totalCentavos: 16125,
      itens: antes.itens.filter((i) => i.nome !== 'Rúcula').map((i) => (i.unidade === 'Kg' ? { ...i, quantidadePedida: 2.5, quantidade: 2.5, subtotalCentavos: 1125 } : i)),
    });
    expect(await ver(antes.id)).toEqual(pedido);
    const [versao, ...outras] = await sql('select pedido_id, conteudo, alterado_por, alterado_em from pedido_versoes');
    expect(outras).toEqual([]);
    expect(versao).toEqual({ pedido_id: antes.id, conteudo: { observacao: 'antiga', itens: expect.any(Array) }, alterado_por: ids.A2, alterado_em: new Date(INICIO + 60_000) });
    const guardado = ({ id, produtoUnidadeId, nome, unidade, conteudo, quantidadePedida, quantidade, precoCentavos }) => ({
      id, produtoUnidadeId, nome, unidade, conteudo, quantidadePedida, quantidade, precoCentavos, situacao: 'ok', nomeDigitado: null, observacao: null,
    });
    expect(versao.conteudo.itens).toHaveLength(3);
    expect(versao.conteudo.itens).toEqual(expect.arrayContaining(antes.itens.map(guardado)));
    expect((await sql('select 1 from pedido_itens where qtd_pedida <> qtd_entregue')).length).toBe(0);
    expect(await sql('select total from notas_resumo')).toEqual([{ total: '161.25' }]);
    // A loja lê a própria versão; a outra, não.
    const versoes = (quem) => lerComo(banco.pool, ids[quem], async (db) => (await db.query('select 1 from pedido_versoes')).rowCount);
    expect([await versoes('A'), await versoes('B')]).toEqual([1, 0]);
  });

  test('sem mudança nenhuma não cria versão', async () => {
    const pedido = await pedir({ itens: TRES(), observacao: 'x' });
    const antes = await retrato();
    const res = await alterar(pedido.id, { ...comoEsta(pedido), observacao: ' x ' });
    expect([res.status, res.body.data.pedido]).toEqual([200, pedido]);
    expect(await retrato()).toEqual(antes);
  });

  test('sem o campo, a observação fica; texto vazio apaga', async () => {
    const pedido = await pedir({ observacao: 'fica' });
    const { versao, itens } = comoEsta(pedido, { 'Tomate Caixa': 1 });
    const mudado = (await alterar(pedido.id, { versao, itens })).body.data.pedido;
    expect(mudado).toMatchObject({ versao: 2, observacao: 'fica' });
    expect((await alterar(pedido.id, { ...comoEsta(mudado), observacao: '' })).body.data.pedido).toMatchObject({ versao: 3, observacao: null });
  });

  test('recusa o que está errado sem gravar nada', async () => {
    const pedido = await pedir({ itens: TRES() });
    const outro = await pedir();
    const certo = comoEsta(pedido);
    const antes = await retrato();
    const [um] = certo.itens;
    const casos = [
      [{ ...certo, itens: [] }, 400, 'PEDIDO_VAZIO', 'itens'], [{ itens: certo.itens }, 400, 'CAMPO_OBRIGATORIO', 'versao'], [{ ...certo, versao: '1' }, 400, 'CAMPO_INVALIDO', 'versao'],
      [{ ...certo, dataEntrega: AMANHA }, 400, 'CAMPO_DESCONHECIDO', undefined], [{ ...certo, clienteId: lojas.B }, 400, 'CAMPO_DESCONHECIDO', undefined],
      [{ ...certo, itens: [{ ...um, precoCentavos: 1 }] }, 400, 'CAMPO_DESCONHECIDO', 'itens'], [{ ...certo, itens: [{ ...um, id: 'x' }] }, 400, 'CAMPO_INVALIDO', 'itens'],
      [{ ...certo, itens: [um, { ...um, id: um.id.toUpperCase() }] }, 400, 'CAMPO_INVALIDO', 'itens'],
      [{ ...certo, itens: [um, { id: outro.itens[0].id, quantidade: 1 }] }, 400, 'CAMPO_INVALIDO', 'itens'], [{ ...certo, itens: [{ id: randomUUID(), quantidade: 1 }] }, 400, 'CAMPO_INVALIDO', 'itens'],
      ...[0, -1, 1.2345, '2', null].map((quantidade) => [{ ...certo, itens: [{ ...um, quantidade }] }, 400, 'CAMPO_INVALIDO', 'itens']),
      [{ ...certo, observacao: 'a'.repeat(201) }, 400, 'TEXTO_LONGO', 'observacao'], [{ ...certo, versao: 2 }, 409, 'PEDIDO_MUDOU', undefined],
      [comoEsta(pedido, { 'Tomate Caixa': 2.5 }), 400, 'QUANTIDADE_INTEIRA', 'itens'],
    ];
    for (const [dados, ...esperado] of casos) expect([dados, ...erroDe(await alterar(pedido.id, dados))]).toEqual([dados, ...esperado]);
    expect(mensagemDe(await alterar(pedido.id, { ...certo, itens: [] }))).toBe('Para tirar tudo, cancele o pedido.');
    expect(mensagemDe(await alterar(pedido.id, { ...certo, versao: 2 }))).toBe('Este pedido mudou depois que você abriu. Veja como ficou antes de salvar.');
    expect(await retrato()).toEqual(antes);
  });

  test('quantidade quebrada que já estava gravada fora de Kg é aceita; mudar para outra quebrada, não', async () => {
    const { id } = await pedir({ itens: TRES() });
    await sql("update pedido_itens set qtd_pedida = 2.5, qtd_entregue = 2.5 where unidade = 'Caixa'");
    const res = await alterar(id, comoEsta(await ver(id), { 'Tomate Kg': 1 }));
    expect(res.status).toBe(200);
    expect(erroDe(await alterar(id, comoEsta(res.body.data.pedido, { 'Tomate Caixa': 3.5 })))).toEqual([400, 'QUANTIDADE_INTEIRA', 'itens']);
  });

  test('produto indisponível pode ficar, diminuir ou sair, mas não aumentar', async () => {
    const antes = await pedir({ itens: TRES() });
    await sql("update produtos set disponivel = false where nome = 'Tomate'");
    expect(comMensagem(await alterar(antes.id, comoEsta(antes, { 'Tomate Caixa': 3, 'Rúcula Molho': 9 })))).toEqual([
      409, 'PRODUTO_INDISPONIVEL', 'itens', 'Tomate não está disponível agora. Não dá para aumentar a quantidade.',
    ]);
    const res = await alterar(antes.id, comoEsta(antes, { 'Tomate Caixa': 1, 'Tomate Kg': null, 'Rúcula Molho': 9 }));
    expect([res.status, res.body.data.pedido.itens.map((i) => i.quantidade)]).toEqual([200, [9, 1]]);
  });

  test('duas com a mesma versão ao mesmo tempo: uma salva, a outra recebe PEDIDO_MUDOU', async () => {
    const antes = await pedir({ itens: TRES() });
    const res = await Promise.all([alterar(antes.id, comoEsta(antes, { 'Tomate Caixa': 5 })), alterar(antes.id, comoEsta(antes, { 'Tomate Caixa': 6 }), 'A2')]);
    expect(res.map((r) => r.body.error?.code ?? 'ok').sort()).toEqual(['PEDIDO_MUDOU', 'ok']);
    const salvo = res.find((r) => r.status === 200).body.data.pedido;
    expect(await ver(antes.id)).toEqual(salvo);
    expect(await sql('select count(*)::int as n from pedido_versoes')).toEqual([{ n: 1 }]);
  });
});

describe('RN04 e seção 4: cancelar', () => {
  test('um de dois mantém a nota; o último cancela a nota, com motivo automático; repetir não grava de novo', async () => {
    const [um, dois] = [await pedir(), await pedir({ itens: [item('Alface Molho', 1, 300)] })];
    const linhas = () => sql('select pedido_id, status_antes, status_depois, motivo, automatico, feito_por from nota_historico where status_antes is not null order by automatico, feito_em');
    const doPedido = (pedido, quem) => ({ pedido_id: pedido.id, status_antes: 'aberta', status_depois: 'aberta', motivo: null, automatico: false, feito_por: ids[quem] });
    const res = await cancelar(um.id, 'A2');
    expect([res.status, res.body.data.pedido]).toEqual([200, { ...um, outrosPedidos: res.body.data.pedido.outrosPedidos, situacao: 'cancelado', podeAlterar: false }]);
    expect(await sql('select status, total from notas_resumo')).toEqual([{ status: 'aberta', total: '3.00' }]);
    expect(await linhas()).toEqual([doPedido(um, 'A2')]);

    relogio.agora += 1000;
    expect((await cancelar(dois.id)).body.data.pedido.situacao).toBe('cancelado');
    const motivo = 'Todos os pedidos foram cancelados.';
    expect(await sql('select status, motivo_cancelamento, total from notas_resumo')).toEqual([{ status: 'cancelada', motivo_cancelamento: motivo, total: '0' }]);
    const todas = [doPedido(um, 'A2'), doPedido(dois, 'A'), { pedido_id: null, status_antes: 'aberta', status_depois: 'cancelada', motivo, automatico: true, feito_por: ids.A }];
    expect(await linhas()).toEqual(todas);

    // Repetir, mesmo depois do horário.
    relogio.agora += 864e5;
    const denovo = await cancelar(dois.id);
    expect([denovo.status, denovo.body.data.pedido.situacao]).toEqual([200, 'cancelado']);
    expect(await linhas()).toEqual(todas);
    relogio.agora = INICIO;
    expect((await pedir()).notaNumero).not.toBe(um.notaNumero);
    expect((await sql('select count(*)::int as n from pedido_itens'))[0].n).toBe(3);
  });

  test('os dois últimos ao mesmo tempo, e o mesmo dez vezes: uma linha automática só', async () => {
    for (let vez = 0; vez < 5; vez += 1) {
      await sql('truncate notas cascade');
      const [um, dois] = [await pedir(), await pedir()];
      const res = await Promise.all(Array.from({ length: 10 }, (_, i) => cancelar(i % 2 ? um.id : dois.id, i % 3 ? 'A' : 'A2')));
      expect(res.map((r) => r.status)).toEqual(Array(10).fill(200));
      expect(await sql('select status from notas')).toEqual([{ status: 'cancelada' }]);
      expect(await sql('select automatico, count(*)::int as n from nota_historico where status_antes is not null group by 1 order by 1')).toEqual([{ automatico: false, n: 2 }, { automatico: true, n: 1 }]);
    }
  });

  test('cancelar o último e enviar outro ao mesmo tempo: o novo fica sempre em nota aberta', async () => {
    for (let vez = 0; vez < 15; vez += 1) {
      await sql('truncate notas cascade');
      const { id } = await pedir();
      const envios = [() => cancelar(id), () => enviar(corpo())];
      const res = await Promise.all((vez % 2 ? envios : envios.reverse()).map((fn) => fn()));
      expect(res.map((r) => r.status).sort()).toEqual([200, 201]);
      const novo = res.find((r) => r.status === 201).body.data.pedido;
      expect((await ver(novo.id)).situacao).toBe('aberta');
      expect(await sql("select count(*)::int as n from notas where status = 'aberta'")).toEqual([{ n: 1 }]);
    }
  });

  // Sem depender de sorte: os dois esperam a nota, em cada ordem de chegada.
  test.each([['cancelar', 'cancelada', 2], ['enviar', 'aberta', 1]])('com os dois na fila da nota e "%s" primeiro', async (primeiro, daAntiga, quantasNotas) => {
    const { id, notaNumero } = await pedir();
    const acoes = { cancelar: () => cancelar(id).then((r) => r), enviar: () => enviar(corpo()).then((r) => r) };
    const segundo = primeiro === 'cancelar' ? 'enviar' : 'cancelar';
    const db = await banco.pool.connect();
    let espera;
    try {
      await db.query('begin');
      await db.query('select 1 from notas for update');
      const chegou = [acoes[primeiro]()];
      await esperarFila(1);
      chegou.push(acoes[segundo]());
      await esperarFila(2);
      await db.query('commit');
      espera = await Promise.all(chegou);
    } finally {
      db.release(true);
    }
    expect(espera.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await sql('select status from notas where numero = $1', [notaNumero])).toEqual([{ status: daAntiga }]);
    expect((await sql('select 1 from notas')).length).toBe(quantasNotas);
    const novo = espera.find((r) => r.status === 201).body.data.pedido;
    expect((await ver(novo.id)).situacao).toBe('aberta');
  });
});

describe('RN04: quando e quem', () => {
  const mexer = async (pedido, quem) => [comMensagem(await alterar(pedido.id, comoEsta(pedido, { 'Tomate Caixa': 1 }), quem)), comMensagem(await cancelar(pedido.id, quem))];

  test('até o segundo anterior ao limite da data da nota, mesmo com o limite mudado', async () => {
    const pedido = await pedir();
    const antes = await retrato();
    relogio.agora = Date.parse('2026-12-27T18:00:00-03:00');
    expect(await mexer(pedido)).toEqual([FECHADO, FECHADO]);
    expect(await ver(pedido.id)).toMatchObject({ situacao: 'aberta', podeAlterar: false, alterarAte: '2026-12-27T21:00:00.000Z' });
    expect(await retrato()).toEqual(antes);
    await sql('update configuracoes set limite_dias_antes = 0');
    expect(await ver(pedido.id)).toMatchObject({ podeAlterar: true, alterarAte: '2026-12-28T21:00:00.000Z' });
    await sql('update configuracoes set limite_dias_antes = 1');
    relogio.agora = Date.parse('2026-12-27T17:59:59.999-03:00');
    expect((await alterar(pedido.id, comoEsta(pedido, { 'Tomate Caixa': 1 }))).status).toBe(200);
    // Quem chegou antes e esperou a vez não perde o horário.
    const res = await comFila('select 1 from notas for update', () => Promise.all([cancelar(pedido.id)])).finally(() => (relogio.agora = INICIO));
    expect(res[0].status).toBe(200);
  });

  test.each(['confirmada', 'em_rota', 'entregue', 'cancelada'])('nota %s: não muda mais, também se virar durante a espera', async (status) => {
    const pedido = await pedir();
    await mudarNota(status);
    const antes = await retrato();
    expect(await mexer(pedido)).toEqual([FECHADO, FECHADO]);
    expect(await ver(pedido.id)).toMatchObject({ podeAlterar: false });
    expect(await retrato()).toEqual(antes);
    await sql("update notas set status = 'aberta', motivo_cancelamento = null, entregue_por = null, entregue_em = null");
    const muda = { cancelada: ", motivo_cancelamento = 'x'", entregue: `, entregue_por = '${adminId}', entregue_em = now()` }[status] ?? '';
    const res = await comFila('select 1 from notas for update', () => Promise.all([alterar(pedido.id, comoEsta(pedido, { 'Tomate Caixa': 1 })), cancelar(pedido.id)]), `update notas set status = '${status}'${muda}`);
    expect(res.map(comMensagem)).toEqual([FECHADO, FECHADO]);
    expect(await retrato()).toEqual(antes);
  });

  test('pedido cancelado não é alterado', async () => {
    const [pedido] = [await pedir(), await pedir()];
    await cancelar(pedido.id);
    expect(comMensagem(await alterar(pedido.id, comoEsta(pedido, { 'Tomate Caixa': 1 })))).toEqual(FECHADO);
  });

  test('outra loja não encontra, a equipe não entra, e sem Origin não grava', async () => {
    const pedido = await pedir();
    const antes = await retrato();
    expect(await mexer(pedido, 'B')).toEqual([NAO_ENCONTRADO, NAO_ENCONTRADO]);
    for (const id of ['x', randomUUID()]) expect(await mexer({ ...pedido, id })).toEqual([NAO_ENCONTRADO, NAO_ENCONTRADO]);
    for (const quem of ['admin', 'funcionario']) expect((await mexer(pedido, quem)).map(([, code]) => code)).toEqual(['SEM_PERMISSAO', 'SEM_PERMISSAO']);
    for (const [metodo, caminho, dados] of [['put', '', comoEsta(pedido, { 'Tomate Caixa': 1 })], ['post', '/cancelar']]) {
      expect(erroDe(await pessoas.A.chamar(metodo, `/pedidos/${pedido.id}${caminho}`, dados, { Origin: '' }))[1]).toBe('ORIGEM_RECUSADA');
    }
    expect(erroDe(await pessoas.A.chamar('post', `/pedidos/${pedido.id}/cancelar`, { motivo: 'x' }))).toEqual([400, 'CAMPO_DESCONHECIDO', undefined]);
    expect(await retrato()).toEqual(antes);
  });

  test('cliente desativado durante a espera: 401 e nada muda; endereço desativado ainda deixa mudar', async () => {
    const pedido = await pedir();
    const antes = await retrato();
    const res = await comFila('select 1 from clientes for update', () => Promise.all([alterar(pedido.id, comoEsta(pedido, { 'Tomate Caixa': 1 })), cancelar(pedido.id)]), 'update clientes set ativo = false');
    await sql('update clientes set ativo = true');
    expect(res.map((r) => erroDe(r)[1])).toEqual(['SEM_SESSAO', 'SEM_SESSAO']);
    expect(await retrato()).toEqual(antes);
    await sql('update enderecos set ativo = false');
    expect((await mexer(pedido)).map(([status]) => status)).toEqual([200, 200]);
  });
});

describe('início', () => {
  const inicio = async (quem = 'A') => (await pessoas[quem].chamar('get', '/inicio')).body.data;

  test('as notas ativas do dia mais próximo, inclusive atrasado, só do próprio cliente', async () => {
    expect(await inicio()).toEqual({ proximasEntregas: [], emAbertoCentavos: 0, creditoCentavos: 0 });
    await pedir({ enderecoId: enderecos['B Rua 1'] }, 'B');
    await pedir({ dataEntrega: '2026-12-30' });
    const rua1 = await pedir({ itens: [item('Tomate Kg', 2.5, 450), item('Rúcula Molho', 1)] });
    const cancelado = await pedir();
    await pedir();
    await cancelar(cancelado.id);
    await pedir({ enderecoId: enderecos['A Rua 2'] });
    const deRua1 = { data: AMANHA, endereco: 'Rua 1', situacao: 'aberta', pedidos: 2, totalCentavos: 16125, itensSemPreco: 1 };
    const deRua2 = { data: AMANHA, endereco: 'Rua 2', situacao: 'aberta', pedidos: 1, totalCentavos: 15000, itensSemPreco: 0 };
    expect(await inicio()).toEqual({ proximasEntregas: [deRua1, deRua2], emAbertoCentavos: 0, creditoCentavos: 0 });
    expect(await inicio('A2')).toEqual({ proximasEntregas: [deRua1, deRua2], emAbertoCentavos: 0, creditoCentavos: 0 });
    expect((await inicio('B')).proximasEntregas).toHaveLength(1);

    await sql("update notas set status = 'em_rota' where numero = $1", [rua1.notaNumero]);
    relogio.agora += 10 * 864e5;
    expect((await inicio()).proximasEntregas[0]).toEqual({ ...deRua1, situacao: 'em_rota' });
    await sql("update notas set status = 'entregue', entregue_por = $1, entregue_em = now() where data_entrega = $2", [adminId, AMANHA]);
    expect((await inicio()).proximasEntregas.map((e) => e.data)).toEqual(['2026-12-30']);
    await mudarNota('cancelada');
    expect(await inicio()).toEqual({ proximasEntregas: [], emAbertoCentavos: 0, creditoCentavos: 0 });
  });
});
