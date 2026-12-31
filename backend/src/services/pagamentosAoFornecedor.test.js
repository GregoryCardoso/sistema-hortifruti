// O que falta pagar ao fornecedor (RN62) pela API, com banco de verdade: a conta, pagar, estornar, as corridas e o sigilo.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar, semIds } = require('../../tests/loginApoio');
const { lerComo } = require('../config/transacao');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const SETE_HORAS = Date.parse('2026-12-28T10:00:00Z');
const HOJE = '2026-12-28';
const relogio = { agora: SETE_HORAS };
let banco;
let sistema;
let caixa;
let kg;
const pessoas = {};
const ids = {};
const fornecedores = {};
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
  pessoas.cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000011'));
  ids.cliente = await sistema.idDe('10900000011');
  pessoas.ninguem = sistema.navegador();
  const [{ id: tomate }] = await sql("insert into produtos (nome) values ('Tomate') returning id");
  const vincular = async (unidade, conteudo) =>
    (await sql('insert into produto_unidades (produto_id, unidade_id, conteudo) select $1, id, $3 from unidades where nome = $2 returning id', [tomate, unidade, conteudo]))[0].id;
  [caixa, kg] = [await vincular('Caixa', '20 kg'), await vincular('Kg', null)];
  for (const nome of ['João', 'Maria']) {
    fornecedores[nome] = (await sql("insert into fornecedores (nome, telefone, documento) values ($1, '10900000033', 'SEGREDO-DOC') returning id", [nome]))[0].id;
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = SETE_HORAS;
  await sql('truncate coletas, encomendas, pagamentos_fornecedor cascade; update fornecedores set ativo = true');
});

const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const codigo = ({ body }) => body.error?.code ?? 'ok';

const lancarColeta = (quem, { fornecedor = 'João', ...dados } = {}) => {
  const id = dados.id ?? randomUUID();
  return chamar(quem, 'post', '/coleta/lancamentos', { id, pessoaId: ids[quem], fornecedorId: fornecedores[fornecedor], quantidade: 10, haSegundos: 0, produtoUnidadeId: caixa, ...dados });
};
async function coletar(dados, quem = 'admin') {
  relogio.agora += 1000;
  return (await certo(lancarColeta(quem, dados), 201)).lancamento.id;
}
const anular = (id, quem = 'admin') => chamar(quem, 'post', `/coleta/lancamentos/${id}/anular`, { motivo: 'Quantidade errada' });
const porPreco = (lancamentoId, precoCentavos, vistoCentavos) => chamar('admin', 'post', '/compras/precos', { precos: [{ lancamentoId, precoCentavos, ...(vistoCentavos !== undefined && { vistoCentavos }) }] });
const doPagamento = (dados) => ({ id: randomUUID(), valorCentavos: 45000, metodo: 'pix', pagoEm: HOJE, ...dados });
const pagar = (dados, { quem = 'admin', fornecedor = 'João' } = {}) => chamar(quem, 'post', `/fornecedores/${fornecedores[fornecedor]}/pagamentos`, doPagamento(dados));
async function pago(dados, de) {
  relogio.agora += 1000;
  return (await certo(pagar(dados, de), 201)).pagamento;
}
const estornar = (id, { quem = 'admin', fornecedor = 'João', motivo = 'Valor errado' } = {}) => chamar(quem, 'post', `/fornecedores/${fornecedores[fornecedor]}/pagamentos/${id}/estornar`, { motivo });
const verConta = (fornecedor = 'João', mes = undefined) => certo(chamar('admin', 'get', `/fornecedores/${fornecedores[fornecedor]}/conta${mes === undefined ? '' : `?mes=${mes}`}`));
const totais = ({ compradoCentavos, pagoCentavos, faltaPagarCentavos, semPreco }) => [compradoCentavos, pagoCentavos, faltaPagarCentavos, semPreco];
const naLista = async (nome = 'João') => (await certo(chamar('admin', 'get', '/fornecedores'))).fornecedores.find((f) => f.nome === nome);
const pagamentos = () => sql('select * from pagamentos_fornecedor order by lancado_em, id');

