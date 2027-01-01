// A venda na pedra (RN42 a RN48) pela API, com banco de verdade. Os números são os critérios de aceite da 2.4.
const { execFile } = require('child_process');
const { randomUUID } = require('crypto');
const path = require('path');
const { promisify } = require('util');
const { criarBanco, pararRelogioDoRls } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { lerComo } = require('../config/transacao');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const SETE_HORAS = Date.parse('2026-12-28T10:00:00Z');
const SETE_HORAS_TEXTO = new Date(SETE_HORAS).toISOString();
const relogio = { agora: SETE_HORAS };
const pessoas = {};
const ids = {};
let banco;
let sistema;
let tomate;
let caixa;
let kg;
let unidadeKg;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

// O relógio da API e o do RLS andam juntos.
async function mudarHora(instante) {
  relogio.agora = Date.parse(instante);
  await pararRelogioDoRls(banco.pool, relogio.agora, 'vendas_pedra');
}

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  for (const [quem, dados] of [
    ['ana', FUNCIONARIO], ['rui', { nome: 'Rui', telefone: '10900000003', papel: 'funcionario' }], ['tia', { nome: 'Tia', telefone: '10900000004', papel: 'admin' }],
  ]) {
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(dados.telefone);
  }
  pessoas.cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000011'));
  ids.cliente = await sistema.idDe('10900000011');
  ids.ninguem = randomUUID();
  pessoas.ninguem = sistema.navegador();
  [{ id: tomate }] = await sql("insert into produtos (nome) values ('Tomate') returning id");
  const vincular = async (unidade, conteudo) =>
    (await sql('insert into produto_unidades (produto_id, unidade_id, conteudo) select $1, id, $3 from unidades where nome = $2 returning id', [tomate, unidade, conteudo]))[0].id;
  [caixa, kg] = [await vincular('Caixa', '20 kg'), await vincular('Kg', null)];
  [{ id: unidadeKg }] = await sql("select id from unidades where nome = 'Kg'");
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  await mudarHora(SETE_HORAS_TEXTO);
  await sql("truncate vendas_pedra, venda_pedra_itens; update produtos set nome = 'Tomate', ativo = true");
});

const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const vender = (quem, dados = {}) => chamar(quem, 'post', '/vendas-pedra', { id: randomUUID(), pessoaId: ids[quem], haSegundos: 0, ...dados });
const anular = (quem, id, motivo = 'Valor errado') => chamar(quem, 'post', `/vendas-pedra/${id}/anular`, { motivo });
const listar = (quem, data) => certo(chamar(quem, 'get', `/vendas-pedra${data ? `?data=${data}` : ''}`));
const quantas = async () => (await sql('select (select count(*)::int from vendas_pedra) as vendas, (select count(*)::int from venda_pedra_itens) as itens'))[0];
const doBanco = (id) => sql('select data, vendida_em, criado_em, vendido_por from vendas_pedra where id = $1', [id]);
const deCaixa = (quantidade, precoCentavos) => ({ produtoUnidadeId: caixa, quantidade, precoCentavos });
const deKg = (quantidade, precoCentavos) => ({ produtoUnidadeId: kg, quantidade, precoCentavos });

test('1: só com o total, com o autor e o dia certos', async () => {
  const id = randomUUID();
  const { venda, repetido } = await certo(vender('ana', { id, pixCentavos: 15500, dinheiroCentavos: 10000 }), 201);
  expect(repetido).toBe(false);
  expect(venda).toEqual({
    id, data: '2026-12-28', vendidaEm: SETE_HORAS_TEXTO, totalCentavos: 25500, pixCentavos: 15500, dinheiroCentavos: 10000, cartaoCentavos: 0, itens: [], minha: true, anulacao: null,
  });
  expect((await doBanco(id))[0].vendido_por).toBe(ids.ana);
});

test('2: dez vendas iguais seguidas são dez, da mais nova para a mais antiga', async () => {
  const feitas = [];
  for (let i = 0; i < 10; i += 1) {
    relogio.agora += 1000;
    feitas.unshift((await certo(vender('ana', { cartaoCentavos: 500 }), 201)).venda.id);
  }
  const { hoje, data, totais, vendas } = await listar('ana');
  expect([hoje, data, vendas.map(({ id }) => id)]).toEqual(['2026-12-28', '2026-12-28', feitas]);
  expect(totais).toEqual({ totalCentavos: 5000, pixCentavos: 0, dinheiroCentavos: 0, cartaoCentavos: 5000 });
});

