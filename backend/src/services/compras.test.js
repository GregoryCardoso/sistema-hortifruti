// O preço de compra (RN61) pela API, com banco de verdade: pôr e trocar, herdar da encomenda, os totais, as corridas e o sigilo.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar, semIds } = require('../../tests/loginApoio');
const { lerComo } = require('../config/transacao');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const SETE_HORAS = Date.parse('2026-12-28T10:00:00Z');
const HORA = 60 * 60 * 1000;
const relogio = { agora: SETE_HORAS };
let banco;
let sistema;
const pessoas = {};
const ids = {};
const vinculos = {};
const unidades = {};
const fornecedores = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  for (const [quem, dados] of [['ana', FUNCIONARIO], ['tia', { nome: 'Tia', telefone: '10900000004', papel: 'admin' }]]) {
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(dados.telefone);
  }
  pessoas.cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000011'));
  ids.cliente = await sistema.idDe('10900000011');
  pessoas.ninguem = sistema.navegador();
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  for (const [nome, quais] of [['Tomate', { Caixa: '20 kg', Kg: null }], ['Couve', { Molho: null }]]) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    for (const [unidade, conteudo] of Object.entries(quais)) {
      vinculos[`${nome} ${unidade}`] = (await sql('insert into produto_unidades (produto_id, unidade_id, conteudo) values ($1, $2, $3) returning id', [id, unidades[unidade], conteudo]))[0].id;
    }
  }
  for (const nome of ['João', 'Maria', 'Álvaro']) fornecedores[nome] = (await sql('insert into fornecedores (nome) values ($1) returning id', [nome]))[0].id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = SETE_HORAS;
  await sql("truncate notas, coletas, encomendas cascade; update fornecedores set ativo = true; update perfis set papel = 'admin' where nome = 'Tia'");
});

const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const codigo = ({ body }) => body.error?.code ?? 'ok';

const doLancamento = (quem, dados) => ({ id: randomUUID(), pessoaId: ids[quem], fornecedorId: fornecedores.João, quantidade: 10, haSegundos: 0, produtoUnidadeId: vinculos['Tomate Caixa'], ...dados });
const enviar = (dados, quem = 'ana') => chamar(quem, 'post', '/coleta/lancamentos', doLancamento(quem, dados));
async function lancar(dados, quem) {
  relogio.agora += 1000;
  return (await certo(enviar(dados, quem), 201)).lancamento.id;
}
async function encomendar({ preco, ...dados } = {}) {
  relogio.agora += 1000;
  const { encomenda } = await certo(chamar('admin', 'post', '/encomendas', { id: randomUUID(), fornecedorId: fornecedores.João, quantidade: 10, produtoUnidadeId: vinculos['Tomate Caixa'], ...dados }), 201);
  if (preco !== undefined) await precoDaEncomenda(encomenda.id, preco);
  return encomenda.id;
}
const precoDaEncomenda = (id, precoCentavos, vistoCentavos, quem = 'admin') => certo(chamar(quem, 'post', `/encomendas/${id}/preco`, { precoCentavos, vistoCentavos }));
const anular = (id, quem = 'admin') => chamar(quem, 'post', `/coleta/lancamentos/${id}/anular`, { motivo: 'Quantidade errada' });
const por = (precos, quem = 'admin') => chamar(quem, 'post', '/compras/precos', { precos });
const linha = (lancamentoId, precoCentavos, vistoCentavos) => ({ lancamentoId, precoCentavos, ...(vistoCentavos !== undefined && { vistoCentavos }) });
const verCompras = (data, quem = 'admin') => certo(chamar(quem, 'get', `/compras${data ? `?data=${data}` : ''}`));
const HOJE = '2026-12-28';
const naTela = async (id, data = HOJE) => (await verCompras(data)).fornecedores.flatMap((f) => f.lancamentos).find((l) => l.id === id);
const linhasDe = (id) => sql('select preco_unitario::text as preco, da_encomenda, definido_por, definido_em, trocado_em from coleta_precos where coleta_id = $1 order by definido_em, trocado_em nulls last', [id]);
const valendo = async (id) => (await linhasDe(id)).filter((l) => l.trocado_em === null).map((l) => [l.preco, l.da_encomenda]);
const todos = () => sql('select * from coleta_precos order by id');

