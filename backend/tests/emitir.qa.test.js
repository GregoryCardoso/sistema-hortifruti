// Etapa 1.9b, além de `emitir.test.js`: corridas sem ordem combinada, quem vê o quê, três notas no dia e a v010 sobre um banco com nota em cada status.
const { randomUUID } = require('crypto');
const { DESFAZER_V010, criarBanco, pararRelogioDoRls } = require('./bancoTemporario');
const { STATUS, criarCenario } = require('./cenario');
const { FUNCIONARIO, ligar } = require('./loginApoio');
const env = require('../src/config/env');
const { createClient } = require('../src/config/database');
const { criarExemplo } = require('../src/config/exemplo');
const { migrar } = require('../src/config/migrar');
const { MIGRATIONS } = require('../src/config/migrations');
const { escrever, lerComo } = require('../src/config/transacao');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const [HOJE, D28, D29, D30, D31] = ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
const relogio = { agora: INICIO };
const pessoas = {};
const ids = {};
const lojas = {};
const ruas = {};
const vinculos = {};
let banco, sistema, caixa, erros;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  await pararRelogioDoRls(banco.pool, INICIO);
  sistema = await ligar(banco, relogio);
  pessoas.ninguem = sistema.navegador();
  pessoas.admin = await sistema.admin();
  pessoas.socio = await sistema.dentro({ nome: 'Sócio', telefone: '10900000003', papel: 'admin' });
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  for (const [quem, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
    const dados = await sistema.comoCliente(quem, telefone);
    pessoas[quem] = await sistema.dentro(dados);
    lojas[quem] = dados.clienteId;
  }
  for (const [quem, dono, rua] of [['A', 'A', 'Rua 1'], ['A2', 'A', 'Rua 2'], ['B', 'B', 'Rua 3']]) {
    ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[dono], rua]))[0].id;
  }
  for (const { id, nome } of await sql('select id, nome from perfis')) ids[nome] = id;
  caixa = (await sql("select id from unidades where nome = 'Caixa'"))[0].id;
  for (const nome of ['Tomate', 'Couve']) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    vinculos[nome] = (await sql('insert into produto_unidades (produto_id, unidade_id, principal) values ($1, $2, true) returning id', [id, caixa]))[0].id;
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  erros = jest.spyOn(console, 'error').mockImplementation(() => {});
  relogio.agora = INICIO;
  await sql('truncate notas, precos, coletas cascade');
  await sql("insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, '75.00', $2, $3)", [vinculos.Tomate, new Date(INICIO - 60_000), ids.Tio]);
});
// Vale para todos: nenhum erro que ninguém previu, nenhuma ativa a mais sem a marca, e o histórico conta a data que a nota tem.
afterEach(async () => {
  const inesperados = erros.mock.calls.map(String);
  erros.mockRestore();
  expect(inesperados).toEqual([]);
  expect(await sql("select 1 from notas where status in ('aberta', 'confirmada') and not repetida_no_dia group by cliente_id, endereco_id, data_entrega having count(*) > 1")).toEqual([]);
  expect(
    await sql(`select n.id from notas n join lateral (select data_depois from nota_historico where nota_id = n.id and data_depois is not null order by feito_em desc, id desc limit 1) h on true
               where h.data_depois <> n.data_entrega`)
  ).toEqual([]);
});