test('3: com itens do catálogo, em Kg quebrado e escrito à mão; o mesmo produto cabe duas vezes; renomear não muda a venda', async () => {
  const itens = [deCaixa(3, 7500), deCaixa(1, 7000), deKg(2.5, 450), { nome: ' Jiló ', unidadeId: unidadeKg, quantidade: 0.125, precoCentavos: 0 }];
  await sql('update produtos set ativo = false');
  const { venda } = await certo(vender('admin', { pixCentavos: 30625, itens }), 201);
  await sql("update produtos set nome = 'Outro nome'");
  const deCatalogo = (produtoUnidadeId, aceitaFracao) => ({ produtoUnidadeId, unidadeId: null, aceitaFracao });
  const esperados = [
    { produtoUnidadeId: null, unidadeId: unidadeKg, aceitaFracao: true, nome: 'Jiló', unidade: 'Kg', conteudo: null, quantidade: 0.125, precoCentavos: 0, totalCentavos: 0 },
    { ...deCatalogo(caixa, false), nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', quantidade: 3, precoCentavos: 7500, totalCentavos: 22500 },
    { ...deCatalogo(caixa, false), nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', quantidade: 1, precoCentavos: 7000, totalCentavos: 7000 },
    { ...deCatalogo(kg, true), nome: 'Tomate', unidade: 'Kg', conteudo: null, quantidade: 2.5, precoCentavos: 450, totalCentavos: 1125 },
  ];
  const { vendas } = await listar('admin');
  expect(vendas).toEqual([venda]);
  expect(venda.itens).toHaveLength(4);
  expect(venda.itens).toEqual(expect.arrayContaining(esperados));
  expect(venda.vendidoPor).toBe('Tio');
});

test('4: um centavo a mais ou a menos que os itens é recusado, e nada é gravado', async () => {
  for (const pixCentavos of [25499, 25501]) {
    expect(erroDe(await vender('ana', { pixCentavos, itens: [deCaixa(3, 7500), deKg(10, 300)] }))).toEqual([400, 'SOMA_DIFERENTE', 'formas']);
  }
  const { body } = await vender('ana', { pixCentavos: 25000, itens: [deCaixa(3, 7500), deKg(10, 300)] });
  expect(body.error.message).toBe('Os produtos somam R$ 255,00, e o recebido soma R$ 250,00. Confira e salve de novo.');
  expect(await quantas()).toEqual({ vendas: 0, itens: 0 });
});

test('5: soma os totais já arredondados, igual ao banco', async () => {
  const tres = [deKg(0.335, 150), deKg(0.335, 150), deKg(0.335, 150)];
  expect(erroDe(await vender('ana', { pixCentavos: 151, itens: tres }))).toEqual([400, 'SOMA_DIFERENTE', 'formas']);
  await certo(vender('ana', { pixCentavos: 150, itens: tres }), 201);
  await certo(vender('ana', { pixCentavos: 101, itens: [deKg(1.005, 100)] }), 201);
  expect(await sql('select v.valor_total::text as total, sum(round(i.quantidade * i.preco_unitario, 2))::text as itens from vendas_pedra v join venda_pedra_itens i on i.venda_id = v.id group by v.id order by 1')).toEqual([
    { total: '1.01', itens: '1.01' }, { total: '1.50', itens: '1.50' },
  ]);
});

test('6 e 16: o que não vale é recusado, e nada é gravado', async () => {
  const item = deCaixa(1, 100);
  const pago = { pixCentavos: 100 };
  for (const [dados, esperado] of [
    [{}, [400, 'SEM_VALOR', 'formas']],
    [{ pixCentavos: 0, itens: [deCaixa(1, 0)] }, [400, 'SEM_VALOR', 'formas']],
    [{ pixCentavos: 200, dinheiroCentavos: -100 }, [400, 'PRECO_INVALIDO', 'dinheiroCentavos']],
    [{ cartaoCentavos: 10_000_000 }, [400, 'PRECO_INVALIDO', 'cartaoCentavos']],
    [{ pixCentavos: 1.5 }, [400, 'CAMPO_INVALIDO', 'pixCentavos']],
    [{ ...pago, itens: [] }, [400, 'SEM_ITENS', 'itens']],
    [{ ...pago, itens: Array(301).fill(item) }, [400, 'CAMPO_INVALIDO', 'itens']],
    [{ ...pago, itens: [deCaixa(2.5, 40)] }, [400, 'QUANTIDADE_INTEIRA', 'itens']],
    [{ ...pago, itens: [deCaixa(0, 40)] }, [400, 'CAMPO_INVALIDO', 'itens']],
    [{ ...pago, itens: [{ produtoUnidadeId: caixa, quantidade: 1 }] }, [400, 'CAMPO_OBRIGATORIO', 'itens']],
    [{ ...pago, itens: [deCaixa(1, -1)] }, [400, 'PRECO_INVALIDO', 'itens']],
    [{ ...pago, itens: [{ ...item, produtoUnidadeId: randomUUID() }] }, [404, 'ITEM_NAO_ENCONTRADO', 'produtoUnidadeId']],
    [{ ...pago, itens: [{ ...item, totalCentavos: 100 }] }, [400, 'CAMPO_DESCONHECIDO', 'itens']],
    [{ ...pago, totalCentavos: 100 }, [400, 'CAMPO_DESCONHECIDO', undefined]],
    [{ ...pago, vendidoPor: ids.rui }, [400, 'CAMPO_DESCONHECIDO', undefined]],
    [{ ...pago, data: '2026-12-27' }, [400, 'CAMPO_DESCONHECIDO', undefined]],
    [{ ...pago, haSegundos: -1 }, [400, 'CAMPO_INVALIDO', 'haSegundos']],
    [{ ...pago, haSegundos: 30 * 86400 + 1 }, [400, 'CAMPO_INVALIDO', 'haSegundos']],
    [{ ...pago, id: 'x' }, [400, 'CAMPO_INVALIDO', 'id']],
    [{ ...pago, pessoaId: ids.rui }, [409, 'OUTRA_PESSOA', undefined]],
  ]) expect([dados, erroDe(await vender('ana', dados))]).toEqual([dados, esperado]);
  expect(await quantas()).toEqual({ vendas: 0, itens: 0 });
});

test('300 itens cabem', async () => {
  await certo(vender('ana', { pixCentavos: 300, itens: Array(300).fill(deCaixa(1, 1)) }), 201);
  expect(await quantas()).toEqual({ vendas: 1, itens: 300 });
});

test('7: vender e anular não mudam preço, coleta, encomenda nem nota', async () => {
  const retrato = () => Promise.all(['precos', 'coletas', 'encomendas', 'notas', 'pedidos', 'pagamentos', 'lancamentos', 'produtos'].map((tabela) => sql(`select * from ${tabela}`)));
  await sql('insert into precos (produto_unidade_id, valor, definido_por) values ($1, 60, $2)', [caixa, ids.admin]);
  const antes = await retrato();
  const { venda } = await certo(vender('ana', { pixCentavos: 7500, itens: [deCaixa(1, 7500)] }), 201);
  await certo(anular('admin', venda.id));
  expect(await retrato()).toEqual(antes);
});

test('11: o mesmo id vinte vezes ao mesmo tempo grava uma venda, com os itens uma vez', async () => {
  const id = randomUUID();
  const respostas = await Promise.all(Array.from({ length: 20 }, () => vender('ana', { id, pixCentavos: 25500, itens: [deCaixa(3, 7500), deKg(10, 300)] })));
  expect(respostas.map(({ status }) => status).sort()).toEqual([...Array(19).fill(200), 201]);
  for (const { body } of respostas) expect(body.data.venda).toEqual(respostas[0].body.data.venda);
  expect(respostas[0].body.data.venda.itens).toHaveLength(2);
  expect(await quantas()).toEqual({ vendas: 1, itens: 2 });
});

test('12 e 16: reenviar devolve o gravado, mesmo diferente, velho ou anulado; de outra pessoa é recusado sem mostrar nada', async () => {
  const id = randomUUID();
  await certo(vender('ana', { id, pixCentavos: 100 }), 201);
  const outra = await certo(vender('ana', { id: id.toUpperCase(), dinheiroCentavos: 900, haSegundos: 40 * 86400, itens: [] }));
  expect([outra.repetido, outra.venda.id, outra.venda.totalCentavos]).toEqual([true, id, 100]);
  for (const quem of ['rui', 'admin']) {
    const { status, body } = await vender(quem, { id, pixCentavos: 100 });
    expect([status, body]).toEqual([409, { success: false, error: { code: 'ID_JA_USADO', message: 'Não foi possível enviar. Tente de novo.' } }]);
  }
  await certo(anular('admin', id));
  const { venda, repetido } = await certo(vender('ana', { id, pixCentavos: 100 }));
  expect([repetido, venda.anulacao]).toEqual([true, { motivo: 'Valor errado', em: SETE_HORAS_TEXTO }]);
  expect(await quantas()).toEqual({ vendas: 1, itens: 0 });
});

test('15: o dia é o da hora do toque, em São Paulo', async () => {
  for (const [agora, haSegundos, data, vendidaEm] of [
    ['2026-12-29T03:03:00.000Z', 300, '2026-12-28', '2026-12-29T02:58:00.000Z'],
    ['2026-12-29T03:10:00.000Z', 0, '2026-12-29', '2026-12-29T03:10:00.000Z'],
    ['2026-12-29T06:20:00.000Z', 0, '2026-12-29', '2026-12-29T06:20:00.000Z'],
  ]) {
    await mudarHora(agora);
    const { venda } = await certo(vender('ana', { pixCentavos: 100, haSegundos }), 201);
    expect([venda.data, venda.vendidaEm]).toEqual([data, vendidaEm]);
    expect(await doBanco(venda.id)).toEqual([{ data, vendida_em: new Date(vendidaEm), criado_em: new Date(agora), vendido_por: ids.ana }]);
  }
  expect((await listar('ana')).vendas).toHaveLength(2);
  expect((await listar('admin', '2026-12-28')).vendas).toHaveLength(1);
});

test.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago'])('15: o dia não muda com o servidor em %s', async (fuso) => {
  const programa = `
    const service = require('./src/services/vendaPedraService');
    const pool = require('./src/config/database').createPool(require('./src/config/env').db);
    const usuario = { id: process.argv[1], papel: 'funcionario' };
    (async () => {
      const dias = [];
      for (const [em, haSegundos] of [['2026-12-29T03:03:00Z', 300], ['2026-12-29T03:10:00Z', 0], ['2026-12-29T06:20:00Z', 0]]) {
        dias.push((await service.registrar({ pool, now: () => new Date(em) }, usuario, { id: crypto.randomUUID(), pessoaId: usuario.id, haSegundos, pixCentavos: 100 })).venda.data);
      }
      console.log(JSON.stringify(dias));
      await pool.end();
    })();`;
  const { stdout } = await promisify(execFile)(process.execPath, ['-e', programa, ids.ana], {
    cwd: path.join(__dirname, '../..'), env: { ...process.env, TZ: fuso, NODE_ENV: 'test', PGDATABASE: banco.nome },
  });
  expect(JSON.parse(stdout)).toEqual(['2026-12-28', '2026-12-29', '2026-12-29']);
});

