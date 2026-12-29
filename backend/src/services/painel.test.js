// O painel do dia (seção 2 e tela Hoje): o que cada papel vê, com o service e o RLS provados em separado, e o que vem em cada resposta.
const { randomUUID } = require('crypto');
const { criarBanco, pararRelogioDoRls } = require('../../tests/bancoTemporario');
const { criarCenario, deveVer, DIAS } = require('../../tests/cenario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { escrever, lerComo } = require('../config/transacao');
const { somarDias } = require('../lib/datas');
const notaModel = require('../models/notaModel');
const painelService = require('./painelService');

// Domingo, 27/12/2026, 15:00 em São Paulo, também para o RLS: nenhum teste depende da hora em que roda.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const hoje = () => '2026-12-27';
const idsDe = (notas) => notas.map((nota) => nota.id).sort();
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];

// Cada status, de anteontem a depois de amanhã, em três clientes.
describe('quem vê cada nota', () => {
  let banco;
  let cenario;
  let contexto;
  let funcionario;
  let admin;
  beforeAll(async () => {
    banco = await criarBanco();
    await pararRelogioDoRls(banco.pool, INICIO);
    cenario = await escrever(banco.pool, (db) => criarCenario(db, new Date(INICIO)));
    contexto = { pool: banco.pool, now: () => new Date(INICIO) };
    funcionario = cenario.viewer.funcionario1;
    admin = cenario.viewer.admin;
  });
  afterAll(() => banco?.apagar());

  const notas = (filtro) => cenario.linhas.notas.filter(({ nota }) => filtro(nota)).map((linha) => linha.chave).sort();
  const doFuncionario = () => cenario.linhas.notas.filter((linha) => deveVer(funcionario, 'notas', linha)).map((linha) => linha.chave).sort();
  const abre = async (id) => {
    try {
      return (await painelService.buscarNota(contexto, funcionario.id, id)).id === id;
    } catch (err) {
      expect(err).toMatchObject({ status: 404, code: 'NOTA_NAO_ENCONTRADA' });
      return false;
    }
  };
  async function abertasPeloService() {
    const achadas = [];
    for (const { chave } of cenario.linhas.notas) if (await abre(chave)) achadas.push(chave);
    return achadas.sort();
  }
  async function daLista() {
    const doDia = await painelService.ver(contexto, funcionario, {});
    const deAmanha = await painelService.ver(contexto, funcionario, { data: doDia.amanha });
    expect([doDia.data, doDia.hoje, doDia.amanha]).toEqual([hoje(), hoje(), somarDias(hoje(), 1)]);
    expect(deAmanha.atrasadas).toEqual([]);
    return idsDe([...doDia.notas, ...doDia.atrasadas, ...deAmanha.notas]);
  }

  test('funcionário: pela lista, pelo id e só pelo RLS, as mesmas notas da seção 2', async () => {
    const esperadas = doFuncionario();
    expect(esperadas).toHaveLength(42);
    expect(await daLista()).toEqual(esperadas);
    expect(await abertasPeloService()).toEqual(esperadas);
    // Sem o service: a consulta pede todas, e quem corta é o banco.
    const peloBanco = await lerComo(banco.pool, funcionario.id, (db) => notaModel.listar(db, { antigasPrimeiro: true }));
    expect(idsDe(peloBanco)).toEqual(esperadas);
    for (const { chave } of cenario.linhas.notas) {
      const nota = await lerComo(banco.pool, funcionario.id, (db) => notaModel.buscar(db, chave, { comAutores: false }));
      expect([chave, nota !== null]).toEqual([chave, esperadas.includes(chave)]);
    }
  });

  test('funcionário: com o RLS aberto, o service sozinho dá as mesmas', async () => {
    const [{ qual }] = (await banco.pool.query("select qual from pg_policies where policyname = 'ler' and tablename = 'notas'")).rows;
    try {
      await banco.pool.query('alter policy ler on notas using (true)');
      expect(await daLista()).toEqual(doFuncionario());
      expect(await abertasPeloService()).toEqual(doFuncionario());
    } finally {
      await banco.pool.query(`alter policy ler on notas using (${qual})`);
    }
  });

  test('funcionário: outra data é recusada, e não recebe os itens sem preço', async () => {
    for (const dia of [-2, -1, 2]) {
      await expect(painelService.ver(contexto, funcionario, { data: somarDias(hoje(), dia) })).rejects.toMatchObject({
        status: 400, code: 'DATA_INVALIDA', field: 'data', message: 'Escolha hoje ou amanhã.',
      });
    }
    expect(await painelService.ver(contexto, funcionario, {})).not.toHaveProperty('itensSemPreco');
  });

  test('admin: qualquer data, e as atrasadas também com as abertas, só em hoje', async () => {
    for (const dia of DIAS) {
      const painel = await painelService.ver(contexto, admin, { data: somarDias(hoje(), dia) });
      expect([dia, idsDe(painel.notas)]).toEqual([dia, notas((nota) => nota.dia === dia)]);
      const atrasadas = dia === 0 ? notas((nota) => nota.dia < 0 && ['aberta', 'confirmada', 'em_rota'].includes(nota.status)) : [];
      expect([dia, idsDe(painel.atrasadas)]).toEqual([dia, atrasadas]);
      expect(painel.itensSemPreco).toBe(0);
      const datas = painel.atrasadas.map((nota) => nota.dataEntrega);
      expect(datas).toEqual([...datas].sort());
    }
  });
});

