// Histórico de notas do cliente, pela API e com banco de verdade: só as próprias, só as entregues, sem ninguém da equipe, e com as mesmas contas do Início e do admin.
const { randomUUID } = require('crypto');
const { criarBanco, pararRelogioDoRls } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { lerComo } = require('../config/transacao');
const { somarDias } = require('../lib/datas');
const { montarJpeg } = require('../lib/jpegDeTeste');
const notaModel = require('../models/notaModel');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const AGORA = new Date(INICIO).toISOString();
const HOJE = '2026-12-27';
const codigo = ({ body }) => body.error?.code ?? 'ok';

const relogio = { agora: INICIO };
const pessoas = {};
const ids = {};
const lojas = {};
const ruas = {};
let banco;
let sistema;
let vinculo;
let erros;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  await pararRelogioDoRls(banco.pool, INICIO);
  sistema = await ligar(banco, relogio);
  pessoas.ninguem = sistema.navegador();
  pessoas.admin = await sistema.admin();
  pessoas.funcionario = await sistema.dentro({ ...FUNCIONARIO, nome: 'SEGREDO Ana' });
  await sql("update perfis set nome = 'SEGREDO Tio' where papel = 'admin'");
  for (const [nome, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
    const dados = await sistema.comoCliente(nome, telefone);
    lojas[nome] = dados.clienteId;
    pessoas[nome] = await sistema.dentro(dados);
    ids[nome] = await sistema.idDe(telefone);
    ruas[nome] = (await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Rua 1') returning id", [lojas[nome]]))[0].id;
  }
  pessoas.A2 = await sistema.dentro({ nome: 'A2', telefone: '10900000013', papel: 'cliente', clienteId: lojas.A });
  ids.funcionario = await sistema.idDe(FUNCIONARIO.telefone);
  [{ id: ids.admin }] = await sql("select id from perfis where papel = 'admin'");
  await sql("insert into produtos (nome) values ('Tomate')");
  vinculo = (await sql("insert into produto_unidades (produto_id, unidade_id) select p.id, u.id from produtos p, unidades u where p.nome = 'Tomate' and u.nome = 'Kg' returning id"))[0].id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  erros = jest.spyOn(console, 'error');
  relogio.agora = INICIO;
  await sql('truncate notas, pagamentos cascade');
});
afterEach(() => {
  expect(erros).not.toHaveBeenCalled();
  erros.mockRestore();
});

// Um pedido com um item só, de 1 Kg.
async function pedido(notaId, centavos, { quem = 'A', status = 'enviado', nome = 'Tomate' } = {}) {
  const [{ id }] = await sql('insert into pedidos (nota_id, criado_por, criado_em, status) values ($1, $2, $3, $4) returning id', [notaId, ids[quem], AGORA, status]);
  const [{ id: item }] = await sql(
    'insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario) values ($1, $2, $3, $4, 1, 1, $5::numeric / 100) returning id',
    [id, vinculo, nome, 'Kg', centavos]
  );
  return { id, item };
}
async function nota(centavos, { dia = -1, status = 'entregue', loja = 'A' } = {}) {
  const entregue = status === 'entregue';
  const [{ id, numero }] = await sql(
    `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_em, entregue_por, endereco_entregue, motivo_cancelamento)
     values ($1, $2, $3, $4::status_nota, $5, $6, $7, $8) returning id, numero::int`,
    [lojas[loja], ruas[loja], somarDias(HOJE, dia), status, entregue ? AGORA : null, entregue ? ids.funcionario : null, entregue ? 'Rua 1' : null, status === 'cancelada' ? 'x' : null]
  );
  const { id: pedidoId, item } = await pedido(id, centavos, { quem: loja });
  return { id, numero, item, pedidoId, saldo: centavos };
}
const listar = (busca = '', quem = 'A') => pessoas[quem].chamar('get', `/minhas-notas${busca}`);
const numeros = async (busca, quem) => (await listar(busca, quem)).body.data.notas.map(({ numero }) => numero);
const ver = (id, quem = 'A') => pessoas[quem].chamar('get', `/minhas-notas/${id}`);
const aberta = async (id) => (await ver(id)).body.data.nota;
const vista = ({ id, saldo }) => ({ id, saldoVistoCentavos: saldo });
const pagar = (valorCentavos, notas, { id = randomUUID(), loja = 'A', metodo = 'pix' } = {}) =>
  pessoas.funcionario.chamar('post', '/pagamentos', { id, clienteId: lojas[loja], valorCentavos, metodo, notas: notas.map(vista) });
