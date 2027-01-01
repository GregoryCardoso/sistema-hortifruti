// As perdas (RN63) pela API, com banco de verdade: lançar, reenviar, anular, o sigilo e o que elas não mudam.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { lerComo } = require('../config/transacao');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const SETE_HORAS = Date.parse('2026-12-28T10:00:00Z');
const relogio = { agora: SETE_HORAS };
const pessoas = {};
const ids = {};
let banco;
let sistema;
let tomate;
let caixa;
let kg;
let unidadeKg;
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
  [{ id: tomate }] = await sql("insert into produtos (nome) values ('Tomate') returning id");
  const vincular = async (unidade, conteudo) =>
    (await sql('insert into produto_unidades (produto_id, unidade_id, conteudo) select $1, id, $3 from unidades where nome = $2 returning id', [tomate, unidade, conteudo]))[0].id;
  [caixa, kg] = [await vincular('Caixa', '20 kg'), await vincular('Kg', null)];
  [{ id: unidadeKg }] = await sql("select id from unidades where nome = 'Kg'");
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = SETE_HORAS;
  await sql("truncate perdas; update produtos set nome = 'Tomate', ativo = true");
});

const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const lancar = (quem, dados = {}) => chamar(quem, 'post', '/perdas', { id: randomUUID(), quantidade: 2, ...('nome' in dados ? {} : { produtoUnidadeId: caixa }), ...dados });
const anular = (quem, id, motivo = 'Quantidade errada') => chamar(quem, 'post', `/perdas/${id}/anular`, { motivo });
const listar = async () => certo(chamar('admin', 'get', '/perdas'));
const quantas = async () => (await sql('select count(*)::int as n from perdas'))[0].n;

test('1 e 3: do catálogo, em Kg quebrado e escrita à mão, com e sem motivo, sem coleta nenhuma', async () => {
  const { perda, repetido } = await certo(lancar('admin', { motivo: ' Estragou ' }), 201);
  expect(repetido).toBe(false);
  expect(perda).toEqual({
    id: perda.id, produtoUnidadeId: caixa, unidadeId: null, aceitaFracao: false, nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', quantidade: 2, motivo: 'Estragou', lancadoEm: '2026-12-28T10:00:00.000Z', lancadoPor: expect.any(String), anulacao: null,
  });
  relogio.agora += 60_000;
  expect((await certo(lancar('admin', { produtoUnidadeId: kg, quantidade: 3.5 }), 201)).perda).toMatchObject({ unidade: 'Kg', quantidade: 3.5, motivo: null });
  relogio.agora += 60_000;
  expect((await certo(lancar('tia', { nome: 'Jiló', unidadeId: unidadeKg, quantidade: 0.125, motivo: '' }), 201)).perda).toMatchObject({ produtoUnidadeId: null, unidadeId: unidadeKg, aceitaFracao: true, nome: 'Jiló', conteudo: null, quantidade: 0.125, motivo: null, lancadoPor: 'Tia' });
  const { hoje, perdas, temMais } = await listar();
  expect([hoje, temMais, perdas.map(({ nome, unidade }) => `${nome} ${unidade}`)]).toEqual(['2026-12-28', false, ['Jiló Kg', 'Tomate Kg', 'Tomate Caixa']]);
});

test('1: o que não vale é recusado, e nada é gravado', async () => {
  for (const [dados, esperado] of [
    [{ quantidade: 2.5 }, [400, 'QUANTIDADE_INTEIRA', 'quantidade']],
    [{ quantidade: 0 }, [400, 'CAMPO_INVALIDO', 'quantidade']],
    [{ quantidade: -1 }, [400, 'CAMPO_INVALIDO', 'quantidade']],
    [{ id: 'x' }, [400, 'CAMPO_INVALIDO', 'id']],
    [{ motivo: 'a'.repeat(201) }, [400, 'TEXTO_LONGO', 'motivo']],
    [{ produtoUnidadeId: randomUUID() }, [404, 'ITEM_NAO_ENCONTRADO', 'produtoUnidadeId']],
    [{ nome: 'Jiló' }, [400, 'CAMPO_OBRIGATORIO', 'unidadeId']],
    [{ nome: 'Jiló', unidadeId: unidadeKg, produtoUnidadeId: caixa }, [400, 'CAMPO_INVALIDO', 'produtoUnidadeId']],
    [{ lancadoPor: ids.tia }, [400, 'CAMPO_DESCONHECIDO', undefined]],
  ]) expect(erroDe(await lancar('admin', dados))).toEqual(esperado);
  expect(await quantas()).toBe(0);
});

test('produto desativado é aceito, e renomear não muda a perda (7)', async () => {
  await sql('update produtos set ativo = false');
  await certo(lancar('admin'), 201);
  await sql("update produtos set nome = 'Outro nome'");
  expect((await listar()).perdas[0].nome).toBe('Tomate');
});