describe('pôr e trocar', () => {
  test('1: pôr, e trocar guardando o anterior, quem e quando', async () => {
    const id = await lancar();
    expect(await naTela(id)).toMatchObject({ precoCentavos: null, daEncomenda: false, anteriorCentavos: null, totalCentavos: null, lancadoPor: 'Ana', quantidade: 10, conteudo: '20 kg' });
    expect(await certo(por([linha(id, 3800)]))).toEqual({ precosSalvos: 1 });
    expect(await naTela(id)).toMatchObject({ precoCentavos: 3800, anteriorCentavos: null, totalCentavos: 38000 });
    const primeira = relogio.agora;
    relogio.agora += HORA;
    await certo(por([linha(id, 4200, 3800)], 'tia'));
    expect(await naTela(id)).toMatchObject({ precoCentavos: 4200, daEncomenda: false, anteriorCentavos: 3800, totalCentavos: 42000 });
    expect(await linhasDe(id)).toEqual([
      { preco: '38.00', da_encomenda: false, definido_por: ids.admin, definido_em: new Date(primeira), trocado_em: new Date(relogio.agora) },
      { preco: '42.00', da_encomenda: false, definido_por: ids.tia, definido_em: new Date(relogio.agora), trocado_em: null },
    ]);
    relogio.agora += HORA;
    await certo(por([linha(id, 0, 4200)]));
    expect(await naTela(id)).toMatchObject({ precoCentavos: 0, anteriorCentavos: 4200, totalCentavos: 0 });
  });

  test('2: dois admins com preços diferentes ao mesmo tempo: um vale, o outro é avisado; repetir não cria linha', async () => {
    const id = await lancar();
    const respostas = await Promise.all([por([linha(id, 3800)]), por([linha(id, 4200)], 'tia')]);
    expect(respostas.map(codigo).sort()).toEqual(['PRECO_JA_MUDOU', 'ok']);
    const recusada = respostas.find((r) => r.status === 409);
    expect(recusada.body.error).toMatchObject({ field: 'precos', message: 'Outra pessoa mudou o preço: Tomate, de João. Confira e salve de novo.' });
    const [antes] = await todos();
    const { precoCentavos } = await naTela(id);
    // Repetir a que valeu, com o visto antigo: a resposta se perdeu.
    expect(await certo(por([linha(id, precoCentavos)]))).toEqual({ precosSalvos: 0 });
    expect(await todos()).toEqual([antes]);
    const [mesma] = await Promise.all([1, 2, 3, 4].map(() => por([linha(id, 5000, precoCentavos)])));
    expect(codigo(mesma)).toBe('ok');
    expect(await linhasDe(id)).toHaveLength(2);
  });

  test('3: uma recusada entre dez, e nada é gravado', async () => {
    const lote = [];
    for (let i = 0; i < 10; i += 1) lote.push(await lancar({ fornecedorId: i === 6 ? fornecedores.Maria : fornecedores.João }));
    const nove = lote.map((id) => linha(id, 4000));
    const [{ id: antiga }] = await sql(
      "insert into coletas (produto_unidade_id, nome, unidade, quantidade, data_entrega, lancado_por) select $1, 'Tomate', 'Caixa', 3, '2026-12-28', $2 returning id",
      [vinculos['Tomate Caixa'], ids.admin]
    );
    for (const id of [antiga, randomUUID()]) expect(erroDe(await por([...nove.slice(1), linha(id, 4000)]))).toEqual([404, 'LANCAMENTO_NAO_ENCONTRADO', 'precos']);
    await certo(por([linha(lote[3], 100)]));
    const antes = await todos();
    expect(erroDe(await por(nove))).toEqual([409, 'PRECO_JA_MUDOU', 'precos']);
    await certo(anular(lote[6]));
    const comAnulado = await por(nove);
    expect(erroDe(comAnulado)).toEqual([409, 'LANCAMENTO_ANULADO', 'precos']);
    expect(comAnulado.body.error.message).toBe('Foi anulado depois que você abriu: Tomate, de Maria. Confira e salve de novo.');
    for (const ruim of [-1, 10_000_000]) expect(erroDe(await por([...nove.slice(0, 5), linha(lote[7], ruim)]))).toEqual([400, 'PRECO_INVALIDO', 'precos']);
    expect(await todos()).toEqual(antes);
  });

  test('dados ruins são recusados', async () => {
    const id = await lancar();
    expect(erroDe(await por([]))).toEqual([400, 'SEM_PRECO_NOVO', 'precos']);
    expect((await por([])).body.error.message).toBe('Digite ao menos um preço.');
    expect((await por([linha(id, 10_000_000)])).body.error.message).toBe('Use um valor até R$ 99.999,99.');
    const repetidas = [linha(id, 1), linha(id.toUpperCase(), 2)];
    const demais = Array.from({ length: 201 }, () => linha(randomUUID(), 1));
    for (const precos of [repetidas, demais, [linha('x', 1)], [linha(id, 1.5)], [linha(id, '10')], [linha(id, null)], [{ lancamentoId: id }], [{ ...linha(id, 1), definidoPor: ids.tia }], 'x', undefined]) {
      expect((await por(precos)).status).toBe(400);
    }
    expect(await todos()).toEqual([]);
    expect(await certo(por([linha(id.toUpperCase(), 9_999_999)]))).toEqual({ precosSalvos: 1 });
    for (const [data, code] of [['2026-12-29', 'DATA_INVALIDA'], ['2026-02-30', 'CAMPO_INVALIDO'], ['0000-01-01', 'CAMPO_INVALIDO']]) {
      expect(erroDe(await chamar('admin', 'get', `/compras?data=${data}`))).toEqual([400, code, 'data']);
    }
  });
});