const usar = (creditoVistoCentavos, notas) => pessoas.admin.chamar('post', '/pagamentos/credito', { id: randomUUID(), clienteId: lojas.A, creditoVistoCentavos, notas: notas.map(vista) });
async function estornar(id, motivo = 'O dinheiro não caiu') {
  const { aplicacoes } = (await pessoas.admin.chamar('get', `/pagamentos/${id}`)).body.data.pagamento;
  return pessoas.admin.chamar('post', `/pagamentos/${id}/estornar`, { motivo, aplicacoesVistas: aplicacoes.filter((a) => !a.desfeitaEm).map((a) => a.id) });
}
const corrigir = (item, quantidade, quantidadeVista, precos = {}) => pessoas.admin.chamar('put', `/notas/itens/${item}`, { quantidade, quantidadeVista, motivo: 'Faltou na lavoura', ...precos });

test('só as entregues; cada filtro traz a sua situação, e os três juntos dão todas; total zero é paga', async () => {
  const [pendente, parcial, paga, zerada] = [await nota(1000), await nota(1000, { dia: -2 }), await nota(1000, { dia: -3 }), await nota(1000, { dia: -4 })];
  await pagar(400, [parcial]);
  await pagar(1000, [paga]);
  expect((await corrigir(zerada.item, 0, 1, { precoVistoCentavos: 1000 })).status).toBe(200);
  const outras = [];
  for (const [i, status] of ['aberta', 'confirmada', 'em_rota', 'cancelada'].entries()) outras.push(await nota(1000, { status, dia: i }));
  const [todas, pendentes, parciais, pagas] = await Promise.all(['', '?situacao=pendente', '?situacao=parcial', '?situacao=pago'].map((busca) => numeros(busca)));
  expect(todas).toEqual([pendente, parcial, paga, zerada].map((n) => n.numero));
  expect([pendentes, parciais, pagas]).toEqual([[pendente.numero], [parcial.numero], [paga.numero, zerada.numero]]);
  expect((await listar('?situacao=parcial')).body.data).toEqual({
    temMais: false,
    notas: [{ id: parcial.id, numero: parcial.numero, dataEntrega: somarDias(HOJE, -2), endereco: 'Rua 1', totalCentavos: 1000, pagoCentavos: 400, saldoCentavos: 600, situacaoPagamento: 'parcial' }],
  });
  expect(await aberta(zerada.id)).toMatchObject({ totalCentavos: 0, saldoCentavos: 0, situacaoPagamento: 'pago' });
  for (const { id } of outras) expect([(await ver(id)).status, codigo(await ver(id)), codigo(await listar(`?depoisDe=${id}`))]).toEqual([404, 'NOTA_NAO_ENCONTRADA', 'NOTA_NAO_ENCONTRADA']);
  for (const busca of ['?situacao=x', '?situacao=toString', '?situacao=a_confirmar', '?situacao=', '?situacao=pago&situacao=parcial']) expect([busca, codigo(await listar(busca))]).toEqual([busca, 'CAMPO_INVALIDO']);
  expect(codigo(await listar('?clienteId=1'))).toBe('CAMPO_DESCONHECIDO');
});