describe('o que vem na resposta', () => {
  const relogio = { agora: INICIO };
  let banco;
  let sistema;
  let adminId;
  const pessoas = {};
  const lojas = {};
  const ruas = {};
  const unidades = {};
  const vinculos = {};
  const TELEFONES = ['10900000001', '10900000002', '10900000011', '10900000012', '10900000013'];
  const DOCUMENTO = '12345678000199';
  const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;
  const ver = (quem, filtro = '') => pessoas[quem].chamar('get', `/painel${filtro}`);
  const abrir = (quem, id) => pessoas[quem].chamar('get', `/painel/notas/${id}`);

  beforeAll(async () => {
    banco = await criarBanco();
    await pararRelogioDoRls(banco.pool, INICIO);
    sistema = await ligar(banco, relogio);
    pessoas.admin = await sistema.admin();
    adminId = (await sql('select id from perfis'))[0].id;
    pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
    pessoas.ninguem = sistema.navegador();
    for (const [quem, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
      const dados = await sistema.comoCliente(quem, telefone);
      lojas[quem] = dados.clienteId;
      pessoas[quem] = await sistema.dentro(dados);
      ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `Rua de ${quem}`]))[0].id;
    }
    pessoas.A2 = await sistema.dentro({ nome: 'Zulmira', telefone: '10900000013', papel: 'cliente', clienteId: lojas.A });
    await sql('update clientes set documento = $1 where id = $2', [DOCUMENTO, lojas.A]);
    for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
    for (const [nome, unidade] of [['Tomate', 'Caixa'], ['Couve', 'Molho']]) {
      const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
      vinculos[nome] = (await sql('insert into produto_unidades (produto_id, unidade_id, principal) values ($1, $2, true) returning id', [id, unidades[unidade]]))[0].id;
    }
    await sql('insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, 75, $2, $3)', [vinculos.Tomate, new Date(INICIO - 60_000), adminId]);
  });
  afterAll(async () => {
    await sistema?.desligar();
    await banco?.apagar();
  });
  beforeEach(async () => {
    relogio.agora = INICIO;
    await sql('truncate notas cascade');
  });

  const TOMATE = () => ({ produtoUnidadeId: vinculos.Tomate, quantidade: 2, precoCentavos: 7500 });
  const COUVE = () => ({ produtoUnidadeId: vinculos.Couve, quantidade: 3 });
  // Pede para daqui a três dias, ainda no prazo, e traz a nota para `dia`.
  async function pedir(quem, dados, dia = 0) {
    const loja = quem[0];
    // Um depois do outro também no relógio: os pedidos vêm na ordem em que foram feitos.
    relogio.agora += 1000;
    const res = await pessoas[quem].chamar('post', '/pedidos', { id: randomUUID(), dataEntrega: somarDias(hoje(), 3), enderecoId: ruas[loja], itens: [], ...dados });
    expect([res.status, res.body.error]).toEqual([201, undefined]);
    const { id } = res.body.data.pedido;
    const [{ nota_id: notaId }] = await sql('select nota_id from pedidos where id = $1', [id]);
    const levar = () => sql('update notas set data_entrega = $1 where id = $2', [somarDias(hoje(), dia), notaId]);
    return { id, notaId, levar };
  }

  test('nota do funcionário: pedidos de todas as pessoas, soma igual ao total, e nada do que é só do admin', async () => {
    const um = await pedir('A', { itens: [TOMATE(), COUVE()], observacao: 'cedo' });
    const dois = await pedir('A2', { itens: [TOMATE()], itensDigitados: [{ nome: 'gilo', unidadeId: unidades.Caixa, quantidade: 2 }] });
    const daEquipe = await pedir('A', { itens: [TOMATE()] });
    await sql('update pedidos set criado_por = $1 where id = $2', [adminId, daEquipe.id]);
    const saiu = await pedir('A', { itens: [TOMATE()] });
    await pessoas.A.chamar('post', `/pedidos/${saiu.id}/cancelar`, {});
    const doAdmin = async () => (await pessoas.admin.chamar('get', `/notas/${um.notaId}`)).body.data.nota;
    const visto = (await doAdmin()).pedidos.find((p) => p.id === um.id).itens.find((i) => i.nome === 'Tomate');
    const editado = await pessoas.admin.chamar('put', `/notas/itens/${visto.id}`, { quantidade: 1, quantidadeVista: 2, precoVistoCentavos: 7500, motivo: 'Faltou na lavoura' });
    expect(editado.status).toBe(200);
    await um.levar();

    const res = await abrir('funcionario', um.notaId);
    expect(res.status).toBe(200);
    const { nota } = res.body.data;
    expect(Object.keys(nota).sort()).toEqual(
      ['cliente', 'dataEntrega', 'endereco', 'id', 'motivoCancelamento', 'numero', 'pedidos', 'pendencias', 'semItens', 'status', 'totalCentavos'].sort()
    );
    expect(nota.pedidos.map((p) => [p.id, p.status])).toEqual([[um.id, 'enviado'], [dois.id, 'enviado'], [daEquipe.id, 'enviado'], [saiu.id, 'cancelado']]);
    expect(Object.keys(nota.pedidos[0]).sort()).toEqual(['criadoEm', 'id', 'itens', 'observacao', 'status']);
    const valem = nota.pedidos.filter((p) => p.status === 'enviado').flatMap((p) => p.itens);
    expect([nota.totalCentavos, valem.reduce((soma, i) => soma + (i.subtotalCentavos ?? 0), 0)]).toEqual([37500, 37500]);
    expect([nota.pendencias, nota.semItens, nota.pedidos[0].observacao]).toEqual([2, false, 'cedo']);
    // A mudança vem com o motivo e a hora, sem quem fez.
    const { mudancas } = nota.pedidos[0].itens.find((i) => i.nome === 'Tomate');
    expect(mudancas).toEqual([{ qtdAntes: 2, qtdDepois: 1, precoAntesCentavos: 7500, precoDepoisCentavos: 7500, motivo: 'Faltou na lavoura', em: expect.any(String) }]);

    // Fora os autores, é a mesma nota do admin.
    const inteira = await doAdmin();
    expect(inteira.pedidos.map((p) => p.itens.length)).toEqual(nota.pedidos.map((p) => p.itens.length));
    expect(inteira.pedidos.every((p) => p.versao >= 1 && p.criadoPor)).toBe(true);

    const texto = JSON.stringify([res.body, (await ver('funcionario')).body]);
    expect(texto).not.toMatch(/telefone|documento|"por"|criadoPor|historico|"marca"|versao|itensSemPreco/i);
    for (const proibido of [...TELEFONES, DOCUMENTO, 'Zulmira', adminId]) expect(texto).not.toContain(proibido);
  });

  test('por cliente, endereço e número, com as canceladas no fim, e o mesmo total e pendências de notas_resumo', async () => {
    const [{ id: outra }] = await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Avenida de A') returning id", [lojas.A]);
    const doB = await pedir('B', { itens: [TOMATE(), COUVE()] });
    await doB.levar();
    const doA = await pedir('A', { itens: [TOMATE()] });
    await doA.levar();
    const criar = async (endereco, status) =>
      (await sql("insert into notas (cliente_id, endereco_id, data_entrega, status, motivo_cancelamento) values ($1, $2, $3, $4::status_nota, case when $4 = 'cancelada' then 'x' end) returning id", [lojas.A, endereco, hoje(), status]))[0].id;
    const [cancelada, avenida] = [await criar(ruas.A, 'cancelada'), await criar(outra, 'confirmada')];
    for (const quem of ['admin', 'funcionario']) {
      const { notas } = (await ver(quem)).body.data;
      expect([quem, notas.map((nota) => nota.id)]).toEqual([quem, [avenida, doA.notaId, doB.notaId, cancelada]]);
      expect(notas[2]).toEqual({
        id: doB.notaId, numero: expect.any(Number), cliente: 'Loja de B', endereco: 'Rua de B', dataEntrega: hoje(), status: 'aberta', totalCentavos: 15000, pendencias: 1,
      });
      const resumo = new Map((await sql('select id, total, pendencias::int from notas_resumo')).map((r) => [r.id, [Math.round(r.total * 100), r.pendencias]]));
      expect(notas.map((nota) => [nota.totalCentavos, nota.pendencias])).toEqual(notas.map((nota) => resumo.get(nota.id)));
    }
  });

  test('101 notas no dia e 101 atrasadas: vêm todas', async () => {
    await sql("insert into enderecos (cliente_id, descricao) select $1, 'Muitas ' || g from generate_series(1, 101) g", [lojas.A]);
    await sql(`insert into notas (cliente_id, endereco_id, data_entrega, status)
      select $1, e.id, d::date, 'confirmada' from enderecos e cross join unnest($2::text[]) d where e.descricao like 'Muitas %'`, [lojas.A, [hoje(), somarDias(hoje(), -5)]]);
    for (const quem of ['admin', 'funcionario']) {
      const { notas, atrasadas } = (await ver(quem)).body.data;
      expect([quem, notas.length, atrasadas.length]).toEqual([quem, 101, 101]);
    }
  });

  test('itens sem preço: de todas as datas, do catálogo e avulsos, e o número bate com Preços do dia', async () => {
    const um = await pedir('A', { itens: [TOMATE(), COUVE()], itensDigitados: [{ nome: 'gilo', unidadeId: unidades.Caixa, quantidade: 2 }, { nome: 'caqui', unidadeId: unidades.Caixa, quantidade: 1 }] });
    const itens = (await pessoas.A.chamar('get', `/pedidos/${um.id}`)).body.data.pedido.itens;
    expect((await pessoas.admin.chamar('post', `/itens-aguardando/${itens.find((i) => i.nome === 'gilo').id}/aceitar`, { versao: 1 })).status).toBe(200);
    await (await pedir('B', { itens: [COUVE()] }, -4)).levar();
    // Pedido cancelado e nota confirmada não contam.
    const saiu = await pedir('A', { itens: [COUVE()] });
    await pessoas.A.chamar('post', `/pedidos/${saiu.id}/cancelar`, {});
    const fora = await pedir('B', { itens: [COUVE()] });
    await sql("update notas set status = 'em_rota' where id = $1", [fora.notaId]);
    const { precos, avulsos } = (await pessoas.admin.chamar('get', '/precos')).body.data;
    const daTela = precos.reduce((soma, preco) => soma + preco.itensSemPreco, 0) + avulsos.length;
    for (const filtro of ['', `?data=${somarDias(hoje(), 9)}`]) {
      const { itensSemPreco } = (await ver('admin', filtro)).body.data;
      expect([itensSemPreco, daTela]).toEqual([3, 3]);
    }
  });

  // Cada barreira sozinha: a outra está sempre em um dia em que a nota aparece.
  test('o dia vira à meia-noite de São Paulo, no service e no RLS', async () => {
    const { notaId, levar } = await pedir('A', { itens: [TOMATE()] }, 2);
    await levar();
    const [ANTES, DEPOIS] = [Date.parse('2026-12-28T02:59:59.999Z'), Date.parse('2026-12-28T03:00:00Z')];
    try {
      for (const [doService, doRls, status] of [[ANTES, DEPOIS, 404], [DEPOIS, ANTES, 404], [DEPOIS, DEPOIS, 200]]) {
        relogio.agora = doService;
        await pararRelogioDoRls(banco.pool, doRls);
        expect([doService, doRls, (await abrir('funcionario', notaId)).status]).toEqual([doService, doRls, status]);
      }
    } finally {
      await pararRelogioDoRls(banco.pool, INICIO);
    }
  });

  test('quem não pode, data errada e nota que não existe', async () => {
    const { notaId, levar } = await pedir('A', { itens: [TOMATE()] });
    await levar();
    for (const [quem, status] of [['ninguem', 401], ['A', 403], ['B', 403]]) {
      const res = [await ver(quem), await abrir(quem, notaId)];
      expect([quem, res.map((r) => r.status)]).toEqual([quem, [status, status]]);
      expect(JSON.stringify(res.map((r) => r.body))).not.toMatch(/Loja de|Tomate/);
    }
    expect((await abrir('admin', notaId)).status).toBe(403);
    for (const quem of ['admin', 'funcionario']) {
      for (const filtro of ['?data=28/12/2026', '?data=2026-02-30', '?data=0000-01-01', '?data=', '?data=2026-12-28&data=2026-12-29']) {
        expect([filtro, ...erroDe(await ver(quem, filtro))]).toEqual([filtro, 400, 'CAMPO_INVALIDO', 'data']);
      }
      expect(erroDe(await ver(quem, '?x=1'))).toEqual([400, 'CAMPO_DESCONHECIDO', undefined]);
    }
    expect(erroDe(await ver('funcionario', `?data=${somarDias(hoje(), 2)}`))).toEqual([400, 'DATA_INVALIDA', 'data']);
    expect((await ver('admin', `?data=${somarDias(hoje(), 200)}`)).body.data).toMatchObject({ hoje: hoje(), data: somarDias(hoje(), 200), notas: [], atrasadas: [] });
    for (const errado of [randomUUID(), 'abc']) expect(erroDe(await abrir('funcionario', errado))).toEqual([404, 'NOTA_NAO_ENCONTRADA', undefined]);
  });
});