const TOMATE = (quantidade = 1) => ({ produtoUnidadeId: vinculos.Tomate, quantidade, precoCentavos: 7500 });
const corpo = (dataEntrega, dados) => ({ id: randomUUID(), dataEntrega, enderecoId: ruas.A, itens: [TOMATE()], ...dados });
const comoCliente = (dia, dados) => pessoas.A.chamar('post', '/pedidos', corpo(dia, dados));
const pelaEquipe = (dia, dados, quem = 'admin') => pessoas[quem].chamar('post', `/pedir-para/${lojas.A}/pedidos`, corpo(dia, dados));
const abrirNota = async (id) => (await pessoas.admin.chamar('get', `/notas/${id}`)).body.data.nota;
const mandar = (id, dados, quem = 'admin') => pessoas[quem].chamar('post', `/notas/${id}/confirmar`, dados);
const emitir = async (id, dataEntrega, outrasVistas) => mandar(id, { marca: (await abrirNota(id)).marca, dataEntrega, outrasVistas });
const reabrir = (id) => pessoas.admin.chamar('post', `/notas/${id}/reabrir`, {});
const outras = async (id, data) => (await pessoas.admin.chamar('get', `/notas/${id}/outras?data=${data}`)).body.data.notas;
const verPedido = async (id) => (await pessoas.A.chamar('get', `/pedidos/${id}`)).body.data.pedido;
const codigo = ({ body }) => body.error?.code ?? 'ok';
const contar = (res) => res.map(codigo).reduce((soma, c) => ({ ...soma, [c]: (soma[c] ?? 0) + 1 }), {});
const notaDe = async (pedidoId) => (await sql('select nota_id from pedidos where id = $1', [pedidoId]))[0].nota_id;
const ativas = () => sql("select id, status, data_entrega as dia, repetida_no_dia as repetida from notas where status <> 'cancelada' order by numero");
const emissoes = (id) => sql("select data_antes as de, data_depois as para, feito_por as por from nota_historico where nota_id = $1 and status_depois = 'confirmada' order by feito_em", [id]);
// Preço e quantidade de cada item, e o total de cada nota refeito a partir deles.
const conteudo = () => sql('select id, qtd_pedida, qtd_entregue, preco_unitario from pedido_itens order by id');
const totaisErrados = () =>
  sql(`select r.id from notas_resumo r where r.total <> coalesce((select sum(round(i.qtd_entregue * i.preco_unitario, 2)) from pedidos p join pedido_itens i on i.pedido_id = p.id
       where p.nota_id = r.id and p.status = 'enviado' and i.situacao = 'ok'), 0)`);
const impasses = async () => {
  // As contas chegam ao painel do banco pouco depois do fim de cada transação.
  await new Promise((resolve) => setTimeout(resolve, 1200));
  return Number((await sql('select deadlocks from pg_stat_database where datname = current_database()'))[0].deadlocks);
};
async function pedir(dia, { quem = comoCliente, ...dados } = {}) {
  const res = await quem(dia, dados);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  const id = res.body.data.pedidoId ?? res.body.data.pedido.id;
  return { id, nota: await notaDe(id) };
}
const embaralhar = (lista) => lista.map((v) => [Math.random(), v]).sort(([a], [b]) => a - b).map(([, v]) => v);
// A emissão sozinha contra vários quase nunca chega primeiro. Metade das vezes os outros saem até 40 ms depois, para os dois resultados acontecerem.
const espera = (volta) => new Promise((resolve) => setTimeout(resolve, volta % 2 ? Math.random() * 40 : 0));