test('quem pode: 401, 403, só do próprio cliente, e a nota do outro responde igual à que não existe', async () => {
  const [minha, doB] = [await nota(1000), await nota(2000, { loja: 'B' })];
  await pagar(500, [doB], { loja: 'B' });
  for (const [quem, status] of [['ninguem', 401], ['funcionario', 403], ['admin', 403]]) {
    expect([quem, (await listar('', quem)).status, (await ver(minha.id, quem)).status]).toEqual([quem, status, status]);
  }
  for (const quem of ['A', 'A2']) expect(await numeros('', quem)).toEqual([minha.numero]);
  expect((await ver(minha.id, 'A2')).status).toBe(200);
  for (const chamar of [(id) => ver(id), (id) => listar(`?depoisDe=${id}`)]) {
    const [outro, nenhum, torto] = [await chamar(doB.id), await chamar(randomUUID()), await chamar('x')];
    expect([outro.status, outro.body]).toEqual([404, { success: false, error: { code: 'NOTA_NAO_ENCONTRADA', message: 'Nota não encontrada.' } }]);
    expect([nenhum.body, torto.body]).toEqual([outro.body, outro.body]);
  }
  // Cada barreira segura sozinha: o RLS sem o filtro do cliente, e o filtro sem o RLS.
  await lerComo(banco.pool, ids.A, async (db) => {
    expect(await notaModel.buscar(db, doB.id, { comAutores: false, clienteId: lojas.B })).toBeNull();
    expect(await notaModel.listarEntreguesDoCliente(db, { clienteId: lojas.B, limite: 9 })).toEqual([]);
    for (const tabela of ['pagamento_notas', 'nota_fotos', 'pedidos', 'nota_edicoes']) expect((await db.query(`select 1 from ${tabela} where nota_id = $1`, [doB.id])).rows).toEqual([]);
  });
  expect(await notaModel.buscar(banco.pool, doB.id, { comAutores: false, clienteId: lojas.A })).toBeNull();
  expect(await notaModel.buscar(banco.pool, doB.id, { comAutores: false, clienteId: undefined })).toBeNull();
  expect((await notaModel.listarEntreguesDoCliente(banco.pool, { clienteId: lojas.A, limite: 9 })).map(({ id }) => id)).toEqual([minha.id]);
  await expect(notaModel.buscar(banco.pool, minha.id, { clienteId: lojas.A })).rejects.toThrow('autores');
});

test('cliente desativado perde o acesso na chamada seguinte e, reativado, vê tudo de novo', async () => {
  const { id, numero } = await nota(1000);
  await sql('update clientes set ativo = false where id = $1', [lojas.A]);
  try {
    expect([(await listar()).status, (await ver(id)).status]).toEqual([401, 401]);
  } finally {
    await sql('update clientes set ativo = true where id = $1', [lojas.A]);
  }
  expect(await numeros()).toEqual([numero]);
});

