// A v017 sobre a v016 com dados: preenche o endereço só das já entregues e não muda mais nada.
const env = require('../env');
const { createClient } = require('../database');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V017, criarBanco } = require('../../../tests/bancoTemporario');

test('só a nota entregue recebe o endereço, e o resto fica igual', async () => {
  const banco = await criarBanco();
  const client = createClient({ ...env.db, database: banco.nome });
  try {
    await client.connect();
    const sql = async (texto) => (await client.query(texto)).rows;
    await sql(`${DESFAZER_V017} delete from migracoes where versao >= 17`);
    await sql(`
      insert into perfis (nome, telefone, papel) values ('Tio', '1', 'admin');
      insert into clientes (nome, telefone) values ('Loja', '2');
      insert into enderecos (cliente_id, descricao) select id, 'Rua 1' from clientes;
      insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_por, entregue_em)
        select c.id, e.id, '2026-12-28', s::status_nota, case when s = 'entregue' then p.id end, case when s = 'entregue' then now() end
        from clientes c, enderecos e, perfis p, unnest(array['entregue', 'em_rota', 'confirmada']) s`);
    const antes = await sql('select * from notas order by numero');
    expect((await migrar(client, MIGRATIONS.slice(0, 17))).aplicadas).toEqual([17]);
    expect((await migrar(client, MIGRATIONS.slice(0, 17))).aplicadas).toEqual([]);
    expect(await sql('select * from notas order by numero')).toEqual(antes.map((nota) => ({ ...nota, endereco_entregue: nota.status === 'entregue' ? 'Rua 1' : null })));
  } finally {
    await client.end();
    await banco.apagar();
  }
});