describe('corridas sem ordem combinada', () => {
  test('a mesma nota para oito datas, por dois admins: uma vale, uma linha no histórico, com o autor certo', async () => {
    for (let volta = 0; volta < 6; volta += 1) {
      await sql('truncate notas cascade');
      const { nota } = await pedir(D28);
      const { marca } = await abrirNota(nota);
      const pedidos = ['2026-12-29', D30, D31, '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'].map((dia, i) => ({ dia, quem: i % 2 ? 'socio' : 'admin' }));
      const res = await Promise.all(embaralhar(pedidos).map(async (p) => ({ ...p, res: await mandar(nota, { marca, dataEntrega: p.dia }, p.quem) })));
      expect(contar(res.map((r) => r.res))).toEqual({ ok: 1, NOTA_JA_EMITIDA: 7 });
      const valeu = res.find((r) => codigo(r.res) === 'ok');
      expect(valeu.res.body.data.nota.dataEntrega).toBe(valeu.dia);
      expect(await ativas()).toEqual([{ id: nota, status: 'confirmada', dia: valeu.dia, repetida: false }]);
      expect(await emissoes(nota)).toEqual([{ de: D28, para: valeu.dia, por: ids[valeu.quem === 'socio' ? 'Sócio' : 'Tio'] }]);
    }
    expect(await impasses()).toBe(0);
  });

  test('cinco notas do mesmo endereço para o mesmo dia vazio: só a primeira entra sem o "sim"; as outras são recusadas e ficam onde estavam', async () => {
    for (let volta = 0; volta < 6; volta += 1) {
      await sql('truncate notas cascade');
      const notas = [];
      for (const dia of [D28, D29, D30, D31, '2027-01-01']) notas.push({ dia, id: (await pedir(dia)).nota });
      for (const n of notas) n.marca = (await abrirNota(n.id)).marca;
      const res = await Promise.all(notas.map((n) => mandar(n.id, { marca: n.marca, dataEntrega: '2027-01-05' })));
      expect(contar(res)).toEqual({ ok: 1, OUTRA_NOTA_NO_DIA: 4 });
      expect(await ativas()).toEqual(notas.map((n, i) => ({ id: n.id, repetida: false, ...(codigo(res[i]) === 'ok' ? { status: 'confirmada', dia: '2027-01-05' } : { status: 'aberta', dia: n.dia }) })));
    }
    expect(await impasses()).toBe(0);
  });

  test('duas trocando de data entre si, e três em roda: todas acabam certas, com ou sem o "sim"', async () => {
    for (let volta = 0; volta < 12; volta += 1) {
      await sql('truncate notas cascade');
      const dias = [D28, D29, D30].slice(0, volta % 2 ? 3 : 2);
      const notas = [];
      for (const dia of dias) notas.push({ dia, id: (await pedir(dia)).nota });
      for (const n of notas) n.marca = (await abrirNota(n.id)).marca;
      const comSim = volta % 4 < 2;
      const res = await Promise.all(
        notas.map((n, i) => {
          const destino = notas[(i + 1) % notas.length];
          return mandar(n.id, { marca: n.marca, dataEntrega: destino.dia, ...(comSim && { outrasVistas: [destino.id] }) });
        })
      );
      const agora = await ativas();
      if (comSim) {
        // Quem for depois pode encontrar uma nota que não viu: a que acabou de entrar no dia não é a vista. Por isso a recusa também vale.
        expect(Object.keys(contar(res)).filter((c) => !['ok', 'OUTRA_NOTA_NO_DIA'].includes(c))).toEqual([]);
      } else {
        // Sem o "sim", ninguém entra em dia ocupado, e nenhum fica vago: o primeiro já é recusado.
        expect(contar(res)).toEqual({ OUTRA_NOTA_NO_DIA: notas.length });
      }
      expect(agora.map(({ dia }) => dia)).toEqual(notas.map((n, i) => (codigo(res[i]) === 'ok' ? notas[(i + 1) % notas.length].dia : n.dia)));
    }
    expect(await impasses()).toBe(0);
  });

  test('emissão junto com pedidos do cliente e da equipe nas duas datas: sem o "sim", nunca duas ativas no dia', async () => {
    for (let volta = 0; volta < 24; volta += 1) {
      await sql('truncate notas cascade');
      const { nota } = await pedir(D28);
      const { marca } = await abrirNota(nota);
      const acoes = embaralhar([
        () => mandar(nota, { marca, dataEntrega: D30 }), () => comoCliente(D28), () => comoCliente(D30), () => pelaEquipe(D28), () => pelaEquipe(D30, {}, 'funcionario'), () => comoCliente(D30),
      ].map((acao, i) => [i, acao]));
      const res = [];
      await Promise.all(
        acoes.map(async ([i, acao]) => {
          if (i > 0) await espera(volta);
          res[i] = await acao();
        })
      );
      const emissao = codigo(res[0]);
      expect(['ok', 'NOTA_MUDOU', 'OUTRA_NOTA_NO_DIA']).toContain(emissao);
      expect([res[1], res[3], res[4]].map(codigo)).toEqual(['ok', 'ok', 'ok']);
      for (const r of [res[2], res[5]]) expect(['ok', 'NOTA_FECHADA']).toContain(codigo(r));
      if (codigo(res[2]) !== 'ok') expect(emissao).toBe('ok');
      expect(await sql("select data_entrega from notas where status in ('aberta', 'confirmada') group by data_entrega having count(*) > 1")).toEqual([]);
      // Cada pedido aceito está em uma nota do dia que a pessoa escolheu.
      for (const [i, dia] of [[1, D28], [2, D30], [3, D28], [4, D30], [5, D30]]) {
        if (codigo(res[i]) !== 'ok') continue;
        const id = res[i].body.data.pedidoId ?? res[i].body.data.pedido.id;
        const [{ data_entrega: onde }] = await sql('select n.data_entrega from pedidos p join notas n on n.id = p.nota_id where p.id = $1', [id]);
        expect(onde).toBe(dia);
      }
    }
    expect(await totaisErrados()).toEqual([]);
    expect(await impasses()).toBe(0);
  });

  test('alterar, cancelar, corrigir item e lançar preço junto com a emissão: o que foi emitido é o que o admin viu', async () => {
    for (let volta = 0; volta < 24; volta += 1) {
      await sql('truncate notas, precos cascade');
      await sql("insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, '75.00', $2, $3)", [vinculos.Tomate, new Date(INICIO - 60_000), ids.Tio]);
      const um = await pedir(D28, { itens: [TOMATE(4)] });
      const dois = await pedir(D28, { itens: [TOMATE(2)] });
      const pedido = await verPedido(um.id);
      const visto = await abrirNota(um.nota);
      const itemDoDois = (await verPedido(dois.id)).itens[0].id;
      const acoes = {
        emissao: () => mandar(um.nota, { marca: visto.marca, dataEntrega: D30 }),
        alterar: () => pessoas.A.chamar('put', `/pedidos/${um.id}`, { versao: pedido.versao, itens: [{ id: pedido.itens[0].id, quantidade: 3 }] }),
        cancelar: () => pessoas.A.chamar('post', `/pedidos/${dois.id}/cancelar`),
        corrigir: () => pessoas.socio.chamar('put', `/notas/itens/${itemDoDois}`, { quantidade: 1, quantidadeVista: 2, motivo: 'Faltou' }),
        preco: () => pessoas.socio.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos.Tomate, valorCentavos: 9900, vistoCentavos: 7500 }] }),
      };
      const res = {};
      await Promise.all(
        embaralhar(Object.keys(acoes)).map(async (nome) => {
          if (nome !== 'emissao') await espera(volta);
          res[nome] = await acoes[nome]();
        })
      );
      const cada = Object.fromEntries(Object.entries(res).map(([nome, r]) => [nome, codigo(r)]));
      expect(['ok', 'NOTA_MUDOU']).toContain(cada.emissao);
      expect(cada.preco).toBe('ok');
      if (cada.emissao === 'ok') {
        expect(res.emissao.body.data.nota.totalCentavos).toBe(visto.totalCentavos);
        expect([cada.alterar, cada.cancelar]).toEqual(['PEDIDO_FECHADO', 'PEDIDO_FECHADO']);
      } else {
        expect((await ativas())[0]).toMatchObject({ dia: D28, status: 'aberta' });
      }
      // Preço novo não entra em pedido já feito (RN12).
      expect((await sql('select distinct preco_unitario::text as p from pedido_itens')).map(({ p }) => p)).toEqual(['75.00']);
      expect(await totaisErrados()).toEqual([]);
    }
    expect(await impasses()).toBe(0);
  });

  test('lançar na coleta o mesmo produto escrito à mão junto com a emissão: os dois valem, sem impasse', async () => {
    const [{ id: fornecedorId }] = await sql("insert into fornecedores (nome) values ('João') returning id");
    const [{ id: pessoaId }] = await sql("select id from perfis where papel = 'admin' and nome = 'Tio'");
    for (let volta = 0; volta < 10; volta += 1) {
      await sql('truncate notas, coletas cascade');
      const { id, nota } = await pedir(D28, { itens: [], itensDigitados: [{ nome: 'gilo', unidadeId: caixa, quantidade: 2 }] });
      const [{ id: itemId }] = (await verPedido(id)).itens;
      expect(codigo(await pessoas.admin.chamar('post', `/itens-aguardando/${itemId}/aceitar`, { versao: 1 }))).toBe('ok');
      expect(codigo(await pessoas.admin.chamar('post', `/precos/itens/${itemId}`, { valorCentavos: 100 }))).toBe('ok');
      const { marca } = await abrirNota(nota);
      const [emissao, marcacao] = await Promise.all(embaralhar([0, 1]).map(async (i) => [i, await [() => mandar(nota, { marca, dataEntrega: D30 }), () => pessoas.admin.chamar('post', '/coleta/lancamentos', { id: randomUUID(), pessoaId, fornecedorId, nome: 'gilo', unidadeId: caixa, quantidade: 2, haSegundos: 0 })][i]()])).then((r) => r.sort(([a], [b]) => a - b).map(([, v]) => v));
      expect([codigo(emissao), codigo(marcacao)]).toEqual(['ok', 'ok']);
      expect(await sql('select data_entrega as dia, quantidade::int as qtd from coletas')).toEqual([{ dia: null, qtd: 2 }]);
      expect(await ativas()).toMatchObject([{ status: 'confirmada', dia: D30 }]);
    }
    expect(await impasses()).toBe(0);
  });

  test('preço que faltava lançado junto com a emissão: emite com ele ou recusa, nunca sem preço', async () => {
    for (let volta = 0; volta < 8; volta += 1) {
      await sql('truncate notas, precos cascade');
      const { nota } = await pedir(D28, { itens: [{ produtoUnidadeId: vinculos.Couve, quantidade: 3 }] });
      const { marca } = await abrirNota(nota);
      const [emissao, preco] = await Promise.all([
        mandar(nota, { marca, dataEntrega: D30 }), pessoas.socio.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos.Couve, valorCentavos: 300 }] }),
      ]);
      expect(codigo(preco)).toBe('ok');
      expect(['NOTA_COM_PENDENCIA', 'NOTA_MUDOU']).toContain(codigo(emissao));
      expect((await abrirNota(nota)).totalCentavos).toBe(900);
      expect(await ativas()).toMatchObject([{ status: 'aberta', dia: D28 }]);
      expect(codigo(await emitir(nota, D30))).toBe('ok');
    }
  });

  test('150 ações misturadas em dois endereços, sem nenhum "sim": uma ativa por dia, sem impasse, sem perder pedido', async () => {
    const dias = [D28, D29, D30, D31];
    const sortear = (lista) => lista[Math.floor(Math.random() * lista.length)];
    await pedir(D28);
    await pedir(D30, { enderecoId: ruas.A2 });
    const qualquer = async () => sortear(await sql("select id from notas where status <> 'cancelada'"))?.id;
    const itens = () => sql("select i.id, i.pedido_id, i.qtd_entregue from pedido_itens i join pedidos p on p.id = i.pedido_id where p.status = 'enviado'");
    const onde = () => ({ enderecoId: sortear([ruas.A, ruas.A2]) });
    const acoes = [
      () => comoCliente(sortear(dias), onde()), () => pelaEquipe(sortear(dias), onde()), async () => emitir(await qualquer(), sortear(dias)), async () => emitir(await qualquer(), sortear(dias)),
      async () => reabrir(await qualquer()),
      async () => {
        const alvo = sortear(await itens());
        const pedido = await verPedido(alvo.pedido_id);
        return pessoas.A.chamar('put', `/pedidos/${alvo.pedido_id}`, { versao: pedido.versao, itens: pedido.itens.map(({ id }) => ({ id, quantidade: 2 })) });
      },
      async () => pessoas.A.chamar('post', `/pedidos/${sortear(await itens()).pedido_id}/cancelar`),
      async (i) => pessoas.socio.chamar('post', '/precos', { precos: [{ produtoUnidadeId: vinculos.Couve, valorCentavos: 300 + i }] }),
      async () => outras(await qualquer(), sortear(dias)).then(() => ({ body: {} })),
    ];
    const res = [];
    for (let leva = 0; leva < 5; leva += 1) res.push(...(await Promise.all(Array.from({ length: 30 }, (_, i) => acoes[i % acoes.length](leva * 100 + i)))));
    expect(res.filter((r) => r.status >= 500).map((r) => r.body)).toEqual([]);
    expect(await sql("select 1 from notas where status in ('aberta', 'confirmada') group by endereco_id, data_entrega having count(*) > 1")).toEqual([]);
    expect(await sql('select 1 from notas where repetida_no_dia')).toEqual([]);
    const aceitos = res.map(({ body }) => body.data?.pedidoId ?? body.data?.pedido?.id).filter(Boolean);
    expect(await sql('select id from pedidos where id = any($1::uuid[])', [[...new Set(aceitos)]])).toHaveLength(new Set(aceitos).size);
    expect(await totaisErrados()).toEqual([]);
    expect(contar(res).ok).toBeGreaterThan(30);
    expect(await impasses()).toBe(0);
  });
});