test('a nota inteira, campo a campo: pedidos, mudanças, pagamentos e foto, sem ninguém da equipe', async () => {
  const n = await nota(10000, { status: 'em_rota', dia: 0 });
  const daEquipe = await pedido(n.id, 9000, { quem: 'admin', nome: 'Alface' });
  // O cancelado pelo admin mostra o motivo, e fica fora do total.
  const cancelado = await pedido(n.id, 5000, { status: 'cancelado' });
  await sql("insert into nota_historico (nota_id, pedido_id, status_antes, status_depois, motivo, automatico, feito_por, feito_em) values ($1, $2, 'aberta', 'aberta', 'Produto acabou', false, $3, $4)", [n.id, cancelado.id, ids.admin, AGORA]);
  const { marca } = (await pessoas.funcionario.chamar('get', `/entregas/${n.id}`)).body.data.nota;
  const foto = randomUUID();
  await sql("update notas set status = 'entregue', entregue_por = $2, entregue_em = $3, endereco_entregue = 'Rua 1' where id = $1", [n.id, ids.funcionario, AGORA]);
  await sql('insert into nota_fotos (id, nota_id, foto_path, enviada_por, tirada_em, recebida_em) values ($1, $2, $3, $4, $5, $5)', [foto, n.id, 'SEGREDO.jpg', ids.funcionario, AGORA]);
  expect((await corrigir(daEquipe.item, 0.5, 1, { precoVistoCentavos: 9000, precoCentavos: 8000 })).status).toBe(200);

  // Um pagamento em duas notas, crédito de um terceiro, e um estornado.
  const velha = await nota(700, { dia: -9 });
  relogio.agora = INICIO + 1000;
  await pagar(1700, [velha, { ...n, saldo: 14000 }], { metodo: 'dinheiro' });
  relogio.agora = INICIO + 2000;
  const errado = randomUUID();
  await pagar(3000, [{ ...n, saldo: 13000 }], { id: errado, metodo: 'cartao' });
  relogio.agora = INICIO + 3000;
  expect((await estornar(errado)).status).toBe(200);
  const outra = await nota(300, { dia: -8 });
  await pagar(777, [outra]);
  relogio.agora = INICIO + 4000;
  expect((await usar(477, [{ ...n, saldo: 13000 }])).status).toBe(201);

  const res = await ver(n.id);
  const em = (ms) => new Date(INICIO + ms).toISOString();
  const item = (dados) => ({
    id: expect.any(String), produtoUnidadeId: vinculo, unidade: 'Kg', conteudo: null, aceitaFracao: true, quantidadePedida: 1, quantidade: 1, situacao: 'ok', nomeDigitado: null, observacao: null, motivoDaRecusa: null, editado: false, mudancas: [], ...dados,
  });
  expect(res.body.data.nota).toEqual({
    id: n.id, numero: n.numero, dataEntrega: HOJE, endereco: 'Rua 1', totalCentavos: 14000, pagoCentavos: 1477, saldoCentavos: 12523, situacaoPagamento: 'parcial', entregueEm: AGORA, fotos: [{ id: foto, tiradaEm: AGORA }],
    pedidos: expect.any(Array),
    pagamentos: [
      { valorCentavos: 1000, metodo: 'dinheiro', recebidoEm: em(1000), doCredito: false, estorno: null },
      { valorCentavos: 3000, metodo: 'cartao', recebidoEm: em(2000), doCredito: false, estorno: { em: em(3000), motivo: 'O dinheiro não caiu' } },
      { valorCentavos: 477, metodo: 'pix', recebidoEm: em(3000), doCredito: true, estorno: null },
    ],
  });
  const { pedidos } = res.body.data.nota;
  expect(pedidos).toHaveLength(3);
  const doPedido = (id) => pedidos.find((p) => p.id === id);
  expect(doPedido(n.pedidoId)).toEqual({ id: n.pedidoId, criadoEm: AGORA, pelaEquipe: false, status: 'enviado', motivoCancelamento: null, observacao: null, itens: [item({ nome: 'Tomate', precoCentavos: 10000, subtotalCentavos: 10000 })] });
  expect(doPedido(cancelado.id)).toMatchObject({ pelaEquipe: false, status: 'cancelado', motivoCancelamento: 'Produto acabou' });
  expect(doPedido(daEquipe.id)).toEqual({
    id: daEquipe.id, criadoEm: AGORA, pelaEquipe: true, status: 'enviado', motivoCancelamento: null, observacao: null,
    itens: [item({
      nome: 'Alface', quantidade: 0.5, precoCentavos: 8000, subtotalCentavos: 4000, editado: true,
      mudancas: [{ qtdAntes: 1, qtdDepois: 0.5, precoAntesCentavos: 9000, precoDepoisCentavos: 8000, motivo: 'Faltou na lavoura', em: AGORA }],
    })],
  });
  // Nem nome, id, telefone, caminho da foto, `marca`, número da outra nota ou valor inteiro do pagamento.
  for (const segredo of ['SEGREDO', ids.admin, ids.funcionario, ids.A, lojas.A, FUNCIONARIO.telefone, '10900000001', marca, errado, `"numero":${velha.numero}`, '1700', '777', 'historico']) expect(res.text).not.toContain(segredo);
  expect(res.headers['cache-control']).toBe('no-store');

  // Os mesmos números do admin, e o pago é a soma do que não foi estornado.
  const doAdmin = (await pessoas.admin.chamar('get', `/notas/${n.id}`)).body.data.nota;
  for (const campo of ['totalCentavos', 'pagoCentavos', 'saldoCentavos', 'situacaoPagamento']) expect(res.body.data.nota[campo]).toEqual(doAdmin[campo]);
  expect(res.body.data.nota.pagamentos.filter((p) => !p.estorno).reduce((s, p) => s + p.valorCentavos, 0)).toBe(1477);

  // O pedido leva à nota só depois de entregue, e nunca o cancelado.
  const notaDoPedido = async (id) => (await pessoas.A.chamar('get', `/pedidos/${id}`)).body.data.pedido.notaId;
  const aindaNao = await nota(1000, { status: 'confirmada', dia: 1 });
  expect(await Promise.all([n.pedidoId, cancelado.id, aindaNao.pedidoId].map(notaDoPedido))).toEqual([n.id, null, null]);
});

