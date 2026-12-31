// A v012 sobre a v011: a marcação de antes vira lançamento sem perder nada (critério 9 da 1.10b).
const env = require('../env');
const { createClient } = require('../database');
const { criarExemplo } = require('../exemplo');
const { migrar } = require('../migrar');
const { MIGRATIONS } = require('.');
const { DESFAZER_V012, criarBanco } = require('../../../tests/bancoTemporario');
const { ligar } = require('../../../tests/loginApoio');

let banco;
beforeEach(async () => {
  banco = await criarBanco();
});
afterEach(() => banco.apagar());
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;
const DO_BANCO = `select conname, pg_get_constraintdef(oid) as regra from pg_constraint where conrelid = 'coletas'::regclass and contype <> 'n' order by conname`;

async function comCliente(fn) {
  const client = createClient({ ...env.db, database: banco.nome });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

test('mesmas linhas, quantidades, autores, horas e data de entrega, com nome e unidade, no dia em que foram marcadas', async () => {
  // 03:30 do dia 28 em UTC ainda é dia 28, e 02:30 ainda é dia 27 em São Paulo.
  const relogio = { agora: Date.parse('2026-12-28T15:00:00Z') };
  const sistema = await ligar(banco, relogio);
  try {
    const admin = await sistema.admin();
    await sql(`${DESFAZER_V012} delete from migracoes where versao >= 12`);
    await sql(`
      insert into perfis (nome, telefone, papel) values ('Ana', '10900000002', 'funcionario');
      insert into clientes (nome, telefone) values ('Mercado', '1');
      insert into enderecos (cliente_id, descricao) select id, 'Rua 1' from clientes;
      insert into produtos (nome) values ('Tomate'), ('Couve');
      insert into produto_unidades (produto_id, unidade_id, conteudo) select p.id, u.id, '20 kg' from produtos p, unidades u where u.nome = 'Caixa';
      insert into notas (cliente_id, endereco_id, data_entrega) select cliente_id, id, '2026-12-30' from enderecos;
      insert into pedidos (nota_id, criado_por) select n.id, a.id from notas n, perfis a where a.papel = 'admin';
      insert into pedido_itens (pedido_id, nome_digitado, unidade_digitada_id, nome, unidade, qtd_pedida, qtd_entregue) select p.id, 'gilo', u.id, 'gilo', u.nome, 2, 2 from pedidos p, unidades u where u.nome = 'Kg';
      insert into coletas (data_entrega, produto_unidade_id, qtd_coletada, atualizado_por, atualizado_em)
        select '2026-12-30', v.id, 16.5, a.id, '2026-12-28T02:30:00Z' from produto_unidades v join produtos p on p.id = v.produto_id, perfis a where p.nome = 'Tomate' and a.nome = 'Ana';
      insert into coletas (data_entrega, produto_unidade_id, qtd_coletada, atualizado_por, atualizado_em)
        select '2026-12-30', v.id, 0, a.id, '2026-12-28T03:30:00Z' from produto_unidades v join produtos p on p.id = v.produto_id, perfis a where p.nome = 'Couve' and a.nome = 'Ana';
      insert into coletas (data_entrega, pedido_item_id, qtd_coletada, atualizado_por, atualizado_em) select '2026-12-30', i.id, 1.125, a.id, '2026-12-28T03:30:00Z' from pedido_itens i, perfis a where a.papel = 'admin'`);
    const antes = await sql('select * from coletas order by id');
    expect(antes).toHaveLength(3);
    await comCliente(async (client) => {
      expect((await migrar(client, MIGRATIONS.slice(0, 12))).aplicadas).toEqual([12]);
      expect((await migrar(client, MIGRATIONS.slice(0, 12))).aplicadas).toEqual([]);
    });
    const nomes = { 16.5: ['Tomate', 'Caixa', '20 kg'], 0: ['Couve', 'Caixa', '20 kg'], 1.125: ['gilo', 'Kg', null] };
    expect(await sql('select * from coletas order by id')).toEqual(
      antes.map(({ qtd_coletada: quantidade, atualizado_por: lancado_por, atualizado_em: lancado_em, ...resto }) => {
        const [nome, unidade, conteudo] = nomes[Number(quantidade)];
        return {
          ...resto, quantidade, lancado_por, lancado_em, recebido_em: lancado_em, nome, unidade, conteudo, unidade_digitada_id: null, fornecedor_id: null, anulado_por: null, anulado_em: null, motivo_anulacao: null,
        };
      })
    );

    // A API de hoje precisa do banco de hoje.
    await comCliente((client) => migrar(client, MIGRATIONS));
    await sql("update produtos set nome = 'Outro nome' where nome = 'Tomate'");
    const ver = async (data) =>
      (await admin.chamar('get', `/coleta?data=${data}`)).body.data.linhas.map(({ tipo, nome, unidade, conteudo, unidadeId, coletado, lancamentos: [l, ...mais] }) => [
        tipo, nome, unidade, conteudo, unidadeId !== null, coletado, l.fornecedor, l.lancadoPor, mais.length,
      ]);
    expect(await ver('2026-12-27')).toEqual([['produto', 'Tomate', 'Caixa', '20 kg', true, 16.5, null, 'Ana', 0]]);
    // A zerada não aparece, e a de item não abre Lançar: não tem `unidadeId`.
    expect(await ver('2026-12-28')).toEqual([['escrito', 'gilo', 'Kg', null, false, 1.125, null, 'Tio', 0]]);

    // Para dar dono à antiga, anula-se. A zerada é como se não existisse.
    const idDe = (qtd) => antes.find((k) => Number(k.qtd_coletada) === qtd).id;
    const anular = async (id) => (await admin.chamar('post', `/coleta/lancamentos/${id}/anular`, { motivo: 'Sem fornecedor' })).status;
    expect([await anular(idDe(16.5)), await anular(idDe(1.125)), await anular(idDe(0))]).toEqual([200, 200, 404]);
    await expect(sql('delete from pedido_itens')).rejects.toMatchObject({ code: '23503' });
  } finally {
    await sistema.desligar();
  }
});

test('sobre a v011 com os dados de exemplo nada mais muda, e desfazer e refazer dá as mesmas regras', async () => {
  await criarExemplo({ ...env.db, database: banco.nome });
  const regras = await sql(DO_BANCO);
  await sql(`${DESFAZER_V012} delete from migracoes where versao >= 12`);
  const ler = () => Promise.all(['clientes', 'perfis', 'notas', 'pedidos', 'pedido_itens', 'fornecedores', 'produtos'].map((t) => sql(`select * from ${t} order by id`)));
  const antes = await ler();
  await comCliente((client) => migrar(client, MIGRATIONS));
  // A v017 guarda o endereço nas notas já entregues. A v023 dá a coluna nova a `perfis`.
  const [clientes, perfis, notas, ...outras] = antes;
  expect(await ler()).toEqual([clientes, perfis.map((perfil) => ({ ...perfil, fornecedor_id: null })), notas.map((nota) => ({ ...nota, endereco_entregue: nota.status === 'entregue' ? expect.any(String) : null })), ...outras]);
  expect((await sql(DO_BANCO)).map(({ regra }) => regra).sort()).toEqual(regras.map(({ regra }) => regra).sort());
});

test('o banco exige um produto só, nome, unidade, e autor e motivo ao anular', async () => {
  await sql(`
    insert into perfis (nome, telefone, papel) values ('Tio', '1', 'admin');
    insert into produtos (nome) values ('Tomate');
    insert into produto_unidades (produto_id, unidade_id) select p.id, u.id from produtos p, unidades u where u.nome = 'Caixa'`);
  const lancar = (colunas, valores) => sql(`insert into coletas (nome, unidade, quantidade, lancado_por, ${colunas}) select 'Tomate', 'Caixa', 1, a.id, ${valores} from perfis a, produto_unidades v`);
  await lancar('produto_unidade_id', 'v.id');
  // Várias linhas do mesmo produto no mesmo dia: é o que mudou.
  await lancar('produto_unidade_id', 'v.id');
  await lancar('unidade_digitada_id', 'v.unidade_id');
  await lancar('produto_unidade_id, anulado_em, anulado_por, motivo_anulacao', "v.id, now(), a.id, 'erro'");
  for (const [colunas, valores] of [
    ['produto_unidade_id, unidade_digitada_id', 'v.id, v.unidade_id'],
    ['data_entrega', "'2026-12-30'"],
    ['produto_unidade_id, anulado_em', 'v.id, now()'],
    ['produto_unidade_id, anulado_em, anulado_por', 'v.id, now(), a.id'],
  ]) await expect(lancar(colunas, valores)).rejects.toMatchObject({ code: '23514' });
  for (const coluna of ['nome', 'unidade', 'recebido_em', 'lancado_por']) await expect(sql(`update coletas set ${coluna} = null`)).rejects.toMatchObject({ code: '23502' });
});