describe('três notas no mesmo dia', () => {
  test('cada uma com o seu "sim"; pedidos vão para a que já era do dia; cancelada, vão para a próxima, e nenhuma muda a outra', async () => {
    const doDia = await pedir(D31);
    const [um, dois] = [await pedir(D28), await pedir(D29)];
    expect(codigo(await emitir(doDia.nota, D31))).toBe('ok');
    expect(codigo(await emitir(um.nota, D31, [doDia.nota]))).toBe('ok');
    expect(codigo(await emitir(dois.nota, D31, [doDia.nota]))).toBe('OUTRA_NOTA_NO_DIA');
    expect(codigo(await emitir(dois.nota, D31, [doDia.nota, um.nota]))).toBe('ok');
    const itens = await conteudo();
    expect(codigo(await comoCliente(D31))).toBe('NOTA_FECHADA');
    const daEquipe = await pedir(D31, { quem: pelaEquipe });
    expect(daEquipe.nota).toBe(doDia.nota);
    expect(await ativas()).toMatchObject([{ status: 'aberta', repetida: false }, { status: 'confirmada', repetida: true }, { status: 'confirmada', repetida: true }]);
    // Cancelada a do dia, o cliente continua sem criar outra, e a equipe reabre uma das que ficaram.
    const { marca } = await abrirNota(doDia.nota);
    expect(codigo(await pessoas.admin.chamar('post', `/notas/${doDia.nota}/cancelar`, { marca, motivo: 'Desistiu' }))).toBe('ok');
    expect(codigo(await comoCliente(D31))).toBe('NOTA_FECHADA');
    expect((await pedir(D31, { quem: pelaEquipe })).nota).toBe(um.nota);
    expect((await pedir(D31)).nota).toBe(um.nota);
    expect(await ativas()).toMatchObject([{ id: um.nota, status: 'aberta' }, { id: dois.nota, status: 'confirmada' }]);
    // O que já existia não mudou de preço nem de quantidade.
    expect((await conteudo()).filter(({ id }) => itens.some((i) => i.id === id))).toEqual(itens);
  });

  test('reabrir as três e emitir cada uma de volta no próprio dia não pergunta; tirar uma do dia limpa a marca só dela', async () => {
    const [doDia, um, dois] = [await pedir(D31), await pedir(D28), await pedir(D29)];
    await emitir(um.nota, D31, [doDia.nota]);
    await emitir(dois.nota, D31, [doDia.nota, um.nota]);
    for (const n of [um, dois]) expect(codigo(await reabrir(n.nota))).toBe('ok');
    for (const n of [dois, doDia, um]) expect(codigo(await emitir(n.nota, D31))).toBe('ok');
    await reabrir(doDia.nota);
    expect(codigo(await emitir(doDia.nota, D28))).toBe('ok');
    expect(await ativas()).toEqual([
      { id: doDia.nota, status: 'confirmada', dia: D28, repetida: false }, { id: um.nota, status: 'confirmada', dia: D31, repetida: true }, { id: dois.nota, status: 'confirmada', dia: D31, repetida: true },
    ]);
    // Voltar precisa do "sim" de novo, com as duas.
    await reabrir(doDia.nota);
    expect(codigo(await emitir(doDia.nota, D31))).toBe('OUTRA_NOTA_NO_DIA');
    expect(codigo(await emitir(doDia.nota, D31, [um.nota, dois.nota]))).toBe('ok');
  });

  test('vinte pedidos do cliente com duas emitidas, e vinte com todas já entregues: nenhum cria nota', async () => {
    const [doDia, um] = [await pedir(D31), await pedir(D28)];
    await emitir(doDia.nota, D31);
    await emitir(um.nota, D31, [doDia.nota]);
    for (const entregue of [false, true]) {
      if (entregue) await sql("update notas set status = 'entregue', entregue_por = $1, entregue_em = now()", [ids.Tio]);
      const res = await Promise.all(Array.from({ length: 20 }, () => comoCliente(D31)));
      expect(contar(res)).toEqual({ NOTA_FECHADA: 20 });
      expect(await ativas()).toHaveLength(2);
    }
  });
});