test('entregue de verdade: a foto é só do dono; endereço e produto corrigidos depois não mudam a nota', async () => {
  const n = await nota(1000, { status: 'em_rota', dia: 0 });
  const { marca } = (await pessoas.funcionario.chamar('get', `/entregas/${n.id}`)).body.data.nota;
  const fotoId = randomUUID();
  const res = await pessoas.funcionario.chamar('put', `/entregas/${n.id}/fotos/${fotoId}?${new URLSearchParams({ marca, pessoaId: ids.funcionario, haSegundos: '0' })}`, montarJpeg(), { 'Content-Type': 'image/jpeg' });
  expect([res.status, codigo(res)]).toEqual([201, 'ok']);
  const antes = await aberta(n.id);
  expect(antes.fotos.map(({ id }) => id)).toEqual([fotoId]);
  const abrirFoto = async (quem) => (await pessoas[quem].chamar('get', `/fotos/entregas/${fotoId}`)).status;
  expect([await abrirFoto('A'), await abrirFoto('B'), await abrirFoto('ninguem')]).toEqual([200, 404, 401]);
  await sql("update enderecos set descricao = 'Rua Nova', ativo = false where id = $1", [ruas.A]);
  await sql("update produtos set nome = 'Outro nome'");
  try {
    expect(await aberta(n.id)).toEqual(antes);
    expect((await listar()).body.data.notas[0].endereco).toBe('Rua 1');
  } finally {
    await sql("update enderecos set descricao = 'Rua 1', ativo = true where id = $1", [ruas.A]);
    await sql("update produtos set nome = 'Tomate'");
  }
});

test('101 notas em três páginas, sem repetir nem pular, com duas no mesmo dia e uma entregue no meio', async () => {
  const criadas = [];
  // Duas por dia: a ordem no mesmo dia é a do número.
  for (let i = 0; i < 101; i += 1) criadas.push(await nota(100, { dia: -1 - Math.floor(i / 2) }));
  const esperadas = criadas.map(({ numero }) => numero);
  const vistas = [];
  const tamanhos = [];
  let busca = '';
  for (let pagina = 0; pagina < 3; pagina += 1) {
    const { notas, temMais } = (await listar(busca)).body.data;
    vistas.push(...notas.map(({ numero }) => numero));
    tamanhos.push([notas.length, temMais]);
    busca = `?depoisDe=${notas.at(-1).id}`;
    // Chega em cima, e a última mostrada muda de situação.
    await nota(100, { dia: 0 });
    await pagar(100, [{ id: notas.at(-1).id, saldo: 100 }]);
  }
  expect(tamanhos).toEqual([[50, true], [50, true], [1, false]]);
  expect(vistas).toEqual(esperadas);
  // Com filtro, a última pode já ter saído dele.
  const { notas } = (await listar('?situacao=pendente')).body.data;
  await pagar(100, [{ id: notas.at(-1).id, saldo: 100 }]);
  const pendentes = (await sql("select numero::int from notas_resumo where situacao_pagamento = 'pendente' order by data_entrega desc, numero")).map(({ numero }) => numero);
  const seguinte = (await listar(`?situacao=pendente&depoisDe=${notas.at(-1).id}`)).body.data;
  expect([...notas.slice(0, -1), ...seguinte.notas].map(({ numero }) => numero)).toEqual(pendentes.slice(0, 99));
  expect([pendentes.length, seguinte.temMais]).toEqual([100, true]);
}, 60_000);