describe('corridas', () => {
  test('4: anular e pôr preço ao mesmo tempo, 100 vezes: sem impasse, e nunca preço em lançamento já anulado', async () => {
    for (let i = 0; i < 100; i += 1) {
      const id = await lancar();
      // Nas ímpares, a sobra de outro passa a abater a encomenda na mesma hora em que ele também recebe preço.
      const outro = i % 2 ? await lancar({ quantidade: 12 }) : null;
      relogio.agora += 1000;
      const lote = outro ? [linha(outro, 500), linha(id, 4000)] : [linha(id, 4000)];
      const [preco, anulado] = await Promise.all([por(lote), anular(id)]);
      expect(anulado.status).toBe(200);
      expect(['ok', 'LANCAMENTO_ANULADO']).toContain(codigo(preco));
      expect(await linhasDe(id)).toHaveLength(preco.status === 200 ? 1 : 0);
    }
    const antes = await todos();
    const [{ id }] = await sql('select id from coletas where anulado_em is not null limit 1');
    expect(codigo(await por([linha(id, 777)]))).toBe('LANCAMENTO_ANULADO');
    expect(await todos()).toEqual(antes);
  }, 60_000);

  test('4b: anular passa a sobra para outro, que recebe preço na mesma hora: sem impasse, e o posto à mão vence', async () => {
    for (let i = 0; i < 60; i += 1) {
      await sql('truncate coletas, encomendas cascade');
      await encomendar({ quantidade: 10, preco: 3800 });
      const primeiro = await lancar({ quantidade: 10 });
      const sobra = await lancar({ quantidade: 10 });
      expect(await valendo(sobra)).toEqual([]);
      const [preco, anulado] = await Promise.all([por([linha(sobra, 4100), linha(primeiro, 4000, 3800)]), anular(primeiro)]);
      expect(anulado.status).toBe(200);
      expect(['ok', 'LANCAMENTO_ANULADO']).toContain(codigo(preco));
      expect(await valendo(sobra)).toEqual([preco.status === 200 ? ['41.00', false] : ['38.00', true]]);
    }
  }, 60_000);

  test('4c: anular parado no meio, com quem põe preço em [quem recebe a sobra, o anulado]: um espera o outro, sem impasse', async () => {
    await encomendar({ quantidade: 10, preco: 3800 });
    // O que recebe a sobra tem o menor `id`: quem põe preço o trava primeiro.
    const [sobra, primeiro] = [randomUUID(), randomUUID()].sort();
    await certo(enviar({ id: primeiro }), 201);
    await certo(enviar({ id: sobra }), 201);
    const db = await banco.pool.connect();
    try {
      await db.query('begin');
      await db.query('select 1 from encomendas for update');
      // Segura o anulado e espera a encomenda. Depois ainda vai mexer em quem recebe a sobra.
      const anulando = anular(primeiro);
      await new Promise((resolve) => setTimeout(resolve, 200));
      const pondo = por([linha(sobra, 4100), linha(primeiro, 4000, 3800)]);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await db.query('commit');
      expect([(await anulando).status, codigo(await pondo)]).toEqual([200, 'LANCAMENTO_ANULADO']);
    } finally {
      db.release();
    }
    expect(await valendo(sobra)).toEqual([['38.00', true]]);
  });

  test('5: dois admins salvam as mesmas linhas em ordens trocadas, com lançamentos chegando: sem impasse', async () => {
    const lote = [];
    for (let i = 0; i < 12; i += 1) lote.push(await lancar());
    await encomendar({ quantidade: 1000, preco: 3800 });
    for (let vez = 1; vez <= 20; vez += 1) {
      const visto = vez === 1 ? undefined : (vez - 1) * 100;
      const linhas = lote.map((id) => linha(id, vez * 100, visto));
      const respostas = await Promise.all([por(linhas), por([...linhas].reverse(), 'tia'), enviar(), enviar({ precoCentavos: 5000 }, 'tia'), enviar()]);
      expect(respostas.map(({ status }) => status)).toEqual([200, 200, 201, 201, 201]);
    }
    expect(await sql('select coleta_id from coleta_precos where trocado_em is null group by 1 having count(*) > 1')).toEqual([]);
    for (const id of lote) expect(await linhasDe(id)).toHaveLength(20);
  }, 60_000);

  test('7: o mesmo lançamento 10 vezes junto grava um preço só; reenviar depois de trocado não volta ao antigo', async () => {
    for (const [dados, quem, preco] of [[{ precoCentavos: 4000 }, 'admin', ['40.00', false]], [{}, 'ana', ['38.00', true]]]) {
      await sql('truncate coletas, encomendas cascade');
      await encomendar({ preco: 3800 });
      const corpo = doLancamento(quem, dados);
      const respostas = await Promise.all(Array.from({ length: 10 }, () => enviar(corpo, quem)));
      expect(respostas.map(({ status }) => status).sort()).toEqual([...Array(9).fill(200), 201]);
      expect(await linhasDe(corpo.id)).toHaveLength(1);
      expect(await valendo(corpo.id)).toEqual([preco]);
      const visto = (await naTela(corpo.id)).precoCentavos;
      await certo(por([linha(corpo.id, 4500, visto)]));
      const antes = await todos();
      await certo(enviar(corpo, quem));
      expect(await todos()).toEqual(antes);
      expect(await valendo(corpo.id)).toEqual([['45.00', false]]);
    }
  });
});

