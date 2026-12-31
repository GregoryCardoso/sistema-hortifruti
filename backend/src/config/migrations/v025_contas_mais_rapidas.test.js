// A v025 sobre a v024: as duas contas dão o mesmo, linha por linha, e continuam só de app_leitura. Só o texto delas muda.
const env = require('../env');
const { createClient } = require('../database');
const { criarExemplo } = require('../exemplo');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V026, criarBanco } = require('../../../tests/bancoTemporario');

const doTexto = (migracao, inicio, fim) => migracao.sql.slice(migracao.sql.indexOf(inicio), fim ? migracao.sql.indexOf(fim) : undefined);
// Volta às contas da v015 e da v021, sem apagar o que depende delas.
const DESFAZER = [
  doTexto(MIGRATIONS[14], 'create view fornecedores_resumo', 'grant select on fornecedores_resumo'),
  doTexto(MIGRATIONS[20], 'create function resumo_financeiro', 'revoke execute'),
].map((texto) => texto.replace(/^create /, 'create or replace ')).join('\n');

test('as contas novas dão o mesmo que as antigas, e quem lê não muda', async () => {
  const banco = await criarBanco();
  const config = { ...env.db, database: banco.nome };
  const client = createClient(config);
  try {
    await client.connect();
    const sql = async (texto, valores) => (await client.query(texto, valores)).rows;
    await criarExemplo(config);
    const [{ admin }] = await sql("select id as admin from perfis where papel = 'admin' and ativo limit 1");
    await sql("select set_config('app.usuario_id', $1, false)", [admin]);
    await sql("insert into fornecedores (nome) values ('Sem nada'), ('Sem preço'), ('Com tudo'), ('Só pago')");
    const lancar = (nome, preco, anulado) =>
      sql(
        `with k as (
           insert into coletas (fornecedor_id, produto_unidade_id, nome, unidade, quantidade, lancado_por, anulado_por, anulado_em, motivo_anulacao)
           select f.id, (select id from produto_unidades order by id limit 1), 'Teste', 'Kg', 3.335, $1::uuid, case when $4::boolean then $1::uuid end, case when $4::boolean then now() end, case when $4::boolean then 'Errado' end
           from fornecedores f where f.nome = $2 returning id
         ) insert into coleta_precos (coleta_id, preco_unitario, definido_por, trocado_em)
           select k.id, x.preco, $1::uuid, x.trocado from k, (values ($3::numeric, null::timestamptz), (99, now())) x(preco, trocado) where $3::numeric is not null`,
        [admin, nome, preco, anulado]
      );
    for (const [nome, preco, anulado] of [['Sem preço', null, false], ['Com tudo', '7.77', false], ['Com tudo', '0.01', false], ['Com tudo', null, false], ['Com tudo', '50', true]]) await lancar(nome, preco, anulado);
    for (const [nome, estornado] of [['Com tudo', false], ['Com tudo', true], ['Só pago', false]]) {
      await sql(
        `insert into pagamentos_fornecedor (id, fornecedor_id, valor, metodo, pago_em, lancado_por, estornado_por, estornado_em, motivo_estorno)
         select gen_random_uuid(), id, 10.55, 'pix', current_date, $1::uuid, case when $3::boolean then $1::uuid end, case when $3::boolean then now() end, case when $3::boolean then 'Errado' end from fornecedores where nome = $2`,
        [admin, nome, estornado]
      );
    }
    const contas = async () => [
      await sql('select * from fornecedores_resumo order by id'),
      await sql('select * from resumo_financeiro(current_date, current_date)'),
      await sql('select * from resumo_financeiro(current_date - 30, current_date + 2)'),
      await sql('select * from resumo_financeiro(current_date - 365, current_date + 2)'),
      await sql("select relacl::text, reloptions from pg_class where relname = 'fornecedores_resumo'"),
      await sql("select proacl::text, prosecdef, proconfig, provolatile from pg_proc where proname = 'resumo_financeiro'"),
    ];
    await sql(`${DESFAZER}; ${DESFAZER_V026} delete from migracoes where versao >= 25`);
    const antes = await contas();
    expect(await sql('select f.nome, r.comprado, r.pago, r.falta_pagar, r.sem_preco from fornecedores_resumo r join fornecedores f using (id) order by f.criado_em, f.nome')).toEqual(
      expect.arrayContaining([
        { nome: 'Sem nada', comprado: '0', pago: '0', falta_pagar: '0', sem_preco: '0' },
        { nome: 'Sem preço', comprado: '0', pago: '0', falta_pagar: '0', sem_preco: '1' },
        { nome: 'Com tudo', comprado: '25.94', pago: '10.55', falta_pagar: '15.39', sem_preco: '1' },
        { nome: 'Só pago', comprado: '0', pago: '10.55', falta_pagar: '-10.55', sem_preco: '0' },
      ])
    );
    expect(Number(antes[3][0].vendido_notas)).toBeGreaterThan(0);
    expect((await migrar(client, MIGRATIONS.slice(0, 25))).aplicadas).toEqual([25]);
    expect(await contas()).toEqual(antes);
  } finally {
    await client.end();
    await banco.apagar();
  }
});
