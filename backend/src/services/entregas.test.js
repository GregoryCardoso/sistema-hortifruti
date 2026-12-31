// Entregas e a saída para a rota (seção 4), pela API e com banco de verdade: quem vê o quê, tudo ou nada, repetição e uso simultâneo.
const { randomUUID } = require('crypto');
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { criarBanco, pararRelogioDoRls } = require('../../tests/bancoTemporario');
const { criarCenario, deveVer } = require('../../tests/cenario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { escrever } = require('../config/transacao');
const { somarDias } = require('../lib/datas');
const { montarJpeg } = require('../lib/jpegDeTeste');
const entregaService = require('./entregaService');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const HOJE = '2026-12-27';
const codigo = ({ body }) => body.error?.code ?? 'ok';

// Cada status, de anteontem a depois de amanhã, em três clientes.
describe('quem alcança cada nota', () => {
  let banco;
  let cenario;
  let contexto;
  let situacao;
  beforeAll(async () => {
    banco = await criarBanco();
    await pararRelogioDoRls(banco.pool, INICIO);
    cenario = await escrever(banco.pool, (db) => criarCenario(db, new Date(INICIO)));
    contexto = { pool: banco.pool, now: () => new Date(INICIO) };
    situacao = new Map((await banco.pool.query('select id, status from notas')).rows.map(({ id, status }) => [id, status]));
  });
  afterAll(() => banco?.apagar());

  const todas = () => cenario.linhas.notas.map(({ chave }) => chave).sort();
  const doFuncionario = () => cenario.linhas.notas.filter((linha) => deveVer(cenario.viewer.funcionario1, 'notas', linha)).map(({ chave }) => chave).sort();
  const aEntregar = (ids) => ids.filter((id) => ['confirmada', 'em_rota'].includes(situacao.get(id)));
  async function conferir(usuario, esperadas) {
    const { emRota, paraSair } = await entregaService.ver(contexto, usuario);
    expect([...emRota, ...paraSair].map(({ id }) => id).sort()).toEqual(aEntregar(esperadas));
    const abertas = [];
    for (const id of todas()) {
      try {
        abertas.push((await entregaService.buscar(contexto, usuario, id)).id);
      } catch (err) {
        expect(err).toMatchObject({ status: 404, code: 'NOTA_NAO_ENCONTRADA' });
      }
    }
    expect(abertas).toEqual(esperadas);
  }

  test('funcionário só na janela da seção 2, com o RLS e também só pelo service; admin, todas', async () => {
    const funcionario = { id: cenario.viewer.funcionario1.id, papel: 'funcionario' };
    expect(doFuncionario()).toHaveLength(42);
    expect(aEntregar(doFuncionario()).length).toBeGreaterThan(0);
    await conferir(funcionario, doFuncionario());
    const { rows: [admin] } = await banco.pool.query("select id, papel from perfis where papel = 'admin' and ativo limit 1");
    await conferir(admin, todas());
    const { rows: [{ qual }] } = await banco.pool.query("select qual from pg_policies where policyname = 'ler' and tablename = 'notas'");
    try {
      await banco.pool.query('alter policy ler on notas using (true)');
      await conferir(funcionario, doFuncionario());
    } finally {
      await banco.pool.query(`alter policy ler on notas using (${qual})`);
    }
  });

  test('funcionário não tira do galpão a nota que não vê, e nada muda', async () => {
    const funcionario = { id: cenario.viewer.funcionario1.id, papel: 'funcionario' };
    const suas = new Set(doFuncionario());
    const fora = aEntregar(todas()).filter((id) => !suas.has(id) && situacao.get(id) === 'confirmada');
    const dentro = aEntregar([...suas]).find((id) => situacao.get(id) === 'confirmada');
    expect(fora.length).toBeGreaterThan(0);
    for (const id of fora) await expect(entregaService.sair(contexto, funcionario, { notas: [dentro, id] })).rejects.toMatchObject({ status: 404, code: 'NOTA_NAO_ENCONTRADA' });
    const { rows } = await banco.pool.query('select id, status from notas');
    expect(new Map(rows.map(({ id, status }) => [id, status]))).toEqual(situacao);
  });
});

describe('a rota', () => {
  const relogio = { agora: INICIO };
  const TELEFONE = '10900000011';
  const DOCUMENTO = '12345678000199';
  const pessoas = {};
  const ids = {};
  let banco;
  let sistema;
  let loja;
  let rua;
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
    const dados = await sistema.comoCliente('A', TELEFONE);
    pessoas.A = await sistema.dentro(dados);
    loja = dados.clienteId;
    for (const { id, papel } of await sql('select id, papel from perfis')) ids[papel] = id;
    await sql('update clientes set documento = $1 where id = $2', [DOCUMENTO, loja]);
    rua = (await sql("insert into enderecos (cliente_id, descricao, referencia) values ($1, 'Rua de A', 'Portão azul') returning id", [loja]))[0].id;
    const [{ id: produto }] = await sql("insert into produtos (nome) values ('Tomate') returning id");
    vinculo = (await sql("insert into produto_unidades (produto_id, unidade_id, principal) select $1, id, true from unidades where nome = 'Caixa' returning id", [produto]))[0].id;
    await sql("insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, '75.00', $2, $3)", [vinculo, new Date(INICIO - 60_000), ids.admin]);
  });
  afterAll(async () => {
    await sistema?.desligar();
    await banco?.apagar();
  });
  beforeEach(async () => {
    erros = jest.spyOn(console, 'error').mockImplementation(() => {});
    relogio.agora = INICIO;
    await sql('truncate notas cascade');
  });
  // Nenhum erro que ninguém previu: um 40P01 apareceria aqui.
  afterEach(() => {
    const inesperados = erros.mock.calls.map(String);
    erros.mockRestore();
    expect(inesperados).toEqual([]);
  });

  // Uma nota com um pedido de duas caixas. Entregue, com a hora dada.
  async function criarNota({ dia = 0, status = 'confirmada', entregueEm = null, repetida = false } = {}) {
    const [nota] = await sql(
      `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_em, entregue_por, repetida_no_dia, confirmada_por, confirmada_em)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id, numero::int`,
      [loja, rua, somarDias(HOJE, dia), status, entregueEm, entregueEm && ids.funcionario, repetida, status === 'aberta' ? null : ids.admin, status === 'aberta' ? null : new Date(INICIO)]
    );
    const [{ id: pedido }] = await sql('insert into pedidos (id, nota_id, criado_por) values ($1, $2, $3) returning id', [randomUUID(), nota.id, ids.cliente]);
    await sql(
      `insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario) values ($1, $2, 'Tomate', 'Caixa', 2, 2, 75)`,
      [pedido, vinculo]
    );
    return nota;
  }
  const ver = async (quem) => (await pessoas[quem].chamar('get', '/entregas')).body.data;
  const sair = (notas, quem = 'funcionario') => pessoas[quem].chamar('post', '/entregas/sair', { notas });
  const passos = () => sql('select nota_id, status_antes, status_depois, feito_por, automatico from nota_historico order by feito_em, id');
  const statusDe = async (id) => (await sql('select status from notas where id = $1', [id]))[0].status;
  const numerada = ({ numero }) => String(numero).padStart(4, '0');

  test('as três listas, em ordem; a entregue vale pelo dia em que foi entregue em São Paulo', async () => {
    const amanha = await criarNota({ dia: 1 });
    const hoje = await criarNota();
    const atrasada = await criarNota({ dia: -3 });
    const longe = await criarNota({ dia: 5 });
    const rota = await criarNota({ dia: -1, status: 'em_rota' });
    await criarNota({ status: 'aberta', dia: 2 });
    const entregue = (dia, em) => criarNota({ dia, status: 'entregue', entregueEm: new Date(em) });
    await entregue(0, '2026-12-27T02:59:59.999Z');
    await entregue(1, '2026-12-28T03:00:00Z');
    const tarde = await entregue(0, '2026-12-27T17:00:00Z');
    const cedo = await entregue(1, '2026-12-27T03:00:00Z');
    const antiga = await entregue(-1, '2026-12-27T12:00:00Z');
    const idsDe = (dados) => [dados.emRota, dados.paraSair, dados.entreguesHoje].map((notas) => notas.map(({ id }) => id));
    const doAdmin = await ver('admin');
    expect([doAdmin.hoje, doAdmin.amanha]).toEqual([HOJE, '2026-12-28']);
    expect(idsDe(doAdmin)).toEqual([[rota.id], [atrasada.id, hoje.id, amanha.id, longe.id], [cedo.id, antiga.id, tarde.id]]);
    // Para o funcionário, a atrasada some ao ser entregue (seção 2).
    expect(idsDe(await ver('funcionario'))).toEqual([[rota.id], [atrasada.id, hoje.id, amanha.id], [cedo.id, tarde.id]]);
    expect(doAdmin.emRota[0]).toEqual({ id: rota.id, numero: rota.numero, cliente: 'Loja de A', endereco: 'Rua de A', dataEntrega: '2026-12-26', status: 'em_rota', totalCentavos: 15000, pendencias: 0, saldoCentavos: 15000, situacaoPagamento: 'pendente' });
  });

  test('`notas`: inteiras e iguais às da tela, só em rota e emitidas até amanhã, na janela de cada um', async () => {
    const amanha = await criarNota({ dia: 1 });
    const hoje = await criarNota();
    const longe = await criarNota({ dia: 5 });
    const rotaLonge = await criarNota({ dia: 4, status: 'em_rota' });
    const rota = await criarNota({ dia: -1, status: 'em_rota' });
    await criarNota({ status: 'aberta', dia: 2 });
    await criarNota({ dia: 1, status: 'entregue', entregueEm: new Date(INICIO - 1000) });
    const esperadas = { admin: [rota, rotaLonge, hoje, amanha], funcionario: [rota, hoje, amanha] };
    for (const [quem, quais] of Object.entries(esperadas)) {
      const dados = await ver(quem);
      expect(dados.notas.map(({ id }) => id)).toEqual(quais.map(({ id }) => id));
      expect(JSON.stringify(dados).includes(longe.id)).toBe(quem === 'admin');
      for (const nota of dados.notas) expect(nota).toEqual((await pessoas[quem].chamar('get', `/entregas/${nota.id}`)).body.data.nota);
    }
    expect((await pessoas.A.chamar('get', '/entregas')).status).toBe(403);
    expect((await pessoas.ninguem.chamar('get', '/entregas')).status).toBe(401);
  });

  test('101 notas para sair: vêm todas, mas não saem de uma vez', async () => {
    await sql("insert into enderecos (cliente_id, descricao) select $1, 'Muitas ' || g from generate_series(1, 101) g", [loja]);
    await sql("insert into notas (cliente_id, endereco_id, data_entrega, status) select $1, id, $2, 'confirmada' from enderecos where descricao like 'Muitas %'", [loja, HOJE]);
    const comeco = performance.now();
    const { paraSair, notas } = await ver('funcionario');
    expect(performance.now() - comeco).toBeLessThan(2000);
    expect([paraSair.length, notas.length]).toEqual([101, 100]);
    const muitas = await sair(paraSair.map(({ id }) => id));
    expect([muitas.status, codigo(muitas), muitas.body.error.field]).toEqual([400, 'CAMPO_INVALIDO', 'notas']);
    expect((await sair(paraSair.slice(1).map(({ id }) => id))).body.data).toEqual({ sairam: 100 });
  });

  test('a nota aberta tem a referência e a marca, sem telefone, documento, autor nem histórico', async () => {
    const { id } = await criarNota();
    for (const quem of ['funcionario', 'admin']) {
      const res = await pessoas[quem].chamar('get', `/entregas/${id}`);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body.data.nota).sort()).toEqual(
        ['cliente', 'dataEntrega', 'endereco', 'entregueEm', 'fotos', 'id', 'marca', 'motivoCancelamento', 'numero', 'pagoCentavos', 'pedidos', 'pendencias', 'referencia', 'saldoCentavos', 'semItens', 'situacaoPagamento', 'status', 'totalCentavos'].sort()
      );
      expect(res.body.data.nota.referencia).toBe('Portão azul');
      const texto = JSON.stringify([res.body, await ver(quem)]);
      expect(texto).not.toMatch(/telefone|documento|criadoPor|"por"|historico|versao/i);
      for (const proibido of [TELEFONE, DOCUMENTO, ids.cliente, ids.admin]) expect(texto).not.toContain(proibido);
    }
    // A marca é a mesma que o admin manda ao emitir e ao cancelar.
    const doAdmin = (await pessoas.admin.chamar('get', `/notas/${id}`)).body.data.nota;
    expect((await pessoas.funcionario.chamar('get', `/entregas/${id}`)).body.data.nota.marca).toBe(doAdmin.marca);
  });

  test('três saem de uma vez, com autor e hora da sessão; repetir não grava nada', async () => {
    const notas = [await criarNota(), await criarNota({ dia: 1 }), await criarNota({ dia: -2 })].map(({ id }) => id);
    const res = await sair([...notas, notas[0].toUpperCase()]);
    expect([res.status, res.body.data]).toEqual([200, { sairam: 3 }]);
    for (const id of notas) expect(await statusDe(id)).toBe('em_rota');
    const gravados = await passos();
    expect(gravados.map(({ nota_id: id }) => id).sort()).toEqual([...notas].sort());
    for (const passo of gravados) expect(passo).toMatchObject({ status_antes: 'confirmada', status_depois: 'em_rota', feito_por: ids.funcionario, automatico: false });
    expect((await sql('select feito_em from nota_historico')).every(({ feito_em: em }) => em.getTime() === INICIO)).toBe(true);
    expect((await sair(notas, 'admin')).body.data).toEqual({ sairam: 0 });
    expect(await passos()).toHaveLength(3);
  });

  test('uma que não pode sair no meio da lista: nenhuma sai, e a mensagem diz o número', async () => {
    const [boa, cancelada] = [await criarNota(), await criarNota({ dia: 1 })];
    await sql("update notas set status = 'cancelada', motivo_cancelamento = 'x' where id = $1", [cancelada.id]);
    const aberta = await criarNota({ dia: 1, status: 'aberta' });
    const entregue = await criarNota({ dia: 1, status: 'entregue', entregueEm: new Date(INICIO) });
    for (const ruim of [aberta, cancelada, entregue]) {
      const { status, body } = await sair([boa.id, ruim.id]);
      expect([status, body.error]).toEqual([409, { code: 'NOTA_NAO_SAI', field: 'notas', message: `A nota ${numerada(ruim)} não está mais emitida. Nenhuma saiu. Confira a lista e tente de novo.` }]);
    }
    const duas = await sair([entregue.id, boa.id, aberta.id]);
    expect(duas.body.error.message).toBe(`As notas ${numerada(aberta)} e ${numerada(entregue)} não estão mais emitidas. Nenhuma saiu. Confira a lista e tente de novo.`);
    const sumida = await sair([boa.id, randomUUID()]);
    expect([sumida.status, codigo(sumida)]).toEqual([404, 'NOTA_NAO_ENCONTRADA']);
    expect(await statusDe(boa.id)).toBe('confirmada');
    expect(await passos()).toEqual([]);
  });

  test('corpo errado é recusado', async () => {
    const { id } = await criarNota();
    for (const corpo of [{ notas: [] }, { notas: ['x'] }, { notas: [id, 5] }, { notas: id }, { notas: null }, {}, { notas: [id], feitoPor: ids.admin }]) {
      expect([corpo, (await pessoas.funcionario.chamar('post', '/entregas/sair', corpo)).status]).toEqual([corpo, 400]);
    }
    expect(await statusDe(id)).toBe('confirmada');
  });

  test('quem não é da equipe não entra', async () => {
    const { id } = await criarNota();
    for (const [quem, status] of [['ninguem', 401], ['A', 403]]) {
      const res = [await pessoas[quem].chamar('get', '/entregas'), await pessoas[quem].chamar('get', `/entregas/${id}`), await sair([id], quem)];
      expect([quem, res.map((r) => r.status)]).toEqual([quem, [status, status, status]]);
    }
    for (const errado of ['x', randomUUID()]) expect((await pessoas.admin.chamar('get', `/entregas/${errado}`)).status).toBe(404);
    expect(await statusDe(id)).toBe('confirmada');
  });

  describe('ao mesmo tempo', () => {
    // Uma transação de fora segura as notas; as ações formam fila na ordem dada, e só então ela solta.
    async function emFila(acoes) {
      const db = await banco.pool.connect();
      try {
        await db.query('begin');
        await db.query('select 1 from notas for update');
        const res = [];
        for (const [i, acao] of acoes.entries()) {
          res.push(acao().then((r) => r));
          for (let vez = 0; ; vez += 1) {
            const [{ n }] = await sql("select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'");
            if (n > i) break;
            if (vez > 300) throw new Error('a ação não entrou na fila');
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
        }
        await db.query('commit');
        return await Promise.all(res);
      } finally {
        db.release(true);
      }
    }
    const NOTA = async (id) => (await pessoas.admin.chamar('get', `/notas/${id}`)).body.data.nota;

    test('dez envios iguais: três linhas no histórico', async () => {
      const notas = [await criarNota(), await criarNota({ dia: 1 }), await criarNota({ dia: -1 })].map(({ id }) => id);
      const res = await Promise.all(Array.from({ length: 10 }, (_, i) => sair(i % 2 ? notas : [...notas].reverse(), i % 3 ? 'funcionario' : 'admin')));
      expect(res.map(codigo)).toEqual(Array(10).fill('ok'));
      expect(res.reduce((soma, { body }) => soma + body.data.sairam, 0)).toBe(3);
      expect(await passos()).toHaveLength(3);
    });

    // O outro na frente e a saída na frente: o que cada um responde, e como a nota fica.
    test.each([
      ['reabrir', (nota) => pessoas.admin.chamar('post', `/notas/${nota.id}/reabrir`, {}), ['ok', 'NOTA_NAO_SAI', 'aberta'], ['STATUS_NAO_PERMITE', 'ok', 'em_rota']],
      ['cancelar', (nota) => pessoas.admin.chamar('post', `/notas/${nota.id}/cancelar`, { marca: nota.marca, motivo: 'Desistiu' }), ['ok', 'NOTA_NAO_SAI', 'cancelada'], ['ok', 'ok', 'cancelada']],
      ['editar item', (nota) => pessoas.admin.chamar('put', `/notas/itens/${nota.pedidos[0].itens[0].id}`, { quantidade: 1, quantidadeVista: 2, precoVistoCentavos: 7500, motivo: 'Faltou' }), ['ok', 'ok', 'em_rota'], ['ok', 'ok', 'em_rota']],
    ])('admin a %s', async (_nome, acao, outroAntes, saidaAntes) => {
      for (const [ordem, esperado] of [['outro', outroAntes], ['saida', saidaAntes]]) {
        await sql('truncate notas cascade');
        const { id } = await criarNota();
        const nota = await NOTA(id);
        const acoes = [() => acao(nota), () => sair([id])];
        const res = ordem === 'outro' ? await emFila(acoes) : (await emFila(acoes.reverse())).reverse();
        expect([ordem, ...res.map(codigo), await statusDe(id)]).toEqual([ordem, ...esperado]);
      }
    });

    test('equipe cria pedido para o mesmo dia (RN05): a nota volta a aberta e não sai, ou nasce outra', async () => {
      const pedido = () => pessoas.admin.chamar('post', `/pedir-para/${loja}/pedidos`, { id: randomUUID(), dataEntrega: HOJE, enderecoId: rua, itens: [{ produtoUnidadeId: vinculo, quantidade: 1, precoCentavos: 7500 }] });
      for (const [ordem, esperado, quantas] of [['pedido', ['ok', 'NOTA_NAO_SAI'], 1], ['saida', ['ok', 'ok'], 2]]) {
        await sql('truncate notas cascade');
        const { id } = await criarNota();
        const acoes = [pedido, () => sair([id])];
        const res = ordem === 'pedido' ? await emFila(acoes) : (await emFila(acoes.reverse())).reverse();
        expect([ordem, res.map(codigo), (await sql('select 1 from notas')).length]).toEqual([ordem, esperado, quantas]);
      }
    });

    test('duas notas no mesmo dia e endereço (RN66), saindo e recebendo pedido: sem travamento', async () => {
      for (let vez = 0; vez < 5; vez += 1) {
        await sql('truncate notas cascade');
        const notas = [await criarNota(), await criarNota({ repetida: true })].map(({ id }) => id);
        const pedido = () => pessoas.admin.chamar('post', `/pedir-para/${loja}/pedidos`, { id: randomUUID(), dataEntrega: HOJE, enderecoId: rua, itens: [{ produtoUnidadeId: vinculo, quantidade: 1, precoCentavos: 7500 }] });
        const res = await Promise.all([sair(notas), pedido(), sair([...notas].reverse()), pedido(), sair([notas[1]]), pedido()]);
        expect(res.map(codigo).filter((c) => !['ok', 'NOTA_NAO_SAI'].includes(c))).toEqual([]);
      }
    });
  });

  describe('entrega com foto', () => {
    const marcaDe = async (id) => (await pessoas.admin.chamar('get', `/notas/${id}`)).body.data.nota.marca;
    // O corpo é o JPEG, e o resto vai no endereço.
    async function entregar(id, { quem = 'funcionario', fotoId = randomUUID(), foto = montarJpeg(), marca, haSegundos = 0, pessoaId = ids[quem], ...mais } = {}) {
      const busca = new URLSearchParams({ pessoaId, haSegundos, marca: marca ?? (await marcaDe(id)), ...mais });
      return request(sistema.servidor).put(`/api/entregas/${id}/fotos/${fotoId}?${busca}`)
        .set({ Host: 'localhost', Origin: 'http://localhost', 'Content-Type': 'image/jpeg', Cookie: `sessao=${pessoas[quem].cookies.sessao}` }).send(foto);
    }
    const arquivos = () => {
      const pasta = path.join(sistema.pastaDeFotos, 'entregas');
      return fs.existsSync(pasta) ? fs.readdirSync(pasta) : [];
    };
    const verFoto = (quem, fotoId) => pessoas[quem].chamar('get', `/fotos/entregas/${fotoId}`);
    beforeEach(() => fs.rmSync(path.join(sistema.pastaDeFotos, 'entregas'), { recursive: true, force: true }));
    // Nunca há nota entregue sem foto, foto em nota não entregue, nem arquivo sobrando.
    afterEach(async () => {
      expect(await sql("select 1 from notas n where (n.status = 'entregue') <> exists (select 1 from nota_fotos f where f.nota_id = n.id)")).toEqual([]);
      expect(arquivos().map((nome) => `entregas/${nome}`).sort()).toEqual((await sql('select foto_path from nota_fotos')).map((f) => f.foto_path).sort());
    });

    test('grava foto, autor, hora da foto e o endereço da época; o cliente vê sem nome, e corrigir o endereço não muda', async () => {
      const { id, numero } = await criarNota({ status: 'em_rota' });
      const fotoId = randomUUID();
      const res = await entregar(id, { fotoId, haSegundos: 600 });
      const entregueEm = new Date(INICIO - 600_000).toISOString();
      expect([res.status, res.body.data]).toEqual([201, { entrega: { notaId: id, numero, cliente: 'Loja de A', entregueEm }, repetido: false }]);
      expect(await passos()).toEqual([{ nota_id: id, status_antes: 'em_rota', status_depois: 'entregue', feito_por: ids.funcionario, automatico: false }]);
      await sql("update enderecos set descricao = 'Rua nova' where id = $1", [rua]);
      try {
        const outra = await criarNota({ dia: 1 });
        const [{ id: pedidoId }] = await sql('select id from pedidos where nota_id = $1', [id]);
        const { pedido } = (await pessoas.A.chamar('get', `/pedidos/${pedidoId}`)).body.data;
        expect(pedido).toMatchObject({ situacao: 'entregue', endereco: 'Rua de A', entregueEm, fotos: [{ id: fotoId, tiradaEm: entregueEm }] });
        expect(JSON.stringify(pedido)).not.toMatch(/Ana|entregas\//);
        const doDia = await ver('funcionario');
        expect([doDia.entreguesHoje[0].endereco, doDia.paraSair[0].endereco, doDia.paraSair[0].id]).toEqual(['Rua de A', 'Rua nova', outra.id]);
        for (const [quem, onde] of [['admin', '/notas/'], ['funcionario', '/entregas/'], ['funcionario', '/painel/notas/']]) {
          expect((await pessoas[quem].chamar('get', onde + id)).body.data.nota).toMatchObject({ endereco: 'Rua de A', entregueEm, fotos: [{ id: fotoId }] });
        }
        // O pedido cancelado dentro da nota não foi entregue.
        await sql("update pedidos set status = 'cancelado' where id = $1", [pedidoId]);
        expect((await pessoas.A.chamar('get', `/pedidos/${pedidoId}`)).body.data.pedido).toMatchObject({ situacao: 'cancelado', entregueEm: null, fotos: [] });
      } finally {
        await sql("update enderecos set descricao = 'Rua de A' where id = $1", [rua]);
      }
    });

    test('esqueceu de marcar a saída: entrega direto, e a saída é gravada sozinha', async () => {
      const { id } = await criarNota();
      expect((await entregar(id)).status).toBe(201);
      expect((await passos()).map((p) => [p.status_antes, p.status_depois, p.automatico])).toEqual([['confirmada', 'em_rota', true], ['em_rota', 'entregue', false]]);
    });

    test('foto ou dado errado é recusado, e a nota continua em rota', async () => {
      const { id } = await criarNota({ status: 'em_rota' });
      const dias = 30 * 24 * 60 * 60;
      for (const [dados, status, code] of [
        [{ foto: Buffer.alloc(0) }, 400, 'FOTO_INVALIDA'], [{ foto: Buffer.from('nada') }, 400, 'FOTO_INVALIDA'], [{ foto: montarJpeg().subarray(0, -2) }, 400, 'FOTO_INVALIDA'],
        [{ foto: montarJpeg({ largura: 1601 }) }, 400, 'FOTO_INVALIDA'], [{ foto: montarJpeg({ depois: Buffer.alloc(3 * 1024 * 1024) }) }, 413, 'CORPO_GRANDE_DEMAIS'],
        [{ haSegundos: dias + 1 }, 400, 'CAMPO_INVALIDO'], [{ haSegundos: -1 }, 400, 'CAMPO_INVALIDO'], [{ haSegundos: '1.5' }, 400, 'CAMPO_INVALIDO'], [{ marca: '' }, 400, 'CAMPO_OBRIGATORIO'],
        [{ marca: 'antiga' }, 409, 'NOTA_MUDOU'], [{ pessoaId: ids.admin }, 409, 'OUTRA_PESSOA'], [{ fotoId: 'x' }, 400, 'CAMPO_INVALIDO'], [{ entreguePor: ids.admin }, 400, 'CAMPO_DESCONHECIDO'],
      ]) {
        const res = await entregar(id, dados);
        expect([Object.keys(dados), res.status, codigo(res)]).toEqual([Object.keys(dados), status, code]);
      }
      expect(await statusDe(id)).toBe('em_rota');
      // Entre 1 e 3 MB passa, e a foto pode ser de até 30 dias atrás.
      expect((await entregar(id, { foto: montarJpeg({ largura: 1600, depois: Buffer.alloc(2 * 1024 * 1024) }), haSegundos: dias })).status).toBe(201);
    });

    test('status que não deixa entregar, e a janela do funcionário', async () => {
      const aberta = await criarNota({ status: 'aberta' });
      const longe = await criarNota({ dia: 3 });
      expect(codigo(await entregar(aberta.id))).toBe('STATUS_NAO_PERMITE');
      expect((await entregar(longe.id)).status).toBe(404);
      const antiga = await criarNota({ dia: -3, status: 'em_rota' });
      const fotoId = randomUUID();
      const marca = await marcaDe(antiga.id);
      expect((await entregar(antiga.id, { fotoId, marca })).status).toBe(201);
      // Ela some para ele, mas o mesmo envio devolve o resultado, e outro diz o que houve.
      expect((await pessoas.funcionario.chamar('get', `/entregas/${antiga.id}`)).status).toBe(404);
      const denovo = await entregar(antiga.id, { fotoId, marca });
      expect([denovo.status, denovo.body.data.repetido]).toEqual([200, true]);
      expect(codigo(await entregar(antiga.id, { marca }))).toBe('JA_ENTREGUE');
      const outra = await criarNota({ status: 'em_rota' });
      expect(codigo(await entregar(outra.id, { fotoId }))).toBe('ID_JA_USADO');
      expect(codigo(await entregar(antiga.id, { fotoId, marca, quem: 'admin' }))).toBe('ID_JA_USADO');
    });

    test('a foto só abre para quem vê a nota, sem ficar guardada no aparelho, e nenhum endereço público a devolve', async () => {
      const { id } = await criarNota({ dia: -2, status: 'em_rota' });
      const fotoId = randomUUID();
      await entregar(id, { fotoId, quem: 'admin' });
      const B = await sistema.dentro(await sistema.comoCliente('B', '10900000099'));
      pessoas.B = B;
      for (const [quem, status] of [['admin', 200], ['A', 200], ['B', 404], ['funcionario', 404], ['ninguem', 401]]) {
        const res = await verFoto(quem, fotoId);
        expect([quem, res.status, res.headers['cache-control']]).toEqual([quem, status, 'no-store']);
      }
      expect((await verFoto('admin', fotoId)).headers).toMatchObject({ 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff' });
      const [nome] = arquivos();
      for (const caminho of [nome, `..%2Fentregas%2F${nome}`, `%2e%2e%2fentregas%2f${nome}`]) expect((await pessoas.ninguem.chamar('get', `/fotos/produtos/${caminho}`)).status).toBe(404);
    });

    test('o mesmo envio dez vezes ao mesmo tempo, e duas pessoas: uma entrega só', async () => {
      const { id } = await criarNota({ status: 'em_rota' });
      const marca = await marcaDe(id);
      const fotoId = randomUUID();
      const res = await Promise.all(Array.from({ length: 10 }, () => entregar(id, { fotoId, marca })));
      expect(res.map(({ status }) => status).sort()).toEqual([...Array(9).fill(200), 201]);
      const outra = await criarNota({ dia: 1, status: 'em_rota' });
      const daOutra = await marcaDe(outra.id);
      const dois = await Promise.all([entregar(outra.id, { marca: daOutra }), entregar(outra.id, { marca: daOutra, quem: 'admin' })]);
      expect(dois.map(codigo).sort()).toEqual(['JA_ENTREGUE', 'ok']);
      expect(await passos()).toHaveLength(2);
    });

    test('ao mesmo tempo que o admin cancela ou edita: nunca passa sem a pessoa ver', async () => {
      for (const acao of ['cancelar', 'editar']) {
        await sql('truncate notas cascade');
        const { id } = await criarNota({ status: 'em_rota' });
        const nota = (await pessoas.admin.chamar('get', `/notas/${id}`)).body.data.nota;
        if (acao === 'cancelar') await pessoas.admin.chamar('post', `/notas/${id}/cancelar`, { marca: nota.marca, motivo: 'x' });
        else await pessoas.admin.chamar('put', `/notas/itens/${nota.pedidos[0].itens[0].id}`, { quantidade: 1, quantidadeVista: 2, precoVistoCentavos: 7500, motivo: 'Faltou' });
        const res = await entregar(id, { marca: nota.marca });
        expect([acao, codigo(res)]).toEqual([acao, acao === 'cancelar' ? 'STATUS_NAO_PERMITE' : 'NOTA_MUDOU']);
      }
    });
  });
});