describe('6: o preço que vem da encomenda', () => {
  test('o do admin vence; sem ele, o da encomenda, com quem pôs e a hora da chegada; sem encomenda ou sem preço, nada', async () => {
    expect(await valendo(await lancar())).toEqual([]);
    const id = await encomendar({ quantidade: 30 });
    await precoDaEncomenda(id, 3800, undefined, 'tia');
    const doAdmin = await lancar({ precoCentavos: 4000 }, 'admin');
    expect(await valendo(doAdmin)).toEqual([['40.00', false]]);
    expect((await sql('select quantidade::float as q from encomenda_coletas where coleta_id = $1', [doAdmin]))).toEqual([{ q: 10 }]);
    const herdado = await lancar({ quantidade: 5 });
    expect(await linhasDe(herdado)).toEqual([{ preco: '38.00', da_encomenda: true, definido_por: ids.tia, definido_em: new Date(relogio.agora), trocado_em: null }]);
    expect(await naTela(herdado)).toMatchObject({ precoCentavos: 3800, daEncomenda: true, anteriorCentavos: null, totalCentavos: 19000 });
    // Zero é preço.
    expect(await valendo(await lancar({ quantidade: 1, precoCentavos: 0 }, 'admin'))).toEqual([['0.00', false]]);
    // De outro fornecedor, nada.
    await encomendar({ fornecedorId: fornecedores.Maria });
    expect(await valendo(await lancar({ fornecedorId: fornecedores.Maria }))).toEqual([]);
    // Trocar pelo mesmo valor não tira a marca de herdado; por outro, tira.
    expect(await certo(por([linha(herdado, 3800, 3800)]))).toEqual({ precosSalvos: 0 });
    expect(await valendo(herdado)).toEqual([['38.00', true]]);
    await certo(por([linha(herdado, 3900, 3800)]));
    expect(await naTela(herdado)).toMatchObject({ precoCentavos: 3900, daEncomenda: false, anteriorCentavos: 3800 });
  });

  test.each([
    ['duas com o mesmo preço', 3800, 3800, [['38.00', true]]],
    ['duas com preços diferentes', 3800, 4000, []],
    ['uma delas sem preço', 3800, undefined, []],
    ['a primeira sem preço', undefined, 3800, []],
    ['as duas por zero', 0, 0, [['0.00', true]]],
  ])('abateu %s', async (_, a, b, esperado) => {
    await encomendar({ quantidade: 4, preco: a });
    await encomendar({ quantidade: 6, preco: b });
    expect(await valendo(await lancar())).toEqual(esperado);
  });

  test('chegada parcial e sobra: o preço da encomenda vale para o lançamento inteiro', async () => {
    await encomendar({ preco: 3800 });
    const [parte, resto, depois] = [await lancar({ quantidade: 4 }), await lancar({ quantidade: 11 }), await lancar({ quantidade: 1 })];
    expect(await naTela(parte)).toMatchObject({ totalCentavos: 15200, daEncomenda: true });
    expect(await naTela(resto)).toMatchObject({ totalCentavos: 41800, daEncomenda: true });
    expect(await valendo(depois)).toEqual([]);
  });

  test('o atrasado que abate uma encomenda já cancelada herda o preço dela', async () => {
    const id = await encomendar({ preco: 3800 });
    relogio.agora += 2 * HORA;
    await certo(chamar('admin', 'post', `/encomendas/${id}/cancelar`, { motivo: 'Não vai chegar' }));
    relogio.agora += HORA;
    const atrasado = await lancar({ quantidade: 3, haSegundos: 2 * 3600 });
    expect(await linhasDe(atrasado)).toMatchObject([{ preco: '38.00', da_encomenda: true, definido_em: new Date(relogio.agora) }]);
    expect(await valendo(await lancar({ quantidade: 3 }))).toEqual([]);
  });

  test('8: mudar o preço da encomenda depois só vale para o que ainda vai chegar', async () => {
    const id = await encomendar({ preco: 3800 });
    const [antes, semVer] = [await lancar({ quantidade: 4 }), await lancar({ quantidade: 1 })];
    await precoDaEncomenda(id, 4200, 3800);
    expect([await valendo(antes), await valendo(semVer)]).toEqual([[['38.00', true]], [['38.00', true]]]);
    expect(await valendo(await lancar({ quantidade: 5 }))).toEqual([['42.00', true]]);
    // Encomenda sem preço na chegada: pôr depois também não muda o que chegou.
    const outra = await encomendar({ fornecedorId: fornecedores.Maria });
    const chegou = await lancar({ quantidade: 2, fornecedorId: fornecedores.Maria });
    await precoDaEncomenda(outra, 1000);
    expect(await valendo(chegou)).toEqual([]);
  });

  describe('a sobra que passa a abater porque outro foi anulado', () => {
    // O primeiro completa a encomenda, e o segundo não abate nada.
    async function montar(preco, dados, quem) {
      const encomenda = await encomendar({ preco });
      const primeiro = await lancar();
      return { encomenda, primeiro, sobra: await lancar(dados, quem) };
    }

    test('sem preço, recebe o da encomenda, na hora em que passou a abater', async () => {
      const { primeiro, sobra } = await montar(3800);
      expect(await valendo(sobra)).toEqual([]);
      relogio.agora += HORA;
      await certo(anular(primeiro, 'ana'));
      expect(await linhasDe(sobra)).toEqual([{ preco: '38.00', da_encomenda: true, definido_por: ids.admin, definido_em: new Date(relogio.agora), trocado_em: null }]);
      // O do anulado fica guardado.
      expect(await valendo(primeiro)).toEqual([['38.00', true]]);
    });

    test('o preço posto à mão nunca é trocado, nem o zero, nem o herdado antes', async () => {
      const aoLancar = await montar(3800, { precoCentavos: 0 }, 'admin');
      await certo(anular(aoLancar.primeiro));
      expect(await linhasDe(aoLancar.sobra)).toMatchObject([{ preco: '0.00', da_encomenda: false }]);

      await sql('truncate coletas, encomendas cascade');
      const depois = await montar(3800);
      await certo(por([linha(depois.sobra, 4100)]));
      await certo(anular(depois.primeiro));
      expect(await linhasDe(depois.sobra)).toMatchObject([{ preco: '41.00', da_encomenda: false }]);

      // Abateu 5 de uma e, com a anulação, mais 5 de outra com outro preço: fica o que já tinha.
      await sql('truncate coletas, encomendas cascade');
      await encomendar({ quantidade: 10, preco: 3800 });
      const primeiro = await lancar({ quantidade: 10 });
      await encomendar({ quantidade: 5, preco: 4000 });
      const herdou = await lancar({ quantidade: 10 });
      expect(await valendo(herdou)).toEqual([['40.00', true]]);
      await certo(anular(primeiro));
      expect(await sql('select quantidade::float as q from encomenda_coletas where coleta_id = $1', [herdou])).toEqual([{ q: 5 }, { q: 5 }]);
      expect(await linhasDe(herdou)).toMatchObject([{ preco: '40.00', da_encomenda: true }]);
    });

    test('conta todas as que ela abate, não só a nova: com uma sem preço, continua sem', async () => {
      await encomendar({ quantidade: 10, preco: 3800 });
      const primeiro = await lancar({ quantidade: 10 });
      await encomendar({ quantidade: 5 });
      const sobra = await lancar({ quantidade: 10 });
      await certo(anular(primeiro));
      expect(await sql('select 1 from encomenda_coletas where coleta_id = $1', [sobra])).toHaveLength(2);
      expect(await valendo(sobra)).toEqual([]);
    });
  });
});