test('17 e 19: o funcionário vê só as próprias de hoje, sem nome de ninguém; o admin, todas; os totais não contam as anuladas', async () => {
  const ontem = (await certo(vender('ana', { pixCentavos: 1000, haSegundos: 86400 }), 201)).venda.id;
  const itens = [deCaixa(1, 200)];
  const daAna = (await certo(vender('ana', { pixCentavos: 200, itens }), 201)).venda.id;
  const anulada = (await certo(vender('ana', { pixCentavos: 30, dinheiroCentavos: 10 }), 201)).venda.id;
  await certo(vender('rui', { cartaoCentavos: 5000, itens: [deCaixa(1, 5000)] }), 201);
  await certo(anular('tia', anulada));

  const { body } = await chamar('ana', 'get', '/vendas-pedra');
  expect(body.data.vendas.map(({ id }) => id).sort()).toEqual([daAna, anulada].sort());
  expect(body.data.vendas.every(({ minha }) => minha)).toBe(true);
  expect(body.data.totais).toEqual({ totalCentavos: 200, pixCentavos: 200, dinheiroCentavos: 0, cartaoCentavos: 0 });
  expect(JSON.stringify(body)).not.toMatch(/Ana|Rui|Tia|vendidoPor|"por"|autor/);

  const todas = await listar('admin');
  expect(todas.totais).toEqual({ totalCentavos: 5200, pixCentavos: 200, dinheiroCentavos: 0, cartaoCentavos: 5000 });
  expect(todas.vendas.map(({ vendidoPor, minha }) => `${vendidoPor} ${minha}`).sort()).toEqual(['Ana false', 'Ana false', 'Rui false']);
  expect(todas.vendas.find(({ id }) => id === anulada).anulacao).toEqual({ motivo: 'Valor errado', em: SETE_HORAS_TEXTO, por: 'Tia' });
  expect((await listar('admin', '2026-12-27')).vendas.map(({ id }) => id)).toEqual([ontem]);

  for (const [quem, data] of [['ana', '2026-12-27'], ['ana', '2026-12-29'], ['admin', '2026-12-29']]) {
    expect(erroDe(await chamar(quem, 'get', `/vendas-pedra?data=${data}`))).toEqual([400, 'DATA_INVALIDA', 'data']);
  }
  expect(erroDe(await chamar('admin', 'get', '/vendas-pedra?data=2026-02-30'))).toEqual([400, 'CAMPO_INVALIDO', 'data']);
  for (const [quem, status] of [['ninguem', 401], ['cliente', 403]]) {
    for (const res of [await chamar(quem, 'get', '/vendas-pedra'), await vender(quem, { pixCentavos: 1 }), await anular(quem, daAna)]) expect(res.status).toBe(status);
  }

  const lidas = (quem) => lerComo(banco.pool, ids[quem], async (db) => [
    (await db.query('select id from vendas_pedra')).rows.length, (await db.query('select id from venda_pedra_itens')).rows.length,
  ]);
  expect([await lidas('ana'), await lidas('rui'), await lidas('admin'), await lidas('cliente')]).toEqual([[2, 1], [1, 1], [4, 2], [0, 0]]);
});

