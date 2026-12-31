// A v019 sobre a v018 com vendas dos dois tipos: mantém valores e quantidades e preenche nome, unidade e hora (critério 27 da 2.4).
const env = require('../env');
const { createClient } = require('../database');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V019, criarBanco } = require('../../../tests/bancoTemporario');

test('preenche a hora e o nome da época, e o resto fica igual', async () => {
  const banco = await criarBanco();
  const client = createClient({ ...env.db, database: banco.nome });
  try {
    await client.connect();
    const sql = async (texto) => (await client.query(texto)).rows;
    await sql(`${DESFAZER_V019} delete from migracoes where versao >= 19`);
    await sql(`
      insert into perfis (nome, telefone, papel) values ('Tio', '1', 'admin');
      insert into produtos (nome) values ('Tomate');
      insert into produto_unidades (produto_id, unidade_id, conteudo) select p.id, u.id, '20 kg' from produtos p, unidades u where u.nome = 'Caixa';
      insert into vendas_pedra (id, data, valor_pix, valor_cartao, vendido_por, criado_em)
        select gen_random_uuid(), '2026-12-28', g, 0.55, p.id, '2026-12-28T10:00:00Z'::timestamptz + g * interval '1 hour' from perfis p, generate_series(1, 2) g;
      insert into venda_pedra_itens (venda_id, produto_unidade_id, quantidade, preco_unitario)
        select s.id, v.id, 1, 0.5 from vendas_pedra s, produto_unidades v where s.valor_pix = 1;
      insert into venda_pedra_itens (venda_id, produto_unidade_id, nome_digitado, unidade_digitada_id, quantidade, preco_unitario)
        select s.id, v.id, 'os dois', u.id, 2, 0.4 from vendas_pedra s, produto_unidades v, unidades u where s.valor_pix = 1 and u.nome = 'Kg';
      insert into venda_pedra_itens (venda_id, nome_digitado, unidade_digitada_id, quantidade, preco_unitario)
        select s.id, 'Jiló', u.id, 0.335, 1.5 from vendas_pedra s, unidades u where s.valor_pix = 1 and u.nome = 'Kg'`);
    const vendas = await sql('select * from vendas_pedra order by criado_em');
    const itens = await sql('select id, venda_id, produto_unidade_id, quantidade, preco_unitario from venda_pedra_itens order by quantidade');
    const politicas = () => sql('select tablename, policyname, cmd, qual from pg_policies order by 1, 2');
    const regras = await politicas();
    expect((await migrar(client, MIGRATIONS.slice(0, 19))).aplicadas).toEqual([19]);
    expect((await migrar(client, MIGRATIONS.slice(0, 19))).aplicadas).toEqual([]);

    expect(await sql('select * from vendas_pedra order by criado_em')).toEqual(vendas.map((venda) => ({ ...venda, vendida_em: venda.criado_em })));
    expect(await sql('select id, venda_id, produto_unidade_id, quantidade, preco_unitario from venda_pedra_itens order by quantidade')).toEqual(itens);
    expect(await sql('select nome, unidade, conteudo, unidade_digitada_id is null as do_catalogo from venda_pedra_itens order by quantidade')).toEqual([
      { nome: 'Jiló', unidade: 'Kg', conteudo: null, do_catalogo: false },
      { nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', do_catalogo: true },
      { nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', do_catalogo: true },
    ]);
    expect(await politicas()).toEqual(regras);
    await expect(sql('update venda_pedra_itens set unidade_digitada_id = null')).rejects.toMatchObject({ code: '23514' });
  } finally {
    await client.end();
    await banco.apagar();
  }
});
