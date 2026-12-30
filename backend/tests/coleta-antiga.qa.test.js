// 1.10b: depois da v012, as marcações de antes convivem com os lançamentos novos (critério 9), em um banco que veio mesmo da v011.
const { randomUUID } = require('crypto');
const env = require('../src/config/env');
const { migrarBanco } = require('../src/config/migrar');
const { DESFAZER_V012, criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, ligar } = require('./loginApoio');

// 15:00 em São Paulo. As marcações são deste mesmo dia, para uma entrega de três dias depois.
const HOJE = '2026-12-27';
const relogio = { agora: Date.parse('2026-12-27T18:00:00Z') };
let banco, sistema;
const pessoas = {}, ids = {}, vinculos = {}, antigas = {};
let kg, joao, pedido;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;
const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
const codigo = ({ body }) => body.error?.code ?? 'ok';

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  for (const [quem, dados] of [['ana', FUNCIONARIO], ['caio', { nome: 'Caio', telefone: '10900000003', papel: 'funcionario' }]]) {
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(dados.telefone);
  }
  const bia = await sistema.comoCliente('Bia', '10900000011');
  pessoas.bia = await sistema.dentro(bia);
  const [{ id: enderecoId }] = await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Rua 1') returning id", [bia.clienteId]);
  kg = (await sql("select id from unidades where nome = 'Kg'"))[0].id;
  for (const nome of ['Tomate', 'Couve']) {
    vinculos[nome] = (await sql(
      "with p as (insert into produtos (nome) values ($1) returning id) insert into produto_unidades (produto_id, unidade_id, conteudo) select p.id, u.id, '20 kg' from p, unidades u where u.nome = 'Caixa' returning id", [nome]
    ))[0].id;
  }
  joao = (await sql("insert into fornecedores (nome) values ('João') returning id"))[0].id;
  const res = await chamar('bia', 'post', '/pedidos', {
    id: randomUUID(), dataEntrega: '2026-12-30', enderecoId, itens: [{ produtoUnidadeId: vinculos.Tomate, quantidade: 2 }], itensDigitados: [{ nome: 'jiló', unidadeId: kg, quantidade: 5 }],
  });
  expect(res.body.error).toBeUndefined();
  ({ pedido } = res.body.data);

  await sql(`${DESFAZER_V012} delete from migracoes where versao >= 12`);
  const marcar = async (nome, colunas, id, qtd, quem) => {
    antigas[nome] = (await sql(
      `insert into coletas (data_entrega, ${colunas}, qtd_coletada, atualizado_por, atualizado_em) values ('2026-12-30', $1, $2, $3, '2026-12-27T15:00:00Z') returning id`, [id, qtd, ids[quem]]
    ))[0].id;
  };
  await marcar('produto', 'produto_unidade_id', vinculos.Tomate, 16, 'ana');
  await marcar('zerada', 'produto_unidade_id', vinculos.Couve, 0, 'ana');
  await marcar('item', 'pedido_item_id', pedido.itens.find((i) => i.nome === 'jiló').id, 1.125, 'admin');
  await migrarBanco({ ...env.db, database: banco.nome });
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});

const enviar = (quem, dados) => chamar(quem, 'post', '/coleta/lancamentos', { id: randomUUID(), pessoaId: ids[quem], fornecedorId: joao, quantidade: 4, haSegundos: 0, ...dados });
const linhas = async (quem = 'admin') =>
  (await chamar(quem, 'get', `/coleta?data=${HOJE}`)).body.data.linhas.map((l) => [l.nome, l.unidade, l.coletado, l.lancamentos.map((x) => `${x.quantidade} de ${x.fornecedor}`)]);

test('a antiga soma com o lançamento novo do mesmo produto; a de item fica à parte da escrita à mão; a zerada não aparece nem empresta o id', async () => {
  expect(codigo(await enviar('caio', { produtoUnidadeId: vinculos.Tomate }))).toBe('ok');
  expect(codigo(await enviar('caio', { nome: 'jiló', unidadeId: kg, quantidade: 2.5 }))).toBe('ok');
  const esperado = [['jiló', 'Kg', 1.125, ['1.125 de null']], ['jiló', 'Kg', 2.5, ['2.5 de João']], ['Tomate', 'Caixa', 20, ['16 de null', '4 de João']]];
  for (const quem of ['ana', 'admin']) {
    const veio = await linhas(quem);
    expect(veio.sort((a, b) => a[2] - b[2])).toEqual(esperado);
  }
  const res = await enviar('ana', { id: antigas.zerada, produtoUnidadeId: vinculos.Couve });
  expect([res.status, codigo(res)]).toEqual([409, 'ID_JA_USADO']);
  expect(await sql('select quantidade::float as qtd, fornecedor_id from coletas where id = $1', [antigas.zerada])).toEqual([{ qtd: 0, fornecedor_id: null }]);
});

test('a antiga é anulada só por quem marcou ou pelo admin', async () => {
  const anular = async (quem, id) => codigo(await chamar(quem, 'post', `/coleta/lancamentos/${id}/anular`, { motivo: 'Sem fornecedor' }));
  expect([await anular('caio', antigas.produto), await anular('ana', antigas.item), await anular('ana', antigas.zerada)]).toEqual(Array(3).fill('LANCAMENTO_NAO_ENCONTRADO'));
  expect(await anular('ana', antigas.produto)).toBe('ok');
  expect(await sql('select quantidade::int as qtd, data_entrega::text as entrega, motivo_anulacao as motivo from coletas where id = $1', [antigas.produto])).toEqual([{ qtd: 16, entrega: '2026-12-30', motivo: 'Sem fornecedor' }]);
});

test('o cliente tira do pedido o item marcado antes: sem erro, o item fica como removido, e a marcação continua', async () => {
  const tomate = pedido.itens.find((i) => i.nome === 'Tomate');
  const res = await chamar('bia', 'put', `/pedidos/${pedido.id}`, { versao: pedido.versao, itens: [{ id: tomate.id, quantidade: 1 }] });
  expect([res.status, res.body.error]).toEqual([200, undefined]);
  expect(await sql("select qtd_entregue::float as qtd from pedido_itens where nome = 'jiló'")).toEqual([{ qtd: 0 }]);
  expect(await sql('select quantidade::float as qtd, nome from coletas where id = $1', [antigas.item])).toEqual([{ qtd: 1.125, nome: 'jiló' }]);
});
