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
const indice = () => sql("select indexdef from pg_indexes where indexname = 'edicoes_por_item'");
// As colunas que vieram depois, na v010 e na v018. A da v017 depende do status.
const DA_V010 = { notas: { repetida_no_dia: false }, nota_historico: { data_antes: null, data_depois: null }, pagamento_notas: { uso_id: null } };
const NOVO = [{ indexdef: 'CREATE INDEX edicoes_por_item ON public.nota_edicoes USING btree (pedido_item_id, editado_em)' }];

test('banco novo tem o índice', async () => {
  expect(await indice()).toEqual(NOVO);
});

test('sobre a v007 com os dados de exemplo e uma edição: cria o índice e não muda mais nada', async () => {
  const config = { ...env.db, database: banco.nome };
  await criarExemplo(config);
  await sql(`insert into nota_edicoes (nota_id, pedido_item_id, qtd_antes, qtd_depois, motivo, editado_por)
    select p.nota_id, i.id, 2, 1, 'x', p.criado_por from pedido_itens i join pedidos p on p.id = i.pedido_id limit 1`);
  await sql(`${DESFAZER_V010} drop function e_da_equipe(uuid); drop index edicoes_por_item; delete from migracoes where versao >= 8`);
  const TABELAS = ['notas', 'pedidos', 'pedido_itens', 'nota_edicoes', 'nota_historico', 'pagamento_notas'];
  const ler = () => Promise.all(TABELAS.map((t) => sql(`select * from ${t} order by id`)));
  const antes = await ler();
  const client = createClient(config);
  await client.connect();
  try {
    expect((await migrar(client, MIGRATIONS.slice(0, 8))).aplicadas).toEqual([8]);
    expect([await indice(), await ler()]).toEqual([NOVO, antes]);
    await migrar(client, MIGRATIONS);
  } finally {
    await client.end();
  }
  expect(await indice()).toEqual(NOVO);
  // As colunas da v010 entram vazias, e o resto não muda.
  expect(await ler()).toEqual(antes.map((linhas, i) => linhas.map((linha) => ({
    ...linha, ...DA_V010[TABELAS[i]], ...(TABELAS[i] === 'notas' && { endereco_entregue: linha.status === 'entregue' ? expect.any(String) : null }),
  }))));
  expect((await criarExemplo(config)).notasCriadas).toBe(0);
});