describe('quem vê e quem pode', () => {
  const chavesDe = (valor, achadas = new Set()) => {
    if (valor && typeof valor === 'object') {
      for (const [chave, dentro] of Object.entries(valor)) {
        if (!Array.isArray(valor)) achadas.add(chave);
        chavesDe(dentro, achadas);
      }
    }
    return achadas;
  };

  test('as duas rotas dão 403 a cliente e funcionário, também com nota própria, dados errados ou nota que não existe, e nada é gravado', async () => {
    const minha = await pedir(D28);
    const outra = await pedir(D30);
    const { marca } = await abrirNota(minha.nota);
    const antes = await Promise.all([ativas(), sql('select * from nota_historico order by id')]);
    for (const [quem, status] of [['A', 403], ['B', 403], ['funcionario', 403], ['ninguem', 401]]) {
      for (const nota of [minha.nota, randomUUID(), 'abc']) {
        for (const res of [
          await mandar(nota, { marca, dataEntrega: D30, outrasVistas: [outra.nota] }, quem), await mandar(nota, { marca }, quem), await mandar(nota, { qualquer: 1 }, quem),
          await pessoas[quem].chamar('get', `/notas/${nota}/outras?data=${D30}`), await pessoas[quem].chamar('get', `/notas/${nota}/outras`),
        ]) {
          expect([quem, res.status]).toEqual([quem, status]);
          expect(res.body.data).toBeUndefined();
          expect(JSON.stringify(res.body)).not.toContain(outra.nota);
        }
      }
    }
    expect(await Promise.all([ativas(), sql('select * from nota_historico order by id')])).toEqual(antes);
  });

  test('outro cliente não vê a nota emitida, a mudança nem as duas do dia, pela API e pelo banco', async () => {
    const [doDia, trazida] = [await pedir(D30), await pedir(D28)];
    expect(codigo(await emitir(trazida.nota, D30, [doDia.nota]))).toBe('ok');
    for (const { id } of [doDia, trazida]) expect((await pessoas.B.chamar('get', `/pedidos/${id}`)).status).toBe(404);
    expect((await pessoas.B.chamar('get', '/pedidos')).body.data.pedidos).toEqual([]);
    expect((await pessoas.B.chamar('get', '/inicio')).body.data.proximasEntregas).toEqual([]);
    const ler = (quem, tabela) => lerComo(banco.pool, ids[quem], async (db) => (await db.query(`select * from ${tabela}`)).rows.length);
    for (const tabela of ['notas', 'notas_resumo', 'nota_historico', 'pedidos', 'pedido_itens']) {
      expect([tabela, await ler('B', tabela)]).toEqual([tabela, 0]);
      expect(await ler('A', tabela)).toBeGreaterThan(0);
    }
    // Pelo papel de leitura ninguém muda data, marca nem histórico, nem o admin.
    for (const quem of ['A', 'Ana', 'Tio']) {
      for (const comando of [`update notas set data_entrega = '${D31}'`, 'update notas set repetida_no_dia = true', 'delete from nota_historico']) {
        await expect(lerComo(banco.pool, ids[quem], (db) => db.query(comando))).rejects.toMatchObject({ code: expect.stringMatching(/^(25006|42501)$/) });
      }
    }
  });

  test('nenhuma resposta traz telefone ou documento, e o cliente não recebe autor, marca nem o outro número de nota', async () => {
    const [doDia, trazida] = [await pedir(D30), await pedir(D28)];
    const lista = await pessoas.admin.chamar('get', `/notas/${trazida.nota}/outras?data=${D30}`);
    expect(Object.keys(lista.body.data.notas[0]).sort()).toEqual(['id', 'numero', 'status', 'totalCentavos']);
    const emitida = await emitir(trazida.nota, D30, [doDia.nota]);
    const doAdmin = [lista, emitida, await pessoas.admin.chamar('get', '/painel/pedidos')];
    const doCliente = [await pessoas.A.chamar('get', `/pedidos/${trazida.id}`), await pessoas.A.chamar('get', '/pedidos'), await pessoas.A.chamar('get', '/inicio')];
    const doFuncionario = [await pessoas.funcionario.chamar('get', `/painel?data=${D28}`), await pessoas.funcionario.chamar('get', `/painel/notas/${trazida.nota}`)];
    for (const res of [...doAdmin, ...doCliente, ...doFuncionario]) {
      expect([...chavesDe(res.body)].filter((chave) => /telefone|documento|cpf|cnpj/i.test(chave))).toEqual([]);
      expect(JSON.stringify(res.body)).not.toMatch(/109000000\d\d/);
    }
    for (const res of [...doCliente, ...doFuncionario]) {
      expect([...chavesDe(res.body)].filter((chave) => ['por', 'marca', 'historico', 'repetidaNoDia', 'dataAntes', 'criadoPor'].includes(chave))).toEqual([]);
      expect(JSON.stringify(res.body)).not.toContain('Tio');
    }
    expect((await verPedido(trazida.id)).dataMudou).toEqual({ de: D28, para: D30 });
  });

  test('o funcionário não vê a data nova de nota adiada para longe, nem pelo banco', async () => {
    const { nota } = await pedir(D28);
    const ve = () => lerComo(banco.pool, ids.Ana, async (db) => (await db.query('select data_entrega as dia from notas where id = $1', [nota])).rows);
    expect(await ve()).toEqual([{ dia: D28 }]);
    await emitir(nota, D31);
    expect(await ve()).toEqual([]);
    expect((await pessoas.funcionario.chamar('get', `/painel/notas/${nota}`)).status).toBe(404);
  });
});

