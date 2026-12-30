const env = require('../env');
const { createClient } = require('../database');
const { criarExemplo } = require('../exemplo');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V010, criarBanco } = require('../../../tests/bancoTemporario');

let banco;
beforeEach(async () => {
  banco = await criarBanco();
});
afterEach(() => banco.apagar());
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

test('sobre a v009 com os dados de exemplo: notas e histórico continuam iguais, só com as colunas novas', async () => {
  const config = { ...env.db, database: banco.nome };
  await criarExemplo(config);
  await sql(`${DESFAZER_V010} delete from migracoes where versao >= 10`);
  const ler = () => Promise.all(['notas', 'nota_historico', 'pedidos', 'pedido_itens', 'notas_resumo'].map((t) => sql(`select * from ${t} order by id`)));
  const [notas, historico, ...outras] = await ler();
  expect([notas.length, historico.length].every((quantas) => quantas > 0)).toBe(true);
  const client = createClient(config);
  await client.connect();
  try {
    expect((await migrar(client, MIGRATIONS.slice(0, 10))).aplicadas).toEqual([10]);
    expect(await ler()).toEqual([
      notas.map((nota) => ({ ...nota, repetida_no_dia: false })), historico.map((passo) => ({ ...passo, data_antes: null, data_depois: null })), ...outras,
    ]);
    await migrar(client, MIGRATIONS);
  } finally {
    await client.end();
  }
  expect((await criarExemplo(config)).notasCriadas).toBe(0);
});

test('duas ativas no mesmo dia só com a marca, e o histórico guarda as duas datas, diferentes, ou nenhuma', async () => {
  await sql(`
    insert into clientes (nome, telefone) values ('Mercado', '1');
    insert into enderecos (cliente_id, descricao) select id, 'Rua 1' from clientes;
    insert into perfis (nome, telefone, papel) values ('Tio', '2', 'admin')`);
  const criar = (status, repetida) =>
    sql("insert into notas (cliente_id, endereco_id, data_entrega, status, repetida_no_dia) select cliente_id, id, '2026-12-30', $1, $2 from enderecos returning id", [status, repetida]);
  const [{ id }] = await criar('aberta', false);
  for (const status of ['aberta', 'confirmada']) await expect(criar(status, false)).rejects.toMatchObject({ code: '23505', constraint: 'nota_unica_do_dia' });
  await criar('confirmada', true);
  await criar('aberta', true);
  await expect(sql('update notas set repetida_no_dia = false')).rejects.toMatchObject({ code: '23505', constraint: 'nota_unica_do_dia' });

  const registrar = (antes, depois) =>
    sql("insert into nota_historico (nota_id, status_depois, feito_por, data_antes, data_depois) select $1, 'confirmada', id, $2, $3 from perfis", [id, antes, depois]);
  await registrar(null, null);
  await registrar('2026-12-29', '2026-12-30');
  for (const [antes, depois] of [['2026-12-29', null], [null, '2026-12-30'], ['2026-12-30', '2026-12-30']]) await expect(registrar(antes, depois)).rejects.toMatchObject({ code: '23514' });
});
