// Emitir a nota mudando a data (RN04, RN16) e duas notas no mesmo dia só com a confirmação do admin (RN02, RN05, RN66), pela API e com banco de verdade.
const { randomUUID } = require('crypto');
const { criarBanco, pararRelogioDoRls } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const [ONTEM, HOJE, D28, D29, D30, D31] = ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
const [ULTIMO, DEPOIS_DO_ULTIMO] = ['2027-01-10', '2027-01-11'];
const relogio = { agora: INICIO };
let banco;
let sistema;
const pessoas = {};
const ids = {};
const ruas = {};
const unidades = {};
const vinculos = {};
let loja;
let erros;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  await pararRelogioDoRls(banco.pool, INICIO);
  sistema = await ligar(banco, relogio);
  pessoas.ninguem = sistema.navegador();
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  for (const [quem, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
    const dados = await sistema.comoCliente(quem, telefone);
    pessoas[quem] = await sistema.dentro(dados);
    if (quem === 'A') loja = dados.clienteId;
    ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [dados.clienteId, `Rua de ${quem}`]))[0].id;
  }
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  for (const [nome, unidade] of [['Tomate', 'Caixa'], ['Couve', 'Molho']]) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    vinculos[nome] = (await sql('insert into produto_unidades (produto_id, unidade_id, principal) values ($1, $2, true) returning id', [id, unidades[unidade]]))[0].id;
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  erros = jest.spyOn(console, 'error').mockImplementation(() => {});
  relogio.agora = INICIO;
  await sql('truncate notas, precos, coletas cascade; update clientes set ativo = true; update enderecos set ativo = true');
  await sql("insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, '75.00', $2, $3)", [vinculos.Tomate, new Date(INICIO - 60_000), ids.admin]);
});
// Vale para todos: nenhum erro que ninguém previu, e duas vivas no mesmo dia só com a marca que a emissão põe.
afterEach(async () => {
  const inesperados = erros.mock.calls.map(String);
  erros.mockRestore();
  expect(inesperados).toEqual([]);
  expect(await sql("select 1 from notas where status in ('aberta', 'confirmada') and not repetida_no_dia group by cliente_id, endereco_id, data_entrega having count(*) > 1")).toEqual([]);
  expect(await sql("select 1 from notas_resumo where status = 'confirmada' and pendencias > 0")).toEqual([]);
});

const TOMATE = (quantidade = 1) => ({ produtoUnidadeId: vinculos.Tomate, quantidade, precoCentavos: 7500 });
const corpo = (dataEntrega, dados) => ({ id: randomUUID(), dataEntrega, enderecoId: ruas.A, itens: [TOMATE()], ...dados });
const comoCliente = (dia, dados) => pessoas.A.chamar('post', '/pedidos', corpo(dia, dados));
const pelaEquipe = (dia, dados) => pessoas.admin.chamar('post', `/pedir-para/${loja}/pedidos`, corpo(dia, dados));
const abrirNota = async (id) => (await pessoas.admin.chamar('get', `/notas/${id}`)).body.data.nota;
const mandar = (id, dados, quem = 'admin') => pessoas[quem].chamar('post', `/notas/${id}/confirmar`, dados);
const emitir = async (id, dataEntrega, outrasVistas) => mandar(id, { marca: (await abrirNota(id)).marca, dataEntrega, outrasVistas });
const reabrir = (id) => pessoas.admin.chamar('post', `/notas/${id}/reabrir`, {});
const outras = async (id, data) => (await pessoas.admin.chamar('get', `/notas/${id}/outras?data=${data}`)).body.data.notas;
const verPedido = async (id) => (await pessoas.A.chamar('get', `/pedidos/${id}`)).body.data.pedido;
const notaDe = async (pedidoId) => (await sql('select nota_id from pedidos where id = $1', [pedidoId]))[0].nota_id;
const codigo = ({ body }) => body.error?.code ?? 'ok';
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field, body.error?.message];
const historico = (id) => sql('select status_antes, status_depois, data_antes, data_depois, feito_por from nota_historico where nota_id = $1 order by feito_em, id', [id]);
const notas = () => sql('select id, status, data_entrega, repetida_no_dia from notas order by numero');
const retrato = () => Promise.all(['notas', 'pedidos', 'pedido_itens', 'nota_historico', 'coletas'].map((t) => sql(`select * from ${t} order by id`)));
const mudarStatus = (id, qual) =>
  sql(
    `update notas set status = $2::status_nota, motivo_cancelamento = case when $2 = 'cancelada' then 'x' end,
            entregue_por = case when $2 = 'entregue' then $3::uuid end, entregue_em = case when $2 = 'entregue' then now() end where id = $1`,
    [id, qual, ids.admin]
  );