test('18 e 20: só o admin anula, com motivo; dois juntos guardam um motivo só; a venda continua na lista', async () => {
  const { venda: { id } } = await certo(vender('ana', { pixCentavos: 100 }), 201);
  expect(erroDe(await anular('ana', id))).toEqual([403, 'SEM_PERMISSAO', undefined]);
  for (const motivo of ['', '   ']) expect(erroDe(await anular('admin', id, motivo))).toEqual([400, 'CAMPO_OBRIGATORIO', 'motivo']);
  expect(erroDe(await anular('admin', id, 'a'.repeat(201)))).toEqual([400, 'TEXTO_LONGO', 'motivo']);
  expect((await listar('ana')).vendas[0].anulacao).toBeNull();

  const juntas = await Promise.all([anular('admin', id, 'Um'), anular('tia', id, 'Dois')]);
  const [uma, outra] = await Promise.all(juntas.map((res) => certo(res)));
  expect(uma).toEqual(outra);
  expect([['Tio', 'Um'], ['Tia', 'Dois']]).toContainEqual([uma.venda.anulacao.por, uma.venda.anulacao.motivo]);
  relogio.agora += 86_400_000;
  expect(await certo(anular('tia', id, 'Três'))).toEqual(uma);
  relogio.agora = SETE_HORAS;
  expect((await listar('admin')).vendas).toEqual([{ ...uma.venda, minha: false }]);
  for (const errado of [randomUUID(), 'x']) expect(erroDe(await anular('admin', errado))).toEqual([404, 'VENDA_NAO_ENCONTRADA', undefined]);
});

test('21: entra no resultado e no caixa do dia dela, e sai dos dois ao ser anulada', async () => {
  const resumo = async (dia) => {
    const [linha] = await lerComo(banco.pool, ids.admin, async (db) => (await db.query('select vendido_pedra, resultado, movimento_caixa from resumo_financeiro($1, $1)', [dia])).rows);
    return Object.values(linha).map(Number);
  };
  const { venda } = await certo(vender('ana', { pixCentavos: 15500, dinheiroCentavos: 10000, haSegundos: 86400 }), 201);
  expect([await resumo('2026-12-27'), await resumo('2026-12-28')]).toEqual([[255, 255, 255], [0, 0, 0]]);
  await certo(anular('admin', venda.id));
  expect(await resumo('2026-12-27')).toEqual([0, 0, 0]);
});
