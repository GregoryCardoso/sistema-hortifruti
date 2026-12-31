// A v021 sobre a v020 com dados: nenhuma linha muda, a conta ganha as compras e o fornecedor, e rodar de novo não faz nada (critério 10 da 4.1).
const env = require('../env');
const { createClient } = require('../database');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V021, criarBanco } = require('../../../tests/bancoTemporario');

test('nenhuma linha muda, `pago_por` começa vazio, e o resumo passa a contar a compra e o pagamento ao fornecedor', async () => {
  const banco = await criarBanco();
  const client = createClient({ ...env.db, database: banco.nome });
  try {
    await client.connect();
    const sql = async (texto) => (await client.query(texto)).rows;
    const funcao = async () => (await sql("select prosecdef as definer, proconfig as config, proacl::text as acesso from pg_proc where proname = 'resumo_financeiro'"));
    const nova = await funcao();
    await sql(`${DESFAZER_V021} delete from migracoes where versao >= 21`);
    await sql(`
      insert into perfis (nome, telefone, papel) values ('Tio', '1', 'admin');
      insert into fornecedores (nome) values ('João');
      insert into coletas (unidade_digitada_id, nome, unidade, quantidade, fornecedor_id, lancado_por, lancado_em)
        select u.id, 'Jiló', u.nome, 2.5, f.id, p.id, '2026-12-28T10:00:00Z' from fornecedores f, perfis p, unidades u where u.nome = 'Kg';
      insert into coleta_precos (coleta_id, preco_unitario, definido_por) select k.id, 4, p.id from coletas k, perfis p;
      insert into pagamentos_fornecedor (id, fornecedor_id, valor, metodo, pago_em, lancado_por) select gen_random_uuid(), f.id, 7, 'cheque', '2026-12-28', p.id from fornecedores f, perfis p;
      insert into vendas_pedra (id, data, valor_pix, vendido_por) select gen_random_uuid(), '2026-12-28', 100, id from perfis;
      insert into lancamentos (id, tipo, categoria_id, valor, data, pago_em, criado_por) select gen_random_uuid(), 'despesa', c.id, 30, '2026-12-28', '2026-12-28', p.id from categorias_financeiras c, perfis p where c.nome = 'Combustível'`);
    const TABELAS = ['coletas', 'coleta_precos', 'pagamentos_fornecedor', 'vendas_pedra', 'categorias_financeiras'];
    const linhas = async () => {
      const lidas = [];
      for (const tabela of TABELAS) lidas.push(await sql(`select * from ${tabela} order by id`));
      return lidas;
    };
    const retrato = async () => [
      ...(await linhas()),
      await sql("select to_jsonb(l) - 'pago_por' as linha from lancamentos l"),
      await sql("select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and column_name <> 'pago_por' order by 1, ordinal_position"),
      await sql('select tablename, policyname, cmd, qual from pg_policies order by 1, 2'),
    ];
    // A função só responde ao admin.
    const resumo = async () => {
      await sql("select set_config('app.usuario_id', (select id::text from perfis), false)");
      const [linha] = await sql("select * from resumo_financeiro('2026-12-01', '2026-12-31')");
      return Object.fromEntries(Object.entries(linha).map(([campo, valor]) => [campo, Number(valor)]));
    };
    const antes = await retrato();
    const velho = await resumo();
    expect(velho).toEqual({ vendido_notas: 0, vendido_pedra: 100, receitas_avulsas: 0, despesas: 30, resultado: 70, entrou: 100, saiu: 30, movimento_caixa: 70 });
    expect((await migrar(client, MIGRATIONS.slice(0, 21))).aplicadas).toEqual([21]);
    expect((await migrar(client, MIGRATIONS.slice(0, 21))).aplicadas).toEqual([]);
    expect(await retrato()).toEqual(antes);
    expect(await sql('select pago_por from lancamentos')).toEqual([{ pago_por: null }]);
    expect(await resumo()).toEqual({ ...velho, compras: 10, resultado: 60, saiu: 37, movimento_caixa: 63 });
    expect(await funcao()).toEqual(nova);
    expect(nova).toEqual([{ definer: false, config: ['search_path=public, pg_temp'], acesso: expect.stringMatching(/app_leitura=X/) }]);
    expect(nova[0].acesso).not.toMatch(/[{,]=X/);
  } finally {
    await client.end();
    await banco.apagar();
  }
});