describe('totais', () => {
  test('9: três de 0,335 Kg a R$ 1,50 dão R$ 1,50, e 1,005 Kg a R$ 1,00 dá R$ 1,01, igual à conta à parte no banco', async () => {
    const emKg = { produtoUnidadeId: vinculos['Tomate Kg'] };
    for (let i = 0; i < 3; i += 1) await lancar({ ...emKg, quantidade: 0.335, precoCentavos: 150 }, 'admin');
    await lancar({ ...emKg, quantidade: 1.005, precoCentavos: 100, fornecedorId: fornecedores.Maria }, 'admin');
    await lancar({ quantidade: 99999, precoCentavos: 9_999_999, fornecedorId: fornecedores.Álvaro }, 'admin');
    const { fornecedores: vistos } = await verCompras(HOJE);
    expect(vistos.map((f) => [f.nome, f.totalCentavos, f.lancamentos.map((l) => l.totalCentavos)])).toEqual([
      ['Álvaro', 999_989_900_001, [999_989_900_001]],
      ['João', 150, [50, 50, 50]],
      ['Maria', 101, [101]],
    ]);
    const aParte = await sql(
      `select f.nome, (sum(round(k.quantidade * p.preco_unitario, 2)) * 100)::bigint::text as total
       from coletas k join fornecedores f on f.id = k.fornecedor_id join coleta_precos p on p.coleta_id = k.id and p.trocado_em is null group by 1`
    );
    expect(Object.fromEntries(vistos.map((f) => [f.nome, String(f.totalCentavos)]))).toEqual(Object.fromEntries(aParte.map((l) => [l.nome, l.total])));
  });

  test('10: anulado, sem preço e a marcação antiga não entram; a lista é por fornecedor e por hora', async () => {
    const [a, b, semPreco, anulado] = [
      await lancar({ precoCentavos: 4000 }, 'admin'), await lancar({ quantidade: 2, precoCentavos: 1000 }, 'admin'), await lancar(), await lancar({ precoCentavos: 9000 }, 'admin'),
    ];
    await certo(anular(anulado));
    await sql(
      `with k as (insert into coletas (produto_unidade_id, nome, unidade, quantidade, data_entrega, lancado_por, lancado_em) select $1, 'Tomate', 'Caixa', 3, '2026-12-28', $2, $3 returning id)
       insert into coleta_precos (coleta_id, preco_unitario, definido_por) select id, 50, $2 from k`,
      [vinculos['Tomate Caixa'], ids.admin, new Date(SETE_HORAS)]
    );
    const antes = await lancar({ fornecedorId: fornecedores.Álvaro, precoCentavos: 100, haSegundos: 60 }, 'admin');
    await sql("update fornecedores set ativo = false where nome = 'Álvaro'");
    const resposta = await verCompras(HOJE);
    expect(resposta).toMatchObject({ hoje: HOJE, data: HOJE, semPreco: 1, temMais: false });
    expect(resposta.fornecedores).toMatchObject([
      { id: fornecedores.Álvaro, nome: 'Álvaro', totalCentavos: 1000, semPreco: 0, lancamentos: [{ id: antes }] },
      { id: fornecedores.João, nome: 'João', totalCentavos: 42000, semPreco: 1, lancamentos: [{ id: a }, { id: b }, { id: semPreco }] },
    ]);
    const faltando = await verCompras();
    expect(faltando).toMatchObject({ hoje: HOJE, data: null, semPreco: 1, temMais: false, fornecedores: [{ nome: 'João', totalCentavos: 0, semPreco: 1, lancamentos: [{ id: semPreco }] }] });
    expect(faltando.fornecedores).toHaveLength(1);
  });

  test('o dia é o de São Paulo; sem data vêm os 200 mais novos sem preço, de todos os dias', async () => {
    const inserir = (em, quantos = 1) =>
      sql(
        `insert into coletas (id, produto_unidade_id, nome, unidade, quantidade, fornecedor_id, lancado_por, lancado_em)
         select gen_random_uuid(), $1, 'Tomate ' || g, 'Caixa', 1, $2, $3, $4::timestamptz - g * interval '1 second' from generate_series(1, $5::int) g`,
        [vinculos['Tomate Caixa'], fornecedores.João, ids.ana, em, quantos]
      );
    await inserir('2026-12-28T03:00:01Z'); // 00:00 do dia 28 em São Paulo
    await inserir('2026-12-28T03:00:00Z'); // 23:59:59 do dia 27
    const nomes = async (data) => (await verCompras(data)).fornecedores.flatMap((f) => f.lancamentos).map((l) => l.lancadoEm);
    expect(await nomes('2026-12-28')).toEqual(['2026-12-28T03:00:00.000Z']);
    expect(await nomes('2026-12-27')).toEqual(['2026-12-28T02:59:59.000Z']);
    await inserir('2026-12-01T12:00:00Z', 198);
    expect(await verCompras()).toMatchObject({ temMais: false, semPreco: 200 });
    await inserir('2026-11-01T12:00:00Z');
    const cheia = await verCompras();
    expect(cheia).toMatchObject({ temMais: true, semPreco: 201 });
    const vistos = cheia.fornecedores.flatMap((f) => f.lancamentos);
    expect(vistos).toHaveLength(200);
    expect(vistos[0].lancadoEm >= '2026-12-01').toBe(true);
    expect((await verCompras('2026-12-01')).fornecedores[0].lancamentos).toHaveLength(198);
  });
});

