// O estoque (RN64) e o que falta ao emitir, pela API e com banco de verdade. A conta é conferida com outra, feita à parte em milésimos inteiros.
const { randomUUID } = require('crypto');
const request = require('supertest');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, LOCAL, ligar } = require('../../tests/loginApoio');
const { lerComo } = require('../config/transacao');
const { diaEmSaoPaulo, somarDias } = require('../lib/datas');
const { montarJpeg } = require('../lib/jpegDeTeste');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const SETE_HORAS = Date.parse('2026-12-28T10:00:00Z');
const UMA_HORA = 3600;
const relogio = { agora: SETE_HORAS };
const pessoas = {};
const ids = {};
const unidades = {};
let banco;
let sistema;
let tomate;
let caixa;
let kg;
let joao;
let lojas;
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
  const bia = await sistema.comoCliente('Bia', '10900000011');
  const rui = await sistema.comoCliente('Rui', '10900000012');
  pessoas.cliente = await sistema.dentro(bia);
  ids.cliente = await sistema.idDe('10900000011');
  pessoas.ninguem = sistema.navegador();
  lojas = [];
  for (const { clienteId } of [bia, rui]) lojas.push({ clienteId, enderecoId: (await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Rua') returning id", [clienteId]))[0].id });
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  [{ id: tomate }] = await sql("insert into produtos (nome) values ('Tomate') returning id");
  const vincular = async (unidade, conteudo) => {
    const [{ id }] = await sql('insert into produto_unidades (produto_id, unidade_id, conteudo) values ($1, $2, $3) returning id', [tomate, unidades[unidade], conteudo]);
    await sql("insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, '75.00', $2, $3)", [id, new Date(SETE_HORAS - 1000), ids.admin]);
    return id;
  };
  [caixa, kg] = [await vincular('Caixa', '20 kg'), await vincular('Kg', null)];
  [{ id: joao }] = await sql("insert into fornecedores (nome) values ('João') returning id");
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = SETE_HORAS;
  await sql("truncate notas, coletas, encomendas, perdas, vendas_pedra, contagens cascade; update produtos set nome = 'Tomate', ativo = true");
});

// Cada ação acontece um segundo depois da anterior.
async function chamar(quem, metodo, url, dados) {
  relogio.agora += 1000;
  return pessoas[quem].chamar(metodo, url, dados);
}
async function certo(res) {
  const { status, body } = await res;
  expect([status < 300, body.error]).toEqual([true, undefined]);
  return body.data;
}
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const doCatalogo = (produtoUnidadeId) => ({ produtoUnidadeId });
const escrito = (nome, unidade = 'Kg') => ({ nome, unidadeId: unidades[unidade] });

const contar = (quantidade, qual = doCatalogo(caixa), { quem = 'admin', id = randomUUID(), ...mais } = {}) => chamar(quem, 'post', '/estoque/contagens', { id, quantidade, ...qual, ...mais });
const encomendar = (quantidade, qual = doCatalogo(caixa)) => certo(chamar('admin', 'post', '/encomendas', { id: randomUUID(), fornecedorId: joao, quantidade, ...qual }));
const coletar = async (quantidade, qual = doCatalogo(caixa), haSegundos = 0) =>
  (await certo(chamar('ana', 'post', '/coleta/lancamentos', { id: randomUUID(), pessoaId: ids.ana, fornecedorId: joao, quantidade, haSegundos, ...qual }))).lancamento.id;
const perder = async (quantidade, qual = doCatalogo(caixa)) => (await certo(chamar('admin', 'post', '/perdas', { id: randomUUID(), quantidade, ...qual }))).perda.id;
// Sem quantidade, só com o total.
const vender = async (quantidade, qual = doCatalogo(caixa), haSegundos = 0) =>
  (await certo(chamar('ana', 'post', '/vendas-pedra', {
    id: randomUUID(), pessoaId: ids.ana, haSegundos, ...(quantidade ? { pixCentavos: Math.round(Math.round(quantidade * 1000) / 10), itens: [{ ...qual, quantidade, precoCentavos: 100 }] } : { pixCentavos: 500 }),
  }))).venda.id;
const anular = (onde, id) => certo(chamar('admin', 'post', `${onde}/${id}/anular`, { motivo: 'Erro' }));

async function pedir(itens, { loja = 0, dia = 1, digitados } = {}) {
  const { clienteId, enderecoId } = lojas[loja];
  const id = randomUUID();
  await certo(chamar('admin', 'post', `/pedir-para/${clienteId}/pedidos`, {
    id, dataEntrega: somarDias(diaEmSaoPaulo(new Date(relogio.agora)), dia), enderecoId, itens: itens.map(([produtoUnidadeId, quantidade]) => ({ produtoUnidadeId, quantidade, precoCentavos: 7500 })),
    ...(digitados && { itensDigitados: digitados }),
  }));
  return { id, notaId: (await sql('select nota_id from pedidos where id = $1', [id]))[0].nota_id };
}
async function agir(notaId, acao, dados) {
  const { nota } = await certo(chamar('admin', 'get', `/notas/${notaId}`));
  return certo(chamar('admin', 'post', `/notas/${notaId}/${acao}`, { ...(acao !== 'reabrir' && { marca: nota.marca }), ...dados }));
}
const emitir = (notaId) => agir(notaId, 'confirmar');
const cancelar = (notaId) => agir(notaId, 'cancelar', { motivo: 'Desistiu' });
const sair = (notaId) => certo(chamar('admin', 'post', '/entregas/sair', { notas: [notaId] }));
async function entregar(notaId, haSegundos = 0) {
  relogio.agora += 1000;
  const { nota } = (await certo(chamar('admin', 'get', `/notas/${notaId}`)));
  const busca = new URLSearchParams({ pessoaId: ids.admin, haSegundos, marca: nota.marca });
  const res = await request(sistema.servidor).put(`/api/entregas/${notaId}/fotos/${randomUUID()}?${busca}`)
    .set({ ...LOCAL, 'Content-Type': 'image/jpeg', Cookie: `sessao=${pessoas.admin.cookies.sessao}` }).send(montarJpeg());
  expect([res.status, res.body.error]).toEqual([201, undefined]);
}
const cancelarPedido = async (id) => {
  const [{ versao }] = await sql('select versao from pedidos where id = $1', [id]);
  return certo(chamar('admin', 'post', `/notas/pedidos/${id}/cancelar`, { versao, motivo: 'Desistiu' }));
};
async function editar(itemId, nova) {
  const [item] = await sql('select qtd_entregue::float8 as quantidade, preco_unitario::float8 as preco from pedido_itens where id = $1', [itemId]);
  return certo(chamar('admin', 'put', `/notas/itens/${itemId}`, { quantidade: nova, quantidadeVista: item.quantidade, ...(item.preco !== null && { precoVistoCentavos: item.preco * 100 }), motivo: 'Faltou' }));
}

const ver = async () => certo(chamar('admin', 'get', '/estoque'));
const faltaNa = async (notaId) => certo(chamar('admin', 'get', `/estoque/notas/${notaId}`));
const numeros = (linha) => linha && [linha.galpao, linha.aChegar, linha.comAChegar, linha.pedidos, linha.faltam];
async function linhaDe(unidade = 'Caixa', nome = 'Tomate') {
  return (await ver()).linhas.find((l) => l.nome === nome && l.unidade === unidade);
}
const galpao = async (...qual) => (await linhaDe(...qual))?.galpao;

describe('2.7a: o estoque', () => {
  test('1: galpão 3, a chegar 10 e pedidos 20 dão 13, e faltam 7', async () => {
    const { contagem, repetido } = await certo(contar(3));
    expect([repetido, contagem]).toEqual([false, { id: contagem.id, nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', quantidade: 3, contadoEm: '2026-12-28T10:00:01.000Z' }]);
    await encomendar(10);
    await pedir([[caixa, 12]]);
    await emitir((await pedir([[caixa, 8]], { loja: 1 })).notaId);
    expect(await ver()).toEqual({
      ligado: true, aguardando: 0,
      linhas: [{
        tipo: 'produto', id: caixa, nome: 'Tomate', unidade: 'Caixa', unidadeId: unidades.Caixa, conteudo: '20 kg', galpao: 3, aChegar: 10, comAChegar: 13, pedidos: 20, faltam: 7, contadoEm: '2026-12-28T10:00:01.000Z',
      }],
    });
  });

  test('2: nada conta duas vezes, passo a passo', async () => {
    await certo(contar(3));
    const { notaId } = await pedir([[caixa, 20]]);
    const passo = async (esperado) => expect(numeros(await linhaDe())).toEqual(esperado);
    await passo([3, 0, 3, 20, 17]);
    await encomendar(10);
    await passo([3, 10, 13, 20, 7]);
    await coletar(10);
    await passo([13, 0, 13, 20, 7]);
    await coletar(4);
    await passo([17, 0, 17, 20, 3]);
    await emitir(notaId);
    await passo([17, 0, 17, 20, 3]);
    await sair(notaId);
    await passo([-3, 0, -3, 0, 3]);
    await cancelar(notaId);
    await passo([17, 0, 17, 0, 0]);
    const outra = await pedir([[caixa, 5]]);
    await emitir(outra.notaId);
    await sair(outra.notaId);
    await passo([12, 0, 12, 0, 0]);
    await entregar(outra.notaId);
    await passo([12, 0, 12, 0, 0]);
    await vender(2);
    await passo([10, 0, 10, 0, 0]);
    await perder(1);
    await passo([9, 0, 9, 0, 0]);
  });

  test('o escrito à mão e depois ligado ao catálogo soma na linha do produto, e o aviso de falta conta com ele', async () => {
    await certo(contar(10));
    const { notaId } = await pedir([[caixa, 6]], { digitados: [{ nome: 'Tomate bom', unidadeId: unidades.Caixa, quantidade: 6 }] });
    const [{ id, versao, produto }] = await sql(
      "select i.id, p.versao, (select id from produtos where nome = 'Tomate') as produto from pedido_itens i join pedidos p on p.id = i.pedido_id where i.situacao = 'aguardando'"
    );
    await certo(chamar('admin', 'post', `/itens-aguardando/${id}/ligar`, { versao, produtoId: produto }));
    const linhas = async () => (await ver()).linhas.map(numeros);
    expect(await linhas()).toEqual([[10, 0, 10, 12, 2]]);
    expect((await faltaNa(notaId)).faltas).toMatchObject([{ nestaNota: 12, galpao: 10, falta: 2 }]);
    await sql("update pedido_itens set preco_unitario = 75");
    await emitir(notaId);
    await sair(notaId);
    expect(await linhas()).toEqual([[-2, 0, -2, 0, 2]]);
  });

  test('a nota entregue direto, sem marcar a saída, sai uma vez só; a foto de antes da contagem não baixa', async () => {
    await certo(contar(10));
    const direta = await pedir([[caixa, 4]]);
    await emitir(direta.notaId);
    await entregar(direta.notaId);
    expect(await sql('select status_depois from nota_historico where nota_id = $1 order by feito_em', [direta.notaId])).toEqual(['aberta', 'confirmada', 'em_rota', 'entregue'].map((s) => ({ status_depois: s })));
    expect(numeros(await linhaDe())).toEqual([6, 0, 6, 0, 0]);
    const atrasada = await pedir([[caixa, 5]], { dia: 2 });
    await emitir(atrasada.notaId);
    relogio.agora += UMA_HORA * 1000;
    await certo(contar(1));
    await entregar(atrasada.notaId, UMA_HORA / 2);
    expect(numeros(await linhaDe())).toEqual([1, 0, 1, 0, 0]);
    // Corrigida depois de entregue: vale a quantidade nova só na que saiu depois da contagem.
    const depois = await pedir([[caixa, 3]], { dia: 3 });
    await emitir(depois.notaId);
    await entregar(depois.notaId);
    for (const [notaId, nova] of [[atrasada.notaId, 1], [depois.notaId, 2]]) {
      const [{ id }] = await sql('select i.id from pedido_itens i join pedidos p on p.id = i.pedido_id where p.nota_id = $1', [notaId]);
      await editar(id, nova);
    }
    expect(await galpao()).toBe(-1);
  });

  test('4: antes da primeira contagem não há número nenhum; depois, o de antes não entra e o outro produto fica sem contar', async () => {
    await coletar(10);
    await coletar(5, doCatalogo(kg));
    await perder(1);
    await vender(1);
    const saiu = await pedir([[caixa, 2]]);
    await emitir(saiu.notaId);
    await sair(saiu.notaId);
    await pedir([], { digitados: [{ ...escrito('Jiló'), quantidade: 1 }] });
    expect(await ver()).toEqual({ ligado: false, aguardando: 0, linhas: [] });
    expect(await faltaNa(saiu.notaId)).toEqual({ ligado: false, faltas: [] });
    await certo(contar(0));
    const { aguardando, linhas } = await ver();
    expect([aguardando, linhas.map(numeros)]).toEqual([1, [[0, 0, 0, 0, 0]]]);
    await coletar(2.5, doCatalogo(kg));
    expect(await linhaDe('Kg')).toMatchObject({ galpao: 2.5, contadoEm: null });
    // Contado depois: vale a contagem, e não a soma.
    await certo(contar(1, doCatalogo(kg)));
    expect((await linhaDe('Kg')).galpao).toBe(1);
  });

  test('5: vale a hora em que aconteceu, na coleta e na venda', async () => {
    relogio.agora += UMA_HORA * 1000;
    await certo(contar(10));
    relogio.agora += UMA_HORA * 1000;
    await coletar(5, doCatalogo(caixa), UMA_HORA * 1.5);
    await vender(2, doCatalogo(caixa), UMA_HORA * 1.5);
    expect(await galpao()).toBe(10);
    await coletar(5, doCatalogo(caixa), UMA_HORA / 2);
    expect(await galpao()).toBe(15);
    await vender(2, doCatalogo(caixa), UMA_HORA / 2);
    expect(await galpao()).toBe(13);
  });

  test('6: cancelar a que saiu antes da contagem sobe; a que saiu depois volta ao que era', async () => {
    const antes = await pedir([[caixa, 4]]);
    await emitir(antes.notaId);
    await sair(antes.notaId);
    await certo(contar(10));
    await cancelar(antes.notaId);
    expect(await galpao()).toBe(14);
    const depois = await pedir([[caixa, 6]]);
    await emitir(depois.notaId);
    await sair(depois.notaId);
    expect(await galpao()).toBe(8);
    await cancelar(depois.notaId);
    expect(await galpao()).toBe(14);
  });

  test('7: anulados, venda só com total, pedido cancelado, item removido, recusado e aguardando não entram', async () => {
    await certo(contar(10));
    await anular('/coleta/lancamentos', await coletar(3));
    await anular('/perdas', await perder(3));
    await anular('/vendas-pedra', await vender(3));
    await vender();
    const cancelado = await pedir([[caixa, 7]]);
    const fica = await pedir([[caixa, 2], [kg, 1]], { digitados: [{ ...escrito('Jiló'), quantidade: 1 }, { ...escrito('Quiabo'), quantidade: 1 }] });
    await cancelarPedido(cancelado.id);
    const itens = Object.fromEntries((await sql('select id, nome, unidade from pedido_itens where pedido_id = $1', [fica.id])).map((i) => [`${i.nome} ${i.unidade}`, i.id]));
    await editar(itens['Tomate Kg'], 0);
    const versao = async () => (await sql('select versao from pedidos where id = $1', [fica.id]))[0].versao;
    await certo(chamar('admin', 'post', `/itens-aguardando/${itens['Quiabo Kg']}/recusar`, { versao: await versao(), motivo: 'Não tem' }));
    const { aguardando, linhas } = await ver();
    expect([aguardando, linhas.map((l) => [l.nome, l.unidade, ...numeros(l)])]).toEqual([1, [['Tomate', 'Caixa', 10, 0, 10, 2, 0]]]);
    await certo(chamar('admin', 'post', `/itens-aguardando/${itens['Jiló Kg']}/recusar`, { versao: await versao(), motivo: 'Não tem' }));
    await emitir(fica.notaId);
    await sair(fica.notaId);
    expect((await ver()).linhas.map((l) => [l.nome, l.unidade, ...numeros(l)])).toEqual([['Tomate', 'Caixa', 8, 0, 8, 0, 0]]);
  });

  test('8: soma exata em Kg, unidades separadas e o escrito à mão junto, com o nome mais recente', async () => {
    await certo(contar(0));
    await coletar(0.1, doCatalogo(kg));
    await coletar(0.2, doCatalogo(kg));
    await coletar(2);
    await encomendar(4, escrito('Jiló'));
    await coletar(1.5, escrito('JILO'));
    await perder(0.5, escrito(' jilo '));
    const { notaId, id } = await pedir([], { digitados: [{ ...escrito('Jiló'), quantidade: 3 }] });
    const [{ id: itemId, versao }] = await sql('select i.id, p.versao from pedido_itens i join pedidos p on p.id = i.pedido_id where p.id = $1', [id]);
    await certo(chamar('admin', 'post', `/itens-aguardando/${itemId}/aceitar`, { versao }));
    await certo(contar(1, escrito('jiló')));
    expect((await ver()).linhas.map((l) => [l.tipo, l.nome, l.unidade, l.unidadeId, ...numeros(l)])).toEqual([
      ['escrito', 'jiló', 'Kg', unidades.Kg, 1, 2.5, 3.5, 3, 0],
      ['produto', 'Tomate', 'Caixa', unidades.Caixa, 2, 0, 2, 0, 0],
      ['produto', 'Tomate', 'Kg', unidades.Kg, 0.3, 0, 0.3, 0, 0],
    ]);
    expect((await faltaNa(notaId)).faltas).toMatchObject([{ nome: 'Jiló', nestaNota: 3, galpao: 1, jaEmitido: 0, falta: 2, aChegar: 2.5, contado: true }]);
    await sql("update produtos set nome = 'Tomate italiano'");
    expect((await ver()).linhas.map(({ nome }) => nome)).toEqual(['jiló', 'Tomate italiano', 'Tomate italiano']);
  });

  test('9: zero vale, o desativado também, e o que não vale é recusado sem gravar nada', async () => {
    for (const [quantidade, qual, mais, esperado] of [
      [2.5, doCatalogo(caixa), {}, [400, 'QUANTIDADE_INTEIRA', 'quantidade']],
      [-1, doCatalogo(caixa), {}, [400, 'CAMPO_INVALIDO', 'quantidade']],
      [0.0001, doCatalogo(kg), {}, [400, 'CAMPO_INVALIDO', 'quantidade']],
      [undefined, doCatalogo(caixa), {}, [400, 'CAMPO_OBRIGATORIO', 'quantidade']],
      [1, doCatalogo(caixa), { id: 'x' }, [400, 'CAMPO_INVALIDO', 'id']],
      [1, doCatalogo(caixa), { contadoEm: '2026-12-28T10:00:00Z' }, [400, 'CAMPO_DESCONHECIDO', undefined]],
      [1, doCatalogo(caixa), { contadoPor: ids.tia }, [400, 'CAMPO_DESCONHECIDO', undefined]],
      [1, doCatalogo(randomUUID()), {}, [404, 'ITEM_NAO_ENCONTRADO', 'produtoUnidadeId']],
      [1, { nome: 'Jiló' }, {}, [400, 'CAMPO_OBRIGATORIO', 'unidadeId']],
      [1, { ...escrito('Jiló'), produtoUnidadeId: caixa }, {}, [400, 'CAMPO_INVALIDO', 'produtoUnidadeId']],
    ]) expect(erroDe(await contar(quantidade, qual, mais))).toEqual(esperado);
    expect(await sql('select 1 from contagens')).toEqual([]);
    await sql('update produtos set ativo = false');
    expect((await certo(contar(0))).contagem.quantidade).toBe(0);
    expect((await ver()).linhas.map(numeros)).toEqual([[0, 0, 0, 0, 0]]);
  });

  test('9: o mesmo id dez vezes ao mesmo tempo grava uma; de outro admin é recusado; e vale a última contagem', async () => {
    const id = randomUUID();
    const respostas = await Promise.all(Array.from({ length: 10 }, () => contar(4, doCatalogo(caixa), { id })));
    expect(respostas.map(({ status }) => status).sort()).toEqual([...Array(9).fill(200), 201]);
    expect(await sql('select contado_por from contagens')).toEqual([{ contado_por: ids.admin }]);
    expect(erroDe(await contar(4, doCatalogo(caixa), { id, quem: 'tia' }))).toEqual([409, 'ID_JA_USADO', undefined]);
    await certo(contar(9, doCatalogo(caixa), { quem: 'tia' }));
    // Reenviar a primeira não a traz de volta.
    expect(await certo(contar(7, doCatalogo(caixa), { id }))).toMatchObject({ repetido: true, contagem: { quantidade: 4 } });
    expect(await galpao()).toBe(9);
    expect(await sql('select quantidade::float8 as q from contagens order by contado_em')).toEqual([{ q: 4 }, { q: 9 }]);
  });

  test('10: só o admin usa as rotas, e pelo banco ninguém mais lê', async () => {
    await certo(contar(3));
    const { notaId } = await pedir([[caixa, 5]]);
    for (const [quem, status] of [['ninguem', 401], ['cliente', 403], ['ana', 403]]) {
      for (const res of [await chamar(quem, 'get', '/estoque'), await chamar(quem, 'get', `/estoque/notas/${notaId}`), await contar(1, doCatalogo(caixa), { quem })]) expect(res.status).toBe(status);
    }
    const lidas = (quem) => lerComo(banco.pool, ids[quem], async (db) => (await db.query('select id from contagens')).rows.length);
    expect([await lidas('ana'), await lidas('cliente'), await lidas('admin')]).toEqual([0, 0, 1]);
  });
});

// A conta à parte: lê as linhas cruas e soma em JavaScript, sem usar o que o sistema calcula.
const mil = (texto) => Math.round(Number(texto) * 1000);
const semAcento = (nome) => nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const chaveDe = (l) => l.produto_unidade_id ?? `${l.unidade_digitada_id}/${semAcento(l.nome)}`;
async function linhasCruas() {
  const [contagens, coletas, perdas, vendidos, itens, historico, encomendas, abatidos] = await Promise.all([
    sql('select * from contagens order by contado_em'),
    sql('select * from coletas'),
    sql('select * from perdas'),
    sql('select i.*, v.vendida_em, v.anulada_em from venda_pedra_itens i join vendas_pedra v on v.id = i.venda_id'),
    sql('select i.*, p.nota_id, p.status as pedido, n.status as nota from pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id'),
    sql('select * from nota_historico where pedido_id is null order by feito_em'),
    sql('select * from encomendas where cancelado_em is null'),
    sql('select x.*, k.anulado_em from encomenda_coletas x join coletas k on k.id = x.coleta_id'),
  ]);
  return {
    contagens, historico,
    coletas: coletas.filter((l) => !l.anulado_em), perdas: perdas.filter((l) => !l.anulado_em), vendidos: vendidos.filter((l) => !l.anulada_em),
    itens: itens.filter((i) => i.pedido === 'enviado' && i.situacao === 'ok'),
    encomendas: encomendas.map((e) => ({ ...e, quantidade: (mil(e.quantidade) - abatidos.filter((x) => x.encomenda_id === e.id && !x.anulado_em).reduce((s, x) => s + mil(x.quantidade), 0)) / 1000 })),
  };
}
const FORA = ['em_rota', 'entregue'];
function contaAParte(cruas, chave, { porHora }) {
  const minhas = (linhas) => linhas.filter((l) => chaveDe(l) === chave);
  const somar = (linhas, campo = 'quantidade') => linhas.reduce((soma, l) => soma + mil(l[campo]), 0);
  const ultima = minhas(cruas.contagens).at(-1);
  const inicio = porHora ? (ultima ?? cruas.contagens[0]).contado_em : new Date(0);
  const depois = (campo) => (l) => l[campo] > inicio;
  // Estava fora do galpão na hora da contagem? Compara com o status de agora: assim não repete a conta do sistema, que soma saídas e voltas.
  const estavaFora = (notaId) => FORA.includes(cruas.historico.filter((h) => h.nota_id === notaId && h.feito_em <= inicio).at(-1)?.status_depois);
  const daNota = minhas(cruas.itens);
  const saiu = somar(daNota.filter((i) => FORA.includes(i.nota)), 'qtd_entregue') - (porHora ? somar(daNota.filter((i) => estavaFora(i.nota_id)), 'qtd_entregue') : 0);
  const noGalpao = (ultima ? mil(ultima.quantidade) : 0) + somar(minhas(cruas.coletas).filter(depois('lancado_em'))) - somar(minhas(cruas.perdas).filter(depois('lancado_em')))
    - somar(minhas(cruas.vendidos).filter(depois('vendida_em'))) - saiu;
  const aChegar = somar(minhas(cruas.encomendas));
  const pedidos = somar(daNota.filter((i) => ['aberta', 'confirmada'].includes(i.nota)), 'qtd_entregue');
  return [noGalpao, aChegar, noGalpao + aChegar, pedidos, Math.max(0, pedidos - noGalpao - aChegar)].map((n) => n / 1000 || 0);
}

// Sorteio com semente: a mesma sequência toda vez.
function sorteador(semente) {
  let n = semente;
  const ate = (max) => {
    n = (Math.imul(n, 1103515245) + 12345) >>> 0;
    return (n >>> 8) % max;
  };
  return { ate, um: (lista) => lista[ate(lista.length)] };
}

describe('3: ações sorteadas batem com a conta à parte', () => {
  async function sortear({ semente, acoes, porHora }) {
    const { ate, um } = sorteador(semente);
    const produtos = [doCatalogo(caixa), doCatalogo(kg), escrito('Jiló')];
    const quanto = (qual) => (qual.produtoUnidadeId === caixa ? 1 + ate(9) : (1 + ate(9000)) / 1000);
    const chaves = [caixa, kg, `${unidades.Kg}/jilo`];
    for (const qual of porHora ? [produtos[0]] : produtos) await certo(contar(quanto(qual), qual));
    const comeco = relogio.agora;
    // Sem recontar, tudo é de depois da contagem. Com recontagem, a hora do toque pode ser de antes.
    const atraso = () => (ate(2) ? 0 : porHora ? ate(4 * UMA_HORA) : ate(Math.max(1, Math.floor((relogio.agora - comeco) / 1000))));
    const notas = (...status) => sql('select id from notas where status = any($1::status_nota[]) order by numero', [status]);
    // Em ordem de hora, e não de id, que é sorteado: a mesma semente dá sempre a mesma sequência.
    const valendo = (tabela, coluna, hora) => sql(`select id from ${tabela} where ${coluna} is null order by ${hora}`);
    const naNota = (...status) => async (fazer) => {
      const lista = await notas(...status);
      if (lista.length === 0) return false;
      await fazer(um(lista).id);
      return true;
    };
    const anularUm = (tabela, onde, { coluna = 'anulado_em', hora = 'lancado_em' } = {}) => async () => {
      const lista = await valendo(tabela, coluna, hora);
      if (lista.length === 0) return false;
      await anular(onde, um(lista).id);
      return true;
    };
    const comProduto = (fazer) => async () => {
      const qual = um(produtos);
      await fazer(quanto(qual), qual);
      return true;
    };
    const novoPedido = async () => {
      const digitado = ate(3) === 0;
      const { id } = await pedir([[caixa, quanto(produtos[0])], ...(ate(2) ? [[kg, quanto(produtos[1])]] : [])], {
        loja: ate(2), dia: ate(4), ...(digitado && { digitados: [{ ...escrito(um(['Jiló', 'jilo'])), quantidade: quanto(produtos[2]) }] }),
      });
      if (digitado) {
        const [{ id: itemId, versao }] = await sql("select i.id, p.versao from pedido_itens i join pedidos p on p.id = i.pedido_id where p.id = $1 and i.situacao = 'aguardando'", [id]);
        await certo(chamar('admin', 'post', `/itens-aguardando/${itemId}/aceitar`, { versao }));
        await editarComPreco(itemId);
      }
      return true;
    };
    const editarComPreco = async (itemId) => {
      const [{ quantidade }] = await sql('select qtd_entregue::float8 as quantidade from pedido_itens where id = $1', [itemId]);
      await certo(chamar('admin', 'put', `/notas/itens/${itemId}`, { quantidade, quantidadeVista: quantidade, precoCentavos: 100, motivo: 'Preço' }));
    };
    const passos = {
      encomendar: comProduto(encomendar),
      coletar: comProduto((q, qual) => coletar(q, qual, atraso())),
      anularColeta: anularUm('coletas', '/coleta/lancamentos', { hora: 'recebido_em' }),
      perder: comProduto(perder),
      anularPerda: anularUm('perdas', '/perdas'),
      vender: comProduto((q, qual) => vender(q, qual, atraso())),
      venderTotal: async () => Boolean(await vender()),
      anularVenda: anularUm('vendas_pedra', '/vendas-pedra', { coluna: 'anulada_em', hora: 'criado_em' }),
      pedir: novoPedido,
      emitir: () => naNota('aberta')(emitir),
      reabrir: () => naNota('confirmada')((id) => agir(id, 'reabrir')),
      sair: () => naNota('confirmada')(sair),
      entregar: () => naNota('em_rota')(entregar),
      entregarDireto: () => naNota('confirmada')((id) => entregar(id, atraso())),
      cancelar: () => naNota('aberta', 'confirmada', 'em_rota', 'em_rota')(cancelar),
      cancelarPedido: async () => {
        const lista = await sql("select p.id from pedidos p join notas n on n.id = p.nota_id where p.status = 'enviado' and n.status = 'aberta' order by p.criado_em");
        if (lista.length === 0) return false;
        await cancelarPedido(um(lista).id);
        return true;
      },
      editar: async () => {
        const lista = await sql(
          `select i.id, i.produto_unidade_id = $1 as inteiro, i.qtd_entregue::float8 as antes from pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id
           where p.status = 'enviado' and i.situacao = 'ok' and n.status <> 'cancelada' order by p.criado_em, i.nome, i.unidade`, [caixa]);
        if (lista.length === 0) return false;
        const { id, inteiro, antes } = um(lista);
        await editar(id, inteiro ? antes + 1 : (Math.round(antes * 1000) + 1 + ate(900)) / 1000);
        return true;
      },
      ...(porHora && { recontar: comProduto((q, qual) => certo(contar(q, qual))) }),
    };
    const feitas = {};
    const nomes = [...Object.keys(passos), 'pedir', 'pedir', 'emitir', 'emitir', 'sair', 'sair', 'coletar'];
    for (let n = 0; n < acoes;) {
      const nome = um(nomes);
      if (!(await passos[nome]())) continue;
      n += 1;
      feitas[nome] = (feitas[nome] ?? 0) + 1;
      if (porHora) relogio.agora += ate(20 * 60) * 1000;
      if (n % 5 !== 0 && n !== acoes) continue;
      const cruas = await linhasCruas();
      const { linhas } = await ver();
      const doSistema = chaves.map((chave) => numeros(linhas.find((l) => (l.tipo === 'produto' ? l.id : `${l.unidadeId}/${semAcento(l.nome)}`) === chave)) ?? [0, 0, 0, 0, 0]);
      expect([n, nome, doSistema]).toEqual([n, nome, chaves.map((chave) => contaAParte(cruas, chave, { porHora }))]);
    }
    // Todo tipo de ação aconteceu, senão o sorteio não provou nada.
    expect(Object.keys(feitas).sort()).toEqual(Object.keys(passos).sort());
  }

  test('300 sem recontar, contra a fórmula da RN64', () => sortear({ semente: 27, acoes: 300, porHora: false }), 120_000);
  test('300 com recontagens e envios atrasados, contra a conta por hora', () => sortear({ semente: 64, acoes: 300, porHora: true }), 120_000);
});

describe('2.7b: o que falta ao emitir', () => {
  test('13: dez no galpão e oito já emitidas para outro: faltam 6 de 8, também em dois pedidos; a chegar não diminui', async () => {
    await certo(contar(10));
    await encomendar(10);
    await emitir((await pedir([[caixa, 8]], { loja: 1 })).notaId);
    const { notaId } = await pedir([[caixa, 5]]);
    await pedir([[caixa, 3]]);
    expect(await faltaNa(notaId)).toEqual({
      ligado: true, faltas: [{ chave: caixa, nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', nestaNota: 8, galpao: 10, jaEmitido: 8, falta: 6, aChegar: 10, contado: true }],
    });
    // Outra nota aberta não disputa: só a emitida.
    await pedir([[caixa, 9]], { loja: 1, dia: 2 });
    expect((await faltaNa(notaId)).faltas[0]).toMatchObject({ jaEmitido: 8, falta: 6 });
    await coletar(6);
    expect(await faltaNa(notaId)).toEqual({ ligado: true, faltas: [] });
  });

  test('a falta nunca passa do que está na nota; não contado é avisado; a que saiu não conta duas vezes', async () => {
    await certo(contar(1));
    await perder(5);
    const saiu = await pedir([[caixa, 2]], { loja: 1 });
    await emitir(saiu.notaId);
    const { notaId } = await pedir([[caixa, 3], [kg, 0.3]]);
    const resumo = async () => (await faltaNa(notaId)).faltas.map((f) => [f.unidade, f.nestaNota, f.galpao, f.jaEmitido, f.falta, f.aChegar, f.contado]);
    expect(await resumo()).toEqual([['Caixa', 3, -4, 2, 3, 0, true], ['Kg', 0.3, 0, 0, 0.3, 0, false]]);
    await coletar(8);
    await coletar(0.1, doCatalogo(kg));
    expect(await resumo()).toEqual([['Caixa', 3, 4, 2, 1, 0, true], ['Kg', 0.3, 0.1, 0, 0.2, 0, false]]);
    await sair(saiu.notaId);
    expect(await resumo()).toEqual([['Caixa', 3, 2, 0, 1, 0, true], ['Kg', 0.3, 0.1, 0, 0.2, 0, false]]);
  });

  test('14: com falta, a nota é emitida normalmente, e pedir não avisa ninguém; fora de aberta, não há aviso', async () => {
    await certo(contar(0));
    const { notaId } = await pedir([[caixa, 5]]);
    expect((await faltaNa(notaId)).faltas).toHaveLength(1);
    const { nota } = await emitir(notaId).then((data) => ({ nota: data.nota ?? data }));
    expect(nota.status).toBe('confirmada');
    expect(await faltaNa(notaId)).toEqual({ ligado: true, faltas: [] });
    for (const errado of [randomUUID(), 'x']) expect(erroDe(await chamar('admin', 'get', `/estoque/notas/${errado}`))).toEqual([404, 'NOTA_NAO_ENCONTRADA', undefined]);
  });
});