describe('repetição e tempo', () => {
  test('resposta perdida: repetir igual devolve a nota, também com outra nota que surgiu depois no dia', async () => {
    const { nota } = await pedir(D28);
    const { marca } = await abrirNota(nota);
    const envio = { marca, dataEntrega: D30, outrasVistas: [] };
    expect(codigo(await mandar(nota, envio))).toBe('ok');
    const segunda = await pedir(D29);
    expect(codigo(await emitir(segunda.nota, D30, [nota]))).toBe('ok');
    const antes = await sql('select * from nota_historico order by id');
    expect((await mandar(nota, envio)).body.data.nota).toMatchObject({ status: 'confirmada', dataEntrega: D30 });
    expect(await sql('select * from nota_historico order by id')).toEqual(antes);
  });

  test('tela aberta antes da meia-noite: "hoje" que virou ontem é recusado como data nova, e a data da própria nota continua valendo', async () => {
    const [doDia, outra] = [await pedir(HOJE, { quem: pelaEquipe }), await pedir(D28)];
    const [um, dois] = [await abrirNota(doDia.nota), await abrirNota(outra.nota)];
    relogio.agora = Date.parse('2026-12-28T03:00:00Z');
    expect(codigo(await mandar(outra.nota, { marca: dois.marca, dataEntrega: HOJE, outrasVistas: [doDia.nota] }))).toBe('DATA_INVALIDA');
    expect(codigo(await mandar(doDia.nota, { marca: um.marca, dataEntrega: HOJE }))).toBe('ok');
    expect(await ativas()).toMatchObject([{ status: 'confirmada', dia: HOJE }, { status: 'aberta', dia: D28 }]);
  });

  test('outro admin mudou a data e reabriu: a tela antiga não desfaz, com data ou sem', async () => {
    const { nota } = await pedir(D28);
    const { marca } = await abrirNota(nota);
    expect(codigo(await mandar(nota, { marca, dataEntrega: D30 }, 'socio'))).toBe('ok');
    await reabrir(nota);
    for (const dados of [{}, { dataEntrega: D28 }, { dataEntrega: D30 }, { dataEntrega: D31 }]) expect(codigo(await mandar(nota, { marca, ...dados }))).toBe('NOTA_MUDOU');
    expect(await ativas()).toMatchObject([{ status: 'aberta', dia: D30 }]);
  });
});