test('200 ações sorteadas: a soma do que falta é o "Em aberto" do Início, e cada nota é igual à do admin', async () => {
  const notas = [];
  for (let i = 0; i < 4; i += 1) notas.push(await nota(1000 + i * 700, { dia: -1 - i }));
  let semente = 11;
  const sorteio = (n) => (semente = (semente * 16807) % 2147483647) % n;
  const feitas = new Set();
  for (let i = 0; i < 200; i += 1) {
    const [saldos, [{ credito }], pagos] = await Promise.all([
      sql("select id, (saldo * 100)::int as saldo from notas_resumo where saldo > 0 order by numero"),
      sql('select coalesce(sum(sobra) * 100, 0)::int as credito from pagamentos_resumo'),
      sql('select id from pagamentos where estornado_em is null order by recebido_em, id'),
    ]);
    relogio.agora += 1000;
    const acao = ['pagar', 'usar', 'estornar', 'corrigir'][sorteio(4)];
    let res;
    if (acao === 'pagar' && saldos.length) res = await pagar(1 + sorteio(2500), saldos.slice(0, 1 + sorteio(saldos.length)));
    if (acao === 'usar' && saldos.length && credito > 0) res = await usar(credito, saldos);
    if (acao === 'estornar' && pagos.length) res = await estornar(pagos[sorteio(pagos.length)].id);
    if (acao === 'corrigir') {
      const alvo = notas[sorteio(notas.length)];
      const [{ q }] = await sql('select qtd_entregue::float as q from pedido_itens where id = $1', [alvo.item]);
      res = await corrigir(alvo.item, sorteio(2) || q < 0.5 ? q + 0.5 : q - 0.5, q, { precoVistoCentavos: alvo.saldo });
    }
    if (!res) continue;
    expect(res.status).toBeLessThan(500);
    if (res.status < 300) feitas.add(acao);
    if (i % 20 !== 19) continue;
    const falta = [];
    for (const situacao of ['pendente', 'parcial']) falta.push(...(await listar(`?situacao=${situacao}`)).body.data.notas.map((n) => n.saldoCentavos));
    expect(falta.reduce((s, v) => s + v, 0)).toBe((await pessoas.A.chamar('get', '/inicio')).body.data.emAbertoCentavos);
  }
  expect([...feitas].sort()).toEqual(['corrigir', 'estornar', 'pagar', 'usar']);
  for (const { id } of notas) {
    const [minha, doAdmin] = [await aberta(id), (await pessoas.admin.chamar('get', `/notas/${id}`)).body.data.nota];
    for (const campo of ['totalCentavos', 'pagoCentavos', 'saldoCentavos']) expect(minha[campo]).toBe(doAdmin[campo]);
    expect(minha.situacaoPagamento).toBe(doAdmin.situacaoPagamento ?? 'pago');
    expect(minha.pagamentos.filter((p) => !p.estorno).reduce((s, p) => s + p.valorCentavos, 0)).toBe(minha.pagoCentavos);
  }
}, 60_000);