describe('a conta', () => {
  test('1: comprado 1.200, pago 800: falta 400. Paga 450: adiantado 50. Compra mais 80: falta 30', async () => {
    expect(totais(await verConta())).toEqual([0, 0, 0, 0]);
    await coletar({ quantidade: 30, precoCentavos: 4000 });
    await pago({ valorCentavos: 80000 });
    expect(totais(await verConta())).toEqual([120000, 80000, 40000, 0]);
    await pago({ valorCentavos: 45000 });
    expect(totais(await verConta())).toEqual([120000, 125000, -5000, 0]);
    expect(await naLista()).toEqual({ id: fornecedores.João, nome: 'João', telefone: '10900000033', ativo: true, faltaPagarCentavos: -5000, semPreco: 0 });
    await coletar({ quantidade: 2, precoCentavos: 4000 });
    expect(totais(await verConta())).toEqual([128000, 125000, 3000, 0]);
    expect(await naLista('Maria')).toMatchObject({ faltaPagarCentavos: 0, semPreco: 0 });
  });

  test('3: sem preço, anulado, estornado, de outro e a marcação antiga ficam fora; quantidade quebrada arredonda em cada lançamento', async () => {
    for (let i = 0; i < 3; i += 1) await coletar({ produtoUnidadeId: kg, quantidade: 0.335, precoCentavos: 150 });
    await coletar({ quantidade: 7 });
    await certo(anular(await coletar({ precoCentavos: 9000 })));
    await certo(anular(await coletar()));
    await coletar({ fornecedor: 'Maria', precoCentavos: 5000 });
    await sql("insert into coletas (produto_unidade_id, nome, unidade, quantidade, data_entrega, lancado_por) values ($1, 'Tomate', 'Caixa', 3, '2026-12-28', $2)", [caixa, ids.admin]);
    await certo(estornar((await pago({ valorCentavos: 100 })).id));
    await pago({ valorCentavos: 30 });
    await pago({ valorCentavos: 700 }, { fornecedor: 'Maria' });
    expect(totais(await verConta())).toEqual([150, 30, 120, 1]);
    expect(totais(await verConta('Maria'))).toEqual([50000, 700, 49300, 0]);
  });

  test('a resposta: totais de sempre, listas do mês em São Paulo, mais novos primeiro, com quem anulou e estornou, e sem documento', async () => {
    const [velho, virada] = [await coletar({ quantidade: 1, precoCentavos: 1000 }), await coletar({ quantidade: 2, precoCentavos: 1000 })];
    // 23:59:59 de 30/11 e 00:00 de 01/12 em São Paulo.
    await sql("update coletas set lancado_em = '2026-12-01T02:59:59Z' where id = $1", [velho]);
    await sql("update coletas set lancado_em = '2026-12-01T03:00:00Z' where id = $1", [virada]);
    const novo = await coletar();
    await certo(anular(novo, 'tia'));
    const deNovembro = await pago({ valorCentavos: 300, pagoEm: '2026-11-30', metodo: 'cheque' });
    const primeiroDia = await pago({ valorCentavos: 200, pagoEm: '2026-12-01', metodo: 'dinheiro' });
    const deHoje = await pago({ valorCentavos: 100, metodo: 'cartao' });
    await certo(estornar(deHoje.id, { quem: 'tia' }));
    await pago({ valorCentavos: 5, pagoEm: '2025-02-10' });

    const conta = await verConta();
    expect(conta).toEqual({
      hoje: HOJE,
      fornecedor: { id: fornecedores.João, nome: 'João', telefone: '10900000033', ativo: true },
      compradoCentavos: 3000, pagoCentavos: 505, faltaPagarCentavos: 2495, semPreco: 0,
      mes: '2026-12', meses: ['2026-12', '2026-11', '2025-02'],
      lancamentos: [
        {
          id: novo, nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', quantidade: 10, lancadoEm: expect.any(String), lancadoPor: 'Tio', precoCentavos: null, totalCentavos: null,
          anulacao: { por: 'Tia', em: expect.any(String), motivo: 'Quantidade errada' },
        },
        { id: virada, nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', quantidade: 2, lancadoEm: '2026-12-01T03:00:00.000Z', lancadoPor: 'Tio', precoCentavos: 1000, totalCentavos: 2000, anulacao: null },
      ],
      pagamentos: [{ ...deHoje, estorno: { por: 'Tia', em: new Date(relogio.agora - 1000).toISOString(), motivo: 'Valor errado' } }, primeiroDia],
    });
    expect(deHoje).toEqual({ id: deHoje.id, valorCentavos: 100, metodo: 'cartao', pagoEm: HOJE, lancadoPor: 'Tio', lancadoEm: expect.any(String), estorno: null });
    const novembro = await verConta('João', '2026-11');
    expect(totais(novembro)).toEqual(totais(conta));
    expect([novembro.mes, novembro.meses, novembro.lancamentos.map((l) => l.id), novembro.pagamentos]).toEqual(['2026-11', conta.meses, [velho], [deNovembro]]);
    const vazio = await verConta('João', '2026-06');
    expect([vazio.meses, vazio.lancamentos, vazio.pagamentos]).toEqual([conta.meses, [], []]);
    expect(JSON.stringify([conta, await naLista()])).not.toMatch(/documento|SEGREDO/);
    for (const mes of ['', '2026', '2026-13', '2026-1', '0000-01', '2026-12-01', 'x']) expect([mes, ...erroDe(await chamar('admin', 'get', `/fornecedores/${fornecedores.João}/conta?mes=${mes}`))]).toEqual([mes, 400, 'CAMPO_INVALIDO', 'mes']);
    for (const id of ['x', randomUUID()]) expect(erroDe(await chamar('admin', 'get', `/fornecedores/${id}/conta`))).toEqual([404, 'FORNECEDOR_NAO_ENCONTRADO', undefined]);
  });

  test('2: depois de 300 ações sorteadas, a conta bate com a feita em centavos inteiros sobre as linhas cruas', async () => {
    // Sorteio que se repete, para dar para refazer um erro.
    let semente = 20261228;
    const sortear = (n) => {
      semente = (semente * 1103515245 + 12345) % 2147483648;
      return Math.floor((semente / 2147483648) * n);
    };
    const umDe = (lista) => lista[sortear(lista.length)];
    const lancados = [];
    const feitos = [];
    const contagem = {};
    async function conferir() {
      const coletas = await sql('select id, fornecedor_id, quantidade::text as q from coletas where anulado_em is null');
      const precos = new Map((await sql('select coleta_id, preco_unitario::text as p from coleta_precos where trocado_em is null')).map(({ coleta_id: id, p }) => [id, BigInt(p.replace('.', ''))]));
      const pagos = await sql('select fornecedor_id, valor::text as v from pagamentos_fornecedor where estornado_em is null');
      for (const nome of ['João', 'Maria']) {
        const dele = coletas.filter((k) => k.fornecedor_id === fornecedores[nome]);
        const comprado = dele.reduce((soma, { id, q }) => soma + (precos.has(id) ? (BigInt(q.replace('.', '')) * precos.get(id) + 500n) / 1000n : 0n), 0n);
        const quitado = pagos.filter((g) => g.fornecedor_id === fornecedores[nome]).reduce((soma, { v }) => soma + BigInt(v.replace('.', '')), 0n);
        const semPreco = dele.filter(({ id }) => !precos.has(id)).length;
        expect(totais(await verConta(nome))).toEqual([Number(comprado), Number(quitado), Number(comprado - quitado), semPreco]);
        expect(await naLista(nome)).toMatchObject({ faltaPagarCentavos: Number(comprado - quitado), semPreco });
      }
    }
    const acoes = {
      async lancar() {
        const fornecedor = umDe(['João', 'Maria']);
        const emKg = sortear(2) === 1;
        const precoCentavos = sortear(2) ? sortear(10000) : undefined;
        lancados.push({ id: await coletar({ fornecedor, produtoUnidadeId: emKg ? kg : caixa, quantidade: emKg ? (1 + sortear(5000)) / 1000 : 1 + sortear(50), precoCentavos }), precoCentavos });
      },
      async preco() {
        const alvo = umDe(lancados);
        if (!alvo) return;
        const novo = sortear(10000);
        if (codigo(await porPreco(alvo.id, novo, alvo.precoCentavos)) === 'ok') alvo.precoCentavos = novo;
      },
      anular: async () => lancados.length > 0 && certo(anular(umDe(lancados).id)),
      async pagar() {
        const fornecedor = umDe(['João', 'Maria']);
        feitos.push({ fornecedor, id: (await pago({ valorCentavos: 1 + sortear(100000), metodo: umDe(['pix', 'dinheiro', 'cartao', 'cheque']) }, { fornecedor })).id });
      },
      async estornar() {
        const alvo = umDe(feitos);
        if (alvo) await certo(estornar(alvo.id, alvo));
      },
    };
    for (let i = 1; i <= 300; i += 1) {
      const qual = umDe(['lancar', 'lancar', 'preco', 'preco', 'anular', 'pagar', 'estornar']);
      contagem[qual] = (contagem[qual] ?? 0) + 1;
      await acoes[qual]();
      if (i % 25 === 0) await conferir();
    }
    for (const qual of Object.keys(acoes)) expect([qual, contagem[qual] > 15]).toEqual([qual, true]);
  }, 60_000);

  test('totais e listas são do mesmo instante: um pagamento que entra no meio não aparece só em um deles', async () => {
    await pago({ valorCentavos: 100 });
    const contas = [];
    let acabou = false;
    const ler = async () => {
      while (!acabou) contas.push(await verConta());
    };
    const lendo = [ler(), ler()];
    for (let i = 0; i < 40; i += 1) await pago({ valorCentavos: 100 });
    acabou = true;
    await Promise.all(lendo);
    expect(contas.length).toBeGreaterThan(5);
    for (const { pagoCentavos, pagamentos: lista } of contas) expect(pagoCentavos).toBe(lista.length * 100);
  });
});

describe('pagar', () => {
  test('5: parcial, total, a mais, sem compra, máximo e fornecedor desativado são aceitos, em qualquer forma', async () => {
    await sql("update fornecedores set ativo = false where nome = 'João'");
    for (const [valorCentavos, metodo] of [[1, 'pix'], [45000, 'dinheiro'], [99_999_999, 'cartao'], [30, 'cheque']]) expect(await pago({ valorCentavos, metodo })).toMatchObject({ valorCentavos, metodo, estorno: null });
    expect(await naLista()).toMatchObject({ ativo: false, faltaPagarCentavos: -100_045_030 });
  });

  test('5: valor, forma e data errados são recusados, e nada é gravado', async () => {
    for (const [dados, code, field] of [
      [{ valorCentavos: 0 }, 'VALOR_INVALIDO', 'valorCentavos'], [{ valorCentavos: -1 }, 'VALOR_INVALIDO', 'valorCentavos'], [{ valorCentavos: 100_000_000 }, 'VALOR_INVALIDO', 'valorCentavos'],
      [{ valorCentavos: 10.5 }, 'CAMPO_INVALIDO', 'valorCentavos'], [{ valorCentavos: '100' }, 'CAMPO_INVALIDO', 'valorCentavos'], [{ valorCentavos: undefined }, 'CAMPO_OBRIGATORIO', 'valorCentavos'],
      [{ metodo: 'fiado' }, 'METODO_INVALIDO', 'metodo'], [{ metodo: 'Pix' }, 'METODO_INVALIDO', 'metodo'], [{ metodo: '' }, 'CAMPO_OBRIGATORIO', 'metodo'],
      [{ pagoEm: '2026-12-29' }, 'DATA_INVALIDA', 'pagoEm'], [{ pagoEm: '2026-02-30' }, 'CAMPO_INVALIDO', 'pagoEm'], [{ pagoEm: '0000-12-30' }, 'CAMPO_INVALIDO', 'pagoEm'],
      [{ id: 'x' }, 'CAMPO_INVALIDO', 'id'], [{ lancadoPor: ids.tia }, 'CAMPO_DESCONHECIDO', undefined],
    ]) {
      expect([dados, ...erroDe(await pagar(dados))]).toEqual([dados, 400, code, field]);
    }
    for (const id of ['x', randomUUID()]) expect(erroDe(await chamar('admin', 'post', `/fornecedores/${id}/pagamentos`, doPagamento()))).toEqual([404, 'FORNECEDOR_NAO_ENCONTRADO', undefined]);
    expect(await pagamentos()).toEqual([]);
  });

  test('o cheque só existe aqui: o tipo do pagamento do cliente continua com três', async () => {
    const formas = async (tipo) => (await sql('select e.enumlabel as forma from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = $1 order by e.enumsortorder', [tipo])).map((l) => l.forma);
    expect(await formas('metodo_ao_fornecedor')).toEqual(['pix', 'dinheiro', 'cartao', 'cheque']);
    const [{ tipo }] = await sql("select udt_name as tipo from information_schema.columns where table_name = 'pagamentos' and column_name = 'metodo'");
    expect(await formas(tipo)).toEqual(['pix', 'dinheiro', 'cartao']);
  });

  test('à meia-noite: o dia é o de São Paulo, e o de ontem continua valendo', async () => {
    relogio.agora = Date.parse('2026-12-29T02:59:59Z');
    expect(codigo(await pagar({ pagoEm: '2026-12-29' }))).toBe('DATA_INVALIDA');
    relogio.agora = Date.parse('2026-12-29T03:01:00Z');
    await certo(pagar({ pagoEm: '2026-12-28' }), 201);
    await certo(pagar({ pagoEm: '2026-12-29' }), 201);
  });

  test('6: o mesmo id dez vezes ao mesmo tempo grava uma linha; reenviar devolve o gravado, antes de qualquer regra', async () => {
    const corpo = doPagamento();
    const respostas = await Promise.all(Array.from({ length: 10 }, () => pagar(corpo)));
    expect(respostas.map((r) => r.status).sort()).toEqual([...Array(9).fill(200), 201]);
    for (const { body } of respostas) expect(body.data.pagamento).toEqual(respostas[0].body.data.pagamento);
    expect(respostas.filter(({ body }) => body.data.repetido)).toHaveLength(9);
    const antes = await pagamentos();
    expect(antes).toHaveLength(1);
    for (const dados of [{ valorCentavos: 0 }, { valorCentavos: 1, metodo: 'fiado' }, { pagoEm: '2030-01-01' }, { id: corpo.id.toUpperCase() }]) {
      expect(await certo(pagar({ ...corpo, ...dados }))).toEqual({ pagamento: respostas[0].body.data.pagamento, repetido: true });
    }
    for (const de of [{ quem: 'tia' }, { fornecedor: 'Maria' }]) {
      const recusado = await pagar(corpo, de);
      expect(erroDe(recusado)).toEqual([409, 'ID_JA_USADO', undefined]);
      expect(recusado.body.error.message).toBe('Não foi possível enviar. Tente de novo.');
    }
    expect(await pagamentos()).toEqual(antes);
    await certo(estornar(corpo.id));
    expect(await certo(pagar(corpo))).toMatchObject({ repetido: true, pagamento: { estorno: { motivo: 'Valor errado' } } });
    expect(totais(await verConta())).toEqual([0, 0, 0, 0]);
  });

  test('o mesmo id por dois admins ao mesmo tempo: um grava, o outro é recusado', async () => {
    for (let i = 0; i < 20; i += 1) {
      const corpo = doPagamento();
      const respostas = await Promise.all([pagar(corpo), pagar(corpo, { quem: 'tia' })]);
      expect(respostas.map(codigo).sort()).toEqual(['ID_JA_USADO', 'ok']);
    }
    expect(await pagamentos()).toHaveLength(20);
  });
});

describe('estornar', () => {
  test('7: exige motivo, vale o primeiro, e o pagamento continua na lista', async () => {
    const { id } = await pago();
    for (const [motivo, code] of [['', 'CAMPO_OBRIGATORIO'], ['  ', 'CAMPO_OBRIGATORIO'], [undefined, 'CAMPO_OBRIGATORIO'], ['a'.repeat(201), 'TEXTO_LONGO']]) {
      expect(erroDe(await chamar('admin', 'post', `/fornecedores/${fornecedores.João}/pagamentos/${id}/estornar`, { motivo }))).toEqual([400, code, 'motivo']);
    }
    for (const [qual, de] of [['x'], [randomUUID()], [id, { fornecedor: 'Maria' }]]) expect(erroDe(await estornar(qual, de))).toEqual([404, 'PAGAMENTO_NAO_ENCONTRADO', undefined]);
    expect(totais(await verConta())).toEqual([0, 45000, -45000, 0]);

    const juntos = await Promise.all([estornar(id), estornar(id, { quem: 'tia', motivo: 'Lançado duas vezes' })]);
    const [a, b] = juntos.map(({ body }) => body.data.pagamento);
    expect(a).toEqual(b);
    relogio.agora += 60_000;
    const { pagamento } = await certo(estornar(id, { motivo: 'Outro' }));
    expect(pagamento).toEqual(a);
    expect((await verConta()).pagamentos).toEqual([a]);
    expect(totais(await verConta())).toEqual([0, 0, 0, 0]);
    expect(await pagamentos()).toHaveLength(1);
  });
});

test('8: pagar, estornar, trocar preço e anular ao mesmo tempo, 100 vezes: nenhum impasse, e a conta fica certa', async () => {
  let comprado = 0;
  let quitado = 0;
  for (let i = 0; i < 100; i += 1) {
    const [fica, sai] = [await coletar({ precoCentavos: 1000 }), await coletar({ precoCentavos: 1000 })];
    const velho = await pago({ valorCentavos: 700 });
    const respostas = await Promise.all([pagar({ valorCentavos: 300 }), estornar(velho.id), porPreco(fica, 2000, 1000), anular(sai), pagar({ valorCentavos: 11 }, { quem: 'tia' })]);
    expect(respostas.map(codigo)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    comprado += 20000;
    quitado += 311;
  }
  expect(totais(await verConta())).toEqual([comprado, quitado, comprado - quitado, 0]);
}, 60_000);

describe('quem pode', () => {
  const semOQueMuda = ({ status, text }) => [status, semIds(text).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'hora')];

  test('9: o funcionário anula o próprio, já pago, com a mesma resposta do não pago; o dono vê o total cair e quem anulou', async () => {
    const [comPagamento, semPagamento] = [await coletar({}, 'ana'), await coletar({ fornecedor: 'Maria' }, 'ana')];
    for (const id of [comPagamento, semPagamento]) await certo(porPreco(id, 4000));
    const lista = async () => semOQueMuda(await chamar('ana', 'get', '/coleta'));
    const antes = await lista();
    await pago({ valorCentavos: 40000 });
    expect(await lista()).toEqual(antes);
    const [pagoAntes, naoPago] = [await anular(comPagamento, 'ana'), await anular(semPagamento, 'ana')];
    expect([pagoAntes.status, naoPago.status]).toEqual([200, 200]);
    expect(semOQueMuda(pagoAntes)).toEqual(semOQueMuda(naoPago).map((parte) => (typeof parte === 'string' ? parte.replace('Maria', 'João') : parte)));
    const conta = await verConta();
    expect(totais(conta)).toEqual([0, 40000, -40000, 0]);
    expect(conta.lancamentos).toMatchObject([{ id: comPagamento, precoCentavos: 4000, totalCentavos: 40000, anulacao: { por: 'Ana', motivo: 'Quantidade errada', em: expect.any(String) } }]);
  });

  test('10: só o admin nas rotas, e só ele lê a tabela e a visão direto do banco; ninguém grava por app_leitura', async () => {
    const { id } = await pago();
    const rotas = [['get', `/fornecedores/${fornecedores.João}/conta`], ['get', '/fornecedores'], ['post', `/fornecedores/${fornecedores.João}/pagamentos`, doPagamento()], ['post', `/fornecedores/${fornecedores.João}/pagamentos/${id}/estornar`, { motivo: 'x' }]];
    for (const [quem, status] of [['ninguem', 401], ['cliente', 403], ['ana', 403]]) {
      for (const [metodo, url, corpo] of rotas) expect([quem, metodo, url, (await chamar(quem, metodo, url, corpo)).status]).toEqual([quem, metodo, url, status]);
    }
    for (const [tabela, doAdmin] of [['pagamentos_fornecedor', 1], ['fornecedores_resumo', 2]]) {
      const linhas = (quem) => lerComo(banco.pool, ids[quem], async (db) => (await db.query(`select * from ${tabela}`)).rowCount);
      expect([tabela, await linhas('admin'), await linhas('ana'), await linhas('cliente')]).toEqual([tabela, doAdmin, 0, 0]);
    }
    for (const texto of ['delete from pagamentos_fornecedor', 'update pagamentos_fornecedor set valor = 1']) {
      await expect(lerComo(banco.pool, ids.admin, (db) => db.query(texto))).rejects.toThrow();
    }
    const [semMudar] = await pagamentos();
    expect(semMudar).toMatchObject({ id, estornado_em: null, valor: '450.00', lancado_por: ids.admin });
  });

  test('11: nenhuma leitura do funcionário ou do cliente fala em pagamento ao fornecedor', async () => {
    const id = await coletar({}, 'ana');
    await certo(porPreco(id, 3777));
    await pago({ valorCentavos: 3777, metodo: 'cheque' });
    const { ROTAS } = require('../routes');
    const leituras = ROTAS.flatMap(([base, router]) => router.stack.filter(({ route }) => route.methods.get).map(({ route }) => base + route.path));
    for (const quem of ['ana', 'cliente']) {
      let abertas = 0;
      for (const rota of leituras) {
        const res = await chamar(quem, 'get', rota.replace(/:\w+/g, fornecedores.João).replace(/(.)\/$/, '$1'));
        abertas += Number(res.status === 200);
        expect([quem, rota, /faltaPagar|semPreco|compradoCentavos|pagoCentavos|cheque|37[.,]?77|estorno/.test(semIds(res.text ?? ''))]).toEqual([quem, rota, false]);
      }
      expect(abertas).toBeGreaterThan(5);
    }
  });

  test('13: comprar conta só no resultado, pagar e estornar só no caixa, e nada vira linha em `lancamentos` ou `pagamentos`', async () => {
    const resumo = async () => {
      const [linha] = await lerComo(banco.pool, ids.admin, async (db) => (await db.query("select * from resumo_financeiro('2000-01-01', '2100-01-01')")).rows);
      return Object.fromEntries(Object.entries(linha).map(([campo, valor]) => [campo, Number(valor)]));
    };
    const antes = await resumo();
    expect(antes).toMatchObject({ compras: 0, resultado: 0, entrou: 0, saiu: 0, movimento_caixa: 0 });
    await coletar({ precoCentavos: 4000 });
    const comprado = { ...antes, compras: 400, resultado: -400 };
    expect(await resumo()).toEqual(comprado);
    const { id } = await pago();
    await pago({ valorCentavos: 100 });
    expect(await resumo()).toEqual({ ...comprado, saiu: 451, movimento_caixa: -451 });
    await certo(estornar(id));
    expect(await resumo()).toEqual({ ...comprado, entrou: 450, saiu: 451, movimento_caixa: -1 });
    expect([await sql('select * from lancamentos'), await sql('select * from pagamentos')]).toEqual([[], []]);
  });
});