describe('v010 sobre a v9', () => {
  const TABELAS = ['clientes', 'perfis', 'enderecos', 'notas', 'pedidos', 'pedido_itens', 'pedido_versoes', 'nota_edicoes', 'nota_historico', 'nota_fotos', 'pagamentos', 'pagamento_notas', 'coletas', 'notas_resumo'];

  test('com os dados de exemplo e com nota em cada status e dia: nada muda, cada um lê o mesmo, e o que era recusado continua', async () => {
    const velho = await criarBanco();
    try {
      const config = { ...env.db, database: velho.nome };
      await criarExemplo(config);
      // Antes de voltar: o cenário preenche também as tabelas de depois da v010.
      const cenario = await escrever(velho.pool, criarCenario);
      await velho.pool.query(`${DESFAZER_V010} delete from migracoes where versao >= 10`);
      const NOVAS = ['repetida_no_dia', 'data_antes', 'data_depois'];
      const semNovas = (linha) => Object.fromEntries(Object.entries(linha).filter(([coluna]) => !NOVAS.includes(coluna)));
      const retrato = () => Promise.all(TABELAS.map(async (t) => (await velho.pool.query(`select * from ${t} order by id`)).rows.map(semNovas)));
      const leituras = () =>
        Promise.all(
          cenario.viewers.filter(({ id }) => id).map(({ id }) =>
            lerComo(velho.pool, id, async (db) => {
              const lidas = [];
              for (const t of ['notas', 'nota_historico', 'notas_resumo']) lidas.push((await db.query(`select id from ${t} order by id`)).rows.length);
              return lidas;
            })
          )
        );
      const [antes, lidasAntes] = [await retrato(), await leituras()];
      expect([...new Set(antes[TABELAS.indexOf('notas')].map(({ status }) => status))].sort()).toEqual([...STATUS].sort());
      const client = createClient(config);
      await client.connect();
      try {
        expect((await migrar(client, MIGRATIONS.slice(0, 10))).aplicadas).toEqual([10]);
        expect((await migrar(client, MIGRATIONS.slice(0, 10))).aplicadas).toEqual([]);
      } finally {
        await client.end();
      }
      expect(await retrato()).toEqual(antes);
      expect(await leituras()).toEqual(lidasAntes);
      const { rows: marcadas } = await velho.pool.query('select 1 from notas where repetida_no_dia union all select 1 from nota_historico where data_antes is not null or data_depois is not null');
      expect(marcadas).toEqual([]);
      // Pelo banco: outra ativa no lugar de cada ativa é recusada, e no lugar das outras, não.
      for (const status of STATUS) {
        const copiar = () =>
          velho.pool.query(
            "insert into notas (cliente_id, endereco_id, data_entrega) select cliente_id, endereco_id, data_entrega from notas where status = $1 and endereco_id in (select id from enderecos where descricao = $1::text) limit 1 returning id",
            [status]
          );
        if (['aberta', 'confirmada'].includes(status)) await expect(copiar()).rejects.toMatchObject({ code: '23505', constraint: 'nota_unica_do_dia' });
        else expect((await copiar()).rowCount).toBe(1);
      }
    } finally {
      await velho.apagar();
    }
  });
});