describe('quem pode', () => {
  test('11: só o admin em /compras, e só ele lê `coleta_precos` direto do banco', async () => {
    const id = await lancar({ precoCentavos: 3777 }, 'admin');
    for (const [quem, status] of [['ninguem', 401], ['cliente', 403], ['ana', 403], ['admin', 200]]) {
      expect([quem, (await chamar(quem, 'get', '/compras')).status]).toEqual([quem, status]);
      expect([quem, (await por([linha(id, 3777, 3777)], quem)).status]).toEqual([quem, status]);
    }
    const linhas = (quem) => lerComo(banco.pool, ids[quem], async (db) => (await db.query('select * from coleta_precos')).rowCount);
    expect([await linhas('admin'), await linhas('ana'), await linhas('cliente')]).toEqual([1, 0, 0]);
    await expect(lerComo(banco.pool, ids.admin, (db) => db.query('delete from coleta_precos'))).rejects.toThrow();
    await expect(lerComo(banco.pool, ids.ana, (db) => db.query('insert into coleta_precos (coleta_id, preco_unitario, definido_por) values ($1, 1, $2)', [id, ids.ana]))).rejects.toThrow();
  });

  test('12: com e sem preço, a resposta da Coleta é a mesma, e nenhuma fala em preço, nem para o admin', async () => {
    await encomendar({ preco: 3777, quantidade: 6 });
    const respostas = [];
    const guardar = async (res) => {
      const { status, body } = await res;
      respostas.push(JSON.stringify(body));
      return [status, semIds(JSON.stringify(body)).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'hora')];
    };
    // Um herda o preço; o outro, igual, não acha mais nada para abater.
    const [com, sem] = [doLancamento('ana', { quantidade: 6 }), doLancamento('ana', { quantidade: 6 })];
    const passos = (corpo) => [() => enviar(corpo), () => enviar(corpo)];
    const vistos = [[], []];
    for (const [i, corpo] of [com, sem].entries()) {
      for (const passo of passos(corpo)) vistos[i].push(await guardar(passo()));
    }
    expect(vistos[0]).toEqual(vistos[1]);
    expect([await valendo(com.id), await valendo(sem.id)]).toEqual([[['37.77', true]], []]);
    const lista = await certo(chamar('ana', 'get', '/coleta'));
    const formas = lista.linhas[0].lancamentos.map((l) => ({ ...l, id: null, lancadoEm: null }));
    expect(formas[0]).toEqual(formas[1]);
    // Pôr preço não muda nada do que o funcionário vê.
    const antes = await guardar(chamar('ana', 'get', '/coleta'));
    await certo(por([linha(sem.id, 3777)]));
    expect(await guardar(chamar('ana', 'get', '/coleta'))).toEqual(antes);
    await certo(enviar({ precoCentavos: 3777 }, 'admin'), 201);
    for (const quem of ['ana', 'admin']) {
      for (const url of ['/coleta', '/coleta/opcoes']) await guardar(chamar(quem, 'get', url));
    }
    await guardar(enviar({ precoCentavos: 3777 }, 'admin'));
    const [a, b] = [await guardar(anular(com.id, 'ana')), await guardar(anular(sem.id, 'ana'))];
    expect(a).toEqual(b);
    for (const texto of respostas) expect(semIds(texto)).not.toMatch(/pre[cç]o|centavos|37[.,]?77|compra/i);
  });

  test('13: funcionário que manda preço recebe 400 e nada é gravado, com ou sem preço na encomenda; cliente, 403', async () => {
    const respostas = [];
    for (const preco of [undefined, 3800]) {
      await sql('truncate coletas, encomendas cascade');
      await encomendar({ preco });
      for (const precoCentavos of [4000, 3800, 0, -1, 10_000_000]) {
        const { status, body } = await enviar({ precoCentavos });
        respostas.push(JSON.stringify([status, body]));
      }
      expect(await sql('select 1 from coletas')).toEqual([]);
      expect(await todos()).toEqual([]);
    }
    expect([...new Set(respostas)].map((r) => JSON.parse(r))).toMatchObject([
      [400, { error: { code: 'PRECO_SO_DO_DONO', field: 'precoCentavos', message: 'Só o dono põe o preço. Lance de novo sem ele.' } }],
    ]);
    expect((await enviar({ precoCentavos: 4000 }, 'cliente')).status).toBe(403);
    expect((await enviar({ precoCentavos: 4000 }, 'ninguem')).status).toBe(401);
    for (const [precoCentavos, code] of [[-1, 'PRECO_INVALIDO'], [10_000_000, 'PRECO_INVALIDO']]) expect(erroDe(await enviar({ precoCentavos }, 'admin'))).toEqual([400, code, 'precoCentavos']);
    for (const precoCentavos of ['40', 1.5, null]) expect((await enviar({ precoCentavos }, 'admin')).status).toBe(400);
    expect(await sql('select 1 from coletas')).toEqual([]);

    // Rebaixado com um lançamento com preço na fila: o reenvio do que já foi gravado continua valendo, e o novo é recusado.
    const corpo = doLancamento('tia', { precoCentavos: 4000 });
    await certo(enviar(corpo, 'tia'), 201);
    await sql("update perfis set papel = 'funcionario' where nome = 'Tia'");
    await certo(enviar(corpo, 'tia'));
    expect(codigo(await enviar({ precoCentavos: 4000 }, 'tia'))).toBe('PRECO_SO_DO_DONO');
    await certo(enviar({}, 'tia'), 201);
  });

  test('16: no resumo financeiro, só a compra com preço conta, e só no resultado; trocar e anular mudam a conta', async () => {
    const resumo = async () => {
      const [linhaDoResumo] = await lerComo(banco.pool, ids.admin, async (db) => (await db.query("select * from resumo_financeiro('2000-01-01', '2100-01-01')")).rows);
      return Object.fromEntries(Object.entries(linhaDoResumo).map(([campo, valor]) => [campo, Number(valor)]));
    };
    const id = await lancar();
    const antes = await resumo();
    expect(antes).toMatchObject({ compras: 0, resultado: 0 });
    const comCompras = (valor) => ({ ...antes, compras: valor, resultado: -valor });
    await certo(por([linha(id, 4000)]));
    expect(await resumo()).toEqual(comCompras(400));
    const outra = await lancar({ precoCentavos: 5000 }, 'admin');
    await certo(por([linha(id, 4100, 4000)]));
    expect(await resumo()).toEqual(comCompras(910));
    await certo(anular(outra));
    expect(await resumo()).toEqual(comCompras(410));
  });
});