test('2: o mesmo id dez vezes ao mesmo tempo grava uma; de outro admin é recusado; reenviar a anulada não a revive', async () => {
  const id = randomUUID();
  const respostas = await Promise.all(Array.from({ length: 10 }, () => lancar('admin', { id })));
  expect(respostas.map(({ status }) => status).sort()).toEqual([...Array(9).fill(200), 201]);
  expect(await quantas()).toBe(1);
  expect(erroDe(await lancar('tia', { id }))).toEqual([409, 'ID_JA_USADO', undefined]);
  await certo(anular('tia', id));
  const { perda, repetido } = await certo(lancar('admin', { id, quantidade: 9 }));
  expect([repetido, perda.quantidade, perda.anulacao.por]).toEqual([true, 2, 'Tia']);
});

test('4: anular exige motivo, guarda quem, quando e por quê, e repetir não muda', async () => {
  const { perda: { id } } = await certo(lancar('admin'), 201);
  expect(erroDe(await anular('admin', id, ''))).toEqual([400, 'CAMPO_OBRIGATORIO', 'motivo']);
  expect(erroDe(await anular('admin', id, '   '))).toEqual([400, 'CAMPO_OBRIGATORIO', 'motivo']);
  relogio.agora += 3_600_000;
  const anulacao = { por: 'Tia', em: '2026-12-28T11:00:00.000Z', motivo: 'Quantidade errada' };
  expect((await certo(anular('tia', id))).perda.anulacao).toEqual(anulacao);
  relogio.agora += 3_600_000;
  expect((await certo(anular('admin', id, 'Outro'))).perda.anulacao).toEqual(anulacao);
  expect((await listar()).perdas.map((p) => p.anulacao)).toEqual([anulacao]);
  for (const errado of [randomUUID(), 'x']) expect(erroDe(await anular('admin', errado))).toEqual([404, 'PERDA_NAO_ENCONTRADA', undefined]);
});

test('5: só o admin usa as rotas, e pelo banco ninguém mais lê', async () => {
  const { perda: { id } } = await certo(lancar('admin'), 201);
  for (const [quem, status] of [['ninguem', 401], ['cliente', 403], ['ana', 403]]) {
    for (const res of [await chamar(quem, 'get', '/perdas'), await lancar(quem), await anular(quem, id)]) expect(res.status).toBe(status);
  }
  const lidas = (quem) => lerComo(banco.pool, ids[quem], async (db) => (await db.query('select id from perdas')).rows.length);
  expect([await lidas('ana'), await lidas('cliente'), await lidas('admin')]).toEqual([0, 0, 1]);
  expect(await sql('select anulado_em from perdas')).toEqual([{ anulado_em: null }]);
});

test('6: lançar e anular não mudam a coleta, as compras, os fornecedores nem o financeiro', async () => {
  const [{ id: fornecedorId }] = await sql("insert into fornecedores (nome) values ('João') returning id");
  await certo(chamar('ana', 'post', '/coleta/lancamentos', { id: randomUUID(), pessoaId: ids.ana, fornecedorId, quantidade: 10, haSegundos: 0, produtoUnidadeId: caixa }), 201);
  await certo(chamar('admin', 'post', '/encomendas', { id: randomUUID(), fornecedorId, quantidade: 5, produtoUnidadeId: caixa }), 201);
  const retrato = async () => [
    ...(await Promise.all(['/coleta', '/encomendas', '/compras', '/fornecedores', `/fornecedores/${fornecedorId}/conta`].map((url) => certo(chamar('admin', 'get', url))))),
    ...(await Promise.all(['notas', 'lancamentos', 'pagamentos'].map((tabela) => sql(`select * from ${tabela}`)))),
  ];
  const antes = await retrato();
  const { perda } = await certo(lancar('admin', { quantidade: 99 }), 201);
  expect(await retrato()).toEqual(antes);
  await certo(anular('admin', perda.id));
  expect(await retrato()).toEqual(antes);
});

test('a lista traz as 100 mais novas e avisa que há mais', async () => {
  const encher = (n) =>
    sql(
      `insert into perdas (id, produto_unidade_id, nome, unidade, quantidade, lancado_por, lancado_em)
       select gen_random_uuid(), $1, 'Tomate', 'Caixa', g, $2, $3::timestamptz - g * interval '1 hour' from generate_series(1, $4::int) g`,
      [caixa, ids.admin, new Date(SETE_HORAS), n]
    );
  await encher(100);
  expect((await listar()).temMais).toBe(false);
  await sql('truncate perdas');
  await encher(101);
  const { perdas, temMais } = await listar();
  expect([temMais, perdas.length, perdas[0].quantidade, perdas.at(-1).quantidade]).toEqual([true, 100, 1, 100]);
});