// Um pedido aceito, com a nota em que entrou.
async function pedir(dia, { daEquipe = false, ...dados } = {}) {
  const res = await (daEquipe ? pelaEquipe : comoCliente)(dia, dados);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  const id = daEquipe ? res.body.data.pedidoId : res.body.data.pedido.id;
  return { id, nota: await notaDe(id) };
}
// Duas notas emitidas em D30: a que já era do dia e a trazida de D29.
async function duasNoDia() {
  const doDia = await pedir(D30);
  const trazida = await pedir(D29);
  expect(codigo(await emitir(doDia.nota, D30))).toBe('ok');
  expect(codigo(await emitir(trazida.nota, D30, [doDia.nota]))).toBe('ok');
  return { doDia, trazida };
}

async function esperarFila(quantos) {
  const limite = Date.now() + 5000;
  while (Date.now() < limite) {
    const presos = await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
    if (presos.length >= quantos) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantos} à fila.`);
}
// Trava de fora, põe as ações na fila nesta ordem e solta.
async function emFila(trava, acoes, antesDeSoltar) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query(trava);
    const res = [];
    for (const [i, acao] of acoes.entries()) {
      res.push(acao().then((r) => r));
      await esperarFila(i + 1);
    }
    antesDeSoltar?.();
    await db.query('commit');
    return await Promise.all(res);
  } finally {
    db.release(true);
  }
}

describe('mudar a data', () => {
  test('muda para todos, guarda autor, hora e as duas datas, e não muda preço nem total, mesmo com preço novo', async () => {
    const { id, nota } = await pedir(D28, { itens: [TOMATE(10)] });
    await pessoas.admin.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos.Tomate, valorCentavos: 9900, vistoCentavos: 7500 }] });
    const itens = await sql('select * from pedido_itens');
    const antes = await abrirNota(nota);
    const res = await emitir(nota, D30);
    expect(res.body.data.nota).toMatchObject({ status: 'confirmada', dataEntrega: D30, totalCentavos: 75000 });
    expect(res.body.data.nota.marca).not.toBe(antes.marca);
    expect(res.body.data.nota.historico.at(-1)).toMatchObject({ depois: 'confirmada', por: expect.any(String), em: expect.any(String), dataAntes: D28, dataDepois: D30 });
    expect((await historico(nota)).at(-1)).toEqual({ status_antes: 'aberta', status_depois: 'confirmada', data_antes: D28, data_depois: D30, feito_por: ids.admin });
    expect(await sql('select * from pedido_itens')).toEqual(itens);
    const pedido = await verPedido(id);
    expect(pedido).toMatchObject({ dataEntrega: D30, situacao: 'confirmada', dataMudou: { de: D28, para: D30 }, totalCentavos: 75000 });
    const [{ nome }] = await sql('select nome from perfis where id = $1', [ids.admin]);
    expect(JSON.stringify(pedido)).not.toContain(nome);
    expect((await pessoas.A.chamar('get', '/inicio')).body.data.proximasEntregas).toMatchObject([{ data: D30 }]);
    expect((await pessoas.admin.chamar('get', '/painel/pedidos')).body.data.clientes).toEqual([]);
  });

  test('sem data, ou com a mesma, também de dia passado, emite sem registrar mudança', async () => {
    const { id, nota } = await pedir(D28);
    await sql('update notas set data_entrega = $1', [ONTEM]);
    expect(codigo(await emitir(nota, ONTEM))).toBe('ok');
    await reabrir(nota);
    expect(codigo(await emitir(nota, undefined))).toBe('ok');
    expect((await historico(nota)).map((passo) => passo.data_antes)).toEqual([null, null, null, null]);
    expect((await verPedido(id)).dataMudou).toBeNull();
  });

  test('de hoje a 14 dias, pela hora de chegada; o resto é recusado sem gravar', async () => {
    const { nota } = await pedir(D28);
    const { marca } = await abrirNota(nota);
    const antes = await retrato();
    for (const dia of [ONTEM, DEPOIS_DO_ULTIMO]) expect(erroDe(await mandar(nota, { marca, dataEntrega: dia }))).toEqual([400, 'DATA_INVALIDA', 'dataEntrega', 'Escolha uma data de 27/12 a 10/01.']);
    for (const dia of ['', '2026-02-30', '30/12/2026', '0000-01-01']) expect(erroDe(await mandar(nota, { marca, dataEntrega: dia })).slice(0, 3)).toEqual([400, 'CAMPO_INVALIDO', 'dataEntrega']);
    for (const vistas of ['abc', ['abc'], [1], {}]) expect(erroDe(await mandar(nota, { marca, dataEntrega: D30, outrasVistas: vistas })).slice(0, 3)).toEqual([400, 'CAMPO_INVALIDO', 'outrasVistas']);
    expect(await retrato()).toEqual(antes);
    expect(codigo(await emitir(nota, ULTIMO))).toBe('ok');
    await reabrir(nota);
    // 23:59 de domingo, gravado depois da meia-noite.
    relogio.agora = Date.parse('2026-12-28T02:59:00Z');
    const { marca: atual } = await abrirNota(nota);
    const [res] = await emFila('select 1 from enderecos for update', [() => mandar(nota, { marca: atual, dataEntrega: HOJE })], () => {
      relogio.agora += 120_000;
    });
    expect(codigo(res)).toBe('ok');
  });

  test('a marca inclui a data, e o que falta impede emitir e mudar o dia', async () => {
    const { nota } = await pedir(D28);
    const { marca } = await abrirNota(nota);
    expect(codigo(await emitir(nota, D30))).toBe('ok');
    await reabrir(nota);
    expect(codigo(await mandar(nota, { marca, dataEntrega: D28 }))).toBe('NOTA_MUDOU');
    await pedir(D30, { itens: [{ produtoUnidadeId: vinculos.Couve, quantidade: 1 }] });
    expect(erroDe(await emitir(nota, D31))).toEqual([409, 'NOTA_COM_PENDENCIA', undefined, 'Falta preço: Couve.']);
    expect(await notas()).toMatchObject([{ status: 'aberta', data_entrega: D30 }]);
  });

  test('já emitida: na mesma data devolve a nota; em outra, NOTA_JA_EMITIDA; em rota, a recusa de sempre', async () => {
    const { nota } = await pedir(D28);
    const { marca } = await abrirNota(nota);
    await mandar(nota, { marca, dataEntrega: D30 });
    const antes = await retrato();
    expect((await mandar(nota, { marca, dataEntrega: D30 })).body.data.nota).toMatchObject({ status: 'confirmada', dataEntrega: D30 });
    expect(erroDe(await mandar(nota, { marca, dataEntrega: D31 }))).toEqual([409, 'NOTA_JA_EMITIDA', undefined, 'Esta nota já foi emitida para 30/12. Veja como ficou.']);
    expect(await retrato()).toEqual(antes);
    await mudarStatus(nota, 'em_rota');
    expect(erroDe(await mandar(nota, { marca, dataEntrega: D31 }))).toEqual([409, 'STATUS_NAO_PERMITE', undefined, 'Esta nota está em rota e não pode ser emitida.']);
  });

  test('reaberta fica no dia novo, e o prazo do cliente passa a ser o dele', async () => {
    const { id, nota } = await pedir(D28);
    await emitir(nota, D30);
    await reabrir(nota);
    const mudar = async () => {
      const pedido = await verPedido(id);
      return pessoas.A.chamar('put', `/pedidos/${id}`, { versao: pedido.versao, itens: [{ id: pedido.itens[0].id, quantidade: pedido.itens[0].quantidade + 1 }] });
    };
    // O prazo de 28/12 já passou; o de 30/12 vai até 29/12, 18:00.
    relogio.agora = Date.parse('2026-12-29T20:59:00Z');
    expect(codigo(await mudar())).toBe('ok');
    relogio.agora = Date.parse('2026-12-29T21:00:00Z');
    expect([(await verPedido(id)).podeAlterar, codigo(await mudar())]).toEqual([false, 'PEDIDO_FECHADO']);
  });

  test('"a entrega mudou" é de cada pedido: do primeiro dia depois dele até o de agora, e some se voltar', async () => {
    const um = await pedir(D28);
    await emitir(um.nota, D30);
    await reabrir(um.nota);
    // Pedido já para o dia novo, no mesmo instante do relógio.
    const dois = await pedir(D30);
    expect(dois.nota).toBe(um.nota);
    expect([(await verPedido(um.id)).dataMudou, (await verPedido(dois.id)).dataMudou]).toEqual([{ de: D28, para: D30 }, null]);
    await emitir(um.nota, D31);
    expect([(await verPedido(um.id)).dataMudou, (await verPedido(dois.id)).dataMudou]).toEqual([{ de: D28, para: D31 }, { de: D30, para: D31 }]);
    await reabrir(um.nota);
    await emitir(um.nota, D28);
    expect([(await verPedido(um.id)).dataMudou, (await verPedido(dois.id)).dataMudou]).toEqual([null, { de: D30, para: D28 }]);
  });

  test('pedido cancelado não diz que a entrega mudou; o outro da mesma nota, sim', async () => {
    const cancelado = await pedir(D28);
    const vale = await pedir(D28);
    expect(codigo(await pessoas.A.chamar('post', `/pedidos/${cancelado.id}/cancelar`))).toBe('ok');
    expect(codigo(await emitir(vale.nota, D30))).toBe('ok');
    expect([(await verPedido(cancelado.id)).dataMudou, (await verPedido(vale.id)).dataMudou]).toEqual([null, { de: D28, para: D30 }]);
  });

  test('o funcionário vê no dia novo, e perde de vista a adiada para depois de amanhã', async () => {
    const { nota } = await pedir(D28);
    const doDia = async (dia) => (await pessoas.funcionario.chamar('get', `/painel?data=${dia}`)).body.data.notas.map(({ id }) => id);
    expect(await doDia(D28)).toEqual([nota]);
    await emitir(nota, HOJE);
    expect([await doDia(HOJE), await doDia(D28)]).toEqual([[nota], []]);
    await reabrir(nota);
    await emitir(nota, D30);
    expect([await doDia(HOJE), await doDia(D28)]).toEqual([[], []]);
    expect((await pessoas.funcionario.chamar('get', `/painel/notas/${nota}`)).status).toBe(404);
  });

  test('o "só desta vez" já coletado acompanha a nota', async () => {
    const { id, nota } = await pedir(D28, { itens: [], itensDigitados: [{ nome: 'gilo', unidadeId: unidades.Caixa, quantidade: 2 }] });
    const [{ id: itemId }] = (await verPedido(id)).itens;
    await pessoas.admin.chamar('post', `/itens-aguardando/${itemId}/aceitar`, { versao: 1 });
    await pessoas.admin.chamar('post', `/precos/itens/${itemId}`, { valorCentavos: 100 });
    const [gravada] = await sql('insert into coletas (data_entrega, pedido_item_id, qtd_coletada, atualizado_por) values ($1, $2, 2, $3) returning id', [D28, itemId, ids.admin]);
    expect(codigo(await emitir(nota, D30))).toBe('ok');
    expect(await sql('select id, data_entrega from coletas')).toEqual([{ id: gravada.id, data_entrega: D30 }]);
    expect((await pessoas.admin.chamar('get', `/coleta?data=${D30}`)).body.data.linhas).toMatchObject([{ id: itemId, total: 2, coletado: 2 }]);
  });

  test('só o admin emite e vê as outras; cliente e endereço desativados não impedem', async () => {
    const { nota } = await pedir(D28);
    const { marca } = await abrirNota(nota);
    for (const [quem, esperado] of [['ninguem', 401], ['A', 403], ['funcionario', 403]]) {
      expect((await mandar(nota, { marca, dataEntrega: D30 }, quem)).status).toBe(esperado);
      expect((await pessoas[quem].chamar('get', `/notas/${nota}/outras?data=${D30}`)).status).toBe(esperado);
    }
    for (const errado of [randomUUID(), 'abc']) {
      expect(codigo(await mandar(errado, { marca, dataEntrega: D30 }))).toBe('NOTA_NAO_ENCONTRADA');
      expect(codigo(await pessoas.admin.chamar('get', `/notas/${errado}/outras?data=${D30}`))).toBe('NOTA_NAO_ENCONTRADA');
    }
    for (const filtro of ['', '?data=', '?data=2026-02-30']) expect(erroDe(await pessoas.admin.chamar('get', `/notas/${nota}/outras${filtro}`)).slice(0, 3)).toEqual([400, 'CAMPO_INVALIDO', 'data']);
    await sql('update clientes set ativo = false; update enderecos set ativo = false');
    expect(codigo(await emitir(nota, D30))).toBe('ok');
  });
});

describe('outra nota no dia novo', () => {
  const RECUSA = [409, 'OUTRA_NOTA_NO_DIA', 'dataEntrega', 'Este cliente já tem outra nota para 30/12 neste endereço. Veja antes de emitir.'];

  test.each(['aberta', 'confirmada', 'em_rota', 'entregue'])('%s: aparece com número, status e total, e só emite com ela confirmada', async (qual) => {
    const outra = await pedir(D30, { itens: [TOMATE(4)] });
    const { nota } = await pedir(D28);
    await mudarStatus(outra.nota, qual);
    expect(await outras(nota, D30)).toEqual([{ id: outra.nota, numero: expect.any(Number), status: qual, totalCentavos: 30000 }]);
    expect(await outras(nota, D31)).toEqual([]);
    const antes = await retrato();
    for (const vistas of [undefined, [], [randomUUID()]]) expect(erroDe(await emitir(nota, D30, vistas))).toEqual(RECUSA);
    expect(await retrato()).toEqual(antes);
    expect(codigo(await emitir(nota, D30, [outra.nota.toUpperCase()]))).toBe('ok');
    expect(await notas()).toEqual([
      { id: outra.nota, status: qual, data_entrega: D30, repetida_no_dia: false }, { id: nota, status: 'confirmada', data_entrega: D30, repetida_no_dia: true },
    ]);
  });

  test('cancelada, de outro endereço ou de outro cliente não avisa', async () => {
    const [{ id: outraRua }] = await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Outra rua') returning id", [loja]);
    await pedir(D30, { enderecoId: outraRua });
    expect((await pessoas.B.chamar('post', '/pedidos', corpo(D30, { enderecoId: ruas.B }))).status).toBe(201);
    const cancelada = await pedir(D30);
    await mudarStatus(cancelada.nota, 'cancelada');
    const { nota } = await pedir(D28);
    expect(await outras(nota, D30)).toEqual([]);
    expect(codigo(await emitir(nota, D30))).toBe('ok');
    expect((await notas()).at(-1)).toMatchObject({ id: nota, repetida_no_dia: false });
  });

  test('a confirmação vale só para as vistas: outra que surgiu pergunta de novo, e uma vista e cancelada não atrapalha', async () => {
    const { doDia, trazida } = await duasNoDia();
    const { nota } = await pedir(D28);
    expect((await outras(nota, D30)).map(({ id }) => id)).toEqual([doDia.nota, trazida.nota]);
    expect(erroDe(await emitir(nota, D30, [doDia.nota]))).toEqual(RECUSA);
    await mudarStatus(trazida.nota, 'cancelada');
    expect(codigo(await emitir(nota, D30, [doDia.nota, trazida.nota]))).toBe('ok');
    // Reaberta e emitida no mesmo dia, não pergunta outra vez.
    await reabrir(nota);
    expect(codigo(await emitir(nota, D30))).toBe('ok');
    expect((await notas()).at(-1)).toMatchObject({ id: nota, repetida_no_dia: true });
    // Em um dia sem nenhuma, a marca sai.
    await reabrir(nota);
    expect(codigo(await emitir(nota, D31))).toBe('ok');
    expect((await notas()).at(-1)).toMatchObject({ id: nota, data_entrega: D31, repetida_no_dia: false });
  });
});

describe('pedido novo com duas notas no dia (RN02 e RN05)', () => {
  // Em cada caso, o status da que já era do dia, o da trazida e onde o pedido entra: 'doDia', 'trazida', 'outra' ou a recusa.
  test.each([
    ['aberta', 'confirmada', 'doDia', 'doDia'], ['confirmada', 'aberta', 'trazida', 'trazida'], ['em_rota', 'aberta', 'trazida', 'trazida'], ['aberta', 'entregue', 'doDia', 'doDia'],
    ['aberta', 'aberta', 'doDia', 'doDia'], ['confirmada', 'confirmada', 'NOTA_FECHADA', 'doDia'], ['confirmada', 'em_rota', 'NOTA_FECHADA', 'doDia'], ['entregue', 'confirmada', 'NOTA_FECHADA', 'trazida'],
    ['em_rota', 'entregue', 'NOTA_FECHADA', 'outra'],
  ])('%s e %s: cliente em %s, equipe em %s', async (umStatus, outroStatus, doCliente, daEquipe) => {
    for (const [quem, esperado] of [[comoCliente, doCliente], [pelaEquipe, daEquipe]]) {
      await sql('truncate notas cascade');
      // A trazida tem o número menor: não é ele que decide.
      const trazida = await pedir(D29);
      const doDia = await pedir(D30);
      expect(codigo(await emitir(trazida.nota, D30, [doDia.nota]))).toBe('ok');
      await mudarStatus(doDia.nota, umStatus);
      await mudarStatus(trazida.nota, outroStatus);
      const res = await quem(D30);
      const quantas = (await notas()).length;
      if (codigo(res) !== 'ok') {
        expect([codigo(res), quantas]).toEqual([esperado, 2]);
        continue;
      }
      const onde = await notaDe(res.body.data.pedidoId ?? res.body.data.pedido.id);
      expect([{ [doDia.nota]: 'doDia', [trazida.nota]: 'trazida' }[onde] ?? 'outra', quantas]).toEqual([esperado, esperado === 'outra' ? 3 : 2]);
      const agora = Object.fromEntries((await notas()).map((nota) => [nota.id, nota.status]));
      expect(agora[onde]).toBe('aberta');
      // A que não recebeu não muda.
      if (onde !== doDia.nota) expect(agora[doDia.nota]).toBe(umStatus);
      if (onde !== trazida.nota) expect(agora[trazida.nota]).toBe(outroStatus);
    }
  });

  test('vinte pedidos do cliente ao mesmo tempo entram todos na que já era do dia', async () => {
    const { doDia, trazida } = await duasNoDia();
    await reabrir(doDia.nota);
    await reabrir(trazida.nota);
    const res = await Promise.all(Array.from({ length: 20 }, () => comoCliente(D30)));
    expect(res.map(codigo)).toEqual(Array(20).fill('ok'));
    expect(await sql('select nota_id, count(*)::int as pedidos from pedidos group by nota_id order by 2')).toEqual([{ nota_id: trazida.nota, pedidos: 1 }, { nota_id: doDia.nota, pedidos: 21 }]);
  });

  test('reabrir as duas, alterar, cancelar uma e emitir de novo: os pedidos não trocam de nota', async () => {
    const { doDia, trazida } = await duasNoDia();
    for (const { nota } of [doDia, trazida]) expect(codigo(await reabrir(nota))).toBe('ok');
    const { clientes } = (await pessoas.admin.chamar('get', '/painel/pedidos')).body.data;
    expect(clientes[0].entregas.map(({ notaId, dataEntrega }) => [notaId, dataEntrega])).toEqual([[doDia.nota, D30], [trazida.nota, D30]]);
    expect((await pessoas.A.chamar('get', '/inicio')).body.data.proximasEntregas).toMatchObject([{ data: D30, situacao: 'aberta' }, { data: D30, situacao: 'aberta' }]);
    for (const { id } of [doDia, trazida]) {
      const { versao, itens } = await verPedido(id);
      expect(codigo(await pessoas.A.chamar('put', `/pedidos/${id}`, { versao, itens: [{ id: itens[0].id, quantidade: 3 }] }))).toBe('ok');
    }
    expect(codigo(await pessoas.A.chamar('post', `/pedidos/${doDia.id}/cancelar`, {}))).toBe('ok');
    expect(await notas()).toMatchObject([{ status: 'cancelada' }, { status: 'aberta' }]);
    const novo = await pedir(D30);
    expect(novo.nota).toBe(trazida.nota);
    expect(codigo(await emitir(trazida.nota, D30))).toBe('ok');
    expect([await notaDe(doDia.id), await notaDe(trazida.id)]).toEqual([doDia.nota, trazida.nota]);
  });
});

describe('ao mesmo tempo', () => {
  const ENDERECO = 'select 1 from enderecos for update';

  test('dez vezes, uma emissão; duas datas juntas, só uma vale', async () => {
    const { nota } = await pedir(D28);
    const { marca } = await abrirNota(nota);
    const res = await Promise.all(Array.from({ length: 10 }, () => mandar(nota, { marca, dataEntrega: D30 })));
    expect(res.map(codigo)).toEqual(Array(10).fill('ok'));
    expect(await historico(nota)).toHaveLength(2);
    await reabrir(nota);
    const { marca: atual } = await abrirNota(nota);
    const duas = await emFila(ENDERECO, [() => mandar(nota, { marca: atual, dataEntrega: D31 }), () => mandar(nota, { marca: atual, dataEntrega: D29 })]);
    expect(duas.map(codigo)).toEqual(['ok', 'NOTA_JA_EMITIDA']);
    expect(await notas()).toMatchObject([{ data_entrega: D31 }]);
  });

  // O que cada um responde e quantas notas ficam, com o outro na frente e com a emissão na frente.
  test.each([
    ['cliente, no dia antigo', () => comoCliente(D28), ['ok', 'NOTA_MUDOU', 1], ['ok', 'ok', 2]],
    ['cliente, no dia novo', () => comoCliente(D30), ['ok', 'OUTRA_NOTA_NO_DIA', 2], ['NOTA_FECHADA', 'ok', 1]],
    ['equipe, no dia antigo', () => pelaEquipe(D28), ['ok', 'NOTA_MUDOU', 1], ['ok', 'ok', 2]],
    ['equipe, no dia novo', () => pelaEquipe(D30), ['ok', 'OUTRA_NOTA_NO_DIA', 2], ['ok', 'ok', 1]],
  ])('pedido do %s', async (_nome, pedido, outroAntes, emissaoAntes) => {
    for (const [ordem, esperado] of [['outro', outroAntes], ['emissao', emissaoAntes]]) {
      await sql('truncate notas cascade');
      const { nota } = await pedir(D28);
      const { marca } = await abrirNota(nota);
      const acoes = [pedido, () => mandar(nota, { marca, dataEntrega: D30 })];
      const res = ordem === 'outro' ? await emFila(ENDERECO, acoes) : (await emFila(ENDERECO, acoes.reverse())).reverse();
      expect([...res.map(codigo), (await notas()).length]).toEqual(esperado);
      // Quem pediu para o dia novo não lê que a entrega dele mudou, mesmo tendo chegado antes da emissão.
      const novo = res[0].body.data?.pedidoId ?? res[0].body.data?.pedido?.id;
      if (novo) expect((await verPedido(novo)).dataMudou).toBeNull();
    }
  });

  test('alterar ou cancelar o pedido junto com a emissão: uma das duas é recusada', async () => {
    const NOTA = 'select 1 from notas for update';
    const alterar = async ({ id, versao, itens }) => pessoas.A.chamar('put', `/pedidos/${id}`, { versao, itens: [{ id: itens[0].id, quantidade: 5 }] });
    const cancelar = ({ id }) => pessoas.A.chamar('post', `/pedidos/${id}/cancelar`, {});
    for (const [acao, recusa] of [[alterar, 'NOTA_MUDOU'], [cancelar, 'STATUS_NAO_PERMITE']]) {
      for (const primeiro of ['cliente', 'admin']) {
        await sql('truncate notas cascade');
        const { id, nota } = await pedir(D28);
        const pedido = await verPedido(id);
        const { marca } = await abrirNota(nota);
        const acoes = [() => acao(pedido), () => mandar(nota, { marca, dataEntrega: D30 })];
        const res = await emFila(NOTA, primeiro === 'cliente' ? acoes : acoes.reverse());
        expect(res.map(codigo)).toEqual(['ok', primeiro === 'cliente' ? recusa : 'PEDIDO_FECHADO']);
      }
    }
  });

  test('duas notas do mesmo endereço trocando de dia entre si: a segunda não encontra mais a primeira', async () => {
    const [um, dois] = [await pedir(D28), await pedir(D30)];
    const [marcaUm, marcaDois] = [(await abrirNota(um.nota)).marca, (await abrirNota(dois.nota)).marca];
    const res = await emFila(ENDERECO, [
      () => mandar(um.nota, { marca: marcaUm, dataEntrega: D30, outrasVistas: [dois.nota] }), () => mandar(dois.nota, { marca: marcaDois, dataEntrega: D28, outrasVistas: [um.nota] }),
    ]);
    expect(res.map(codigo)).toEqual(['ok', 'ok']);
    expect(await notas()).toEqual([
      { id: um.nota, status: 'confirmada', data_entrega: D30, repetida_no_dia: true }, { id: dois.nota, status: 'confirmada', data_entrega: D28, repetida_no_dia: false },
    ]);
  });

  test('90 ações misturadas: sem travamento, e o cliente nunca cria a segunda', async () => {
    const dias = [D28, D29, D30];
    await pedir(D28);
    const alguma = async (i) => {
      const todas = await sql("select id from notas where status <> 'cancelada' order by numero");
      return todas[i % todas.length].id;
    };
    const acoes = [
      (i) => comoCliente(dias[i % 3]), (i) => pelaEquipe(dias[i % 3]), async (i) => reabrir(await alguma(i)),
      async (i) => emitir(await alguma(i), dias[(i + 1) % 3]),
      async (i) => {
        const [id, dia] = [await alguma(i), dias[(i + 2) % 3]];
        return emitir(id, dia, (await outras(id, dia)).map((outra) => outra.id));
      },
      () => pessoas.admin.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos.Couve, valorCentavos: 300 }] }),
    ];
    const res = await Promise.all(Array.from({ length: 90 }, (_, i) => acoes[i % acoes.length](Math.floor(i / acoes.length))));
    const previstos = ['ok', 'NOTA_FECHADA', 'NOTA_MUDOU', 'OUTRA_NOTA_NO_DIA', 'NOTA_JA_EMITIDA', 'PRECO_MUDOU'];
    expect([...new Set(res.map(codigo))].filter((c) => !previstos.includes(c))).toEqual([]);
    const aceitos = res.map(({ body }) => body.data?.pedidoId ?? body.data?.pedido?.id).filter(Boolean);
    expect(await sql('select 1 from pedidos where id = any($1::uuid[])', [aceitos])).toHaveLength(aceitos.length);
  });
});
