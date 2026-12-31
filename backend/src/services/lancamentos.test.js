// Despesa, outra receita e retirada (RN33 a RN41) pela API, com banco de verdade: as regras, as corridas, o sigilo e a conta do resumo.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { lerComo } = require('../config/transacao');
const { diaEmSaoPaulo, somarDias } = require('../lib/datas');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const SETE_HORAS = Date.parse('2026-12-28T10:00:00Z');
const HOJE = '2026-12-28';
const relogio = { agora: SETE_HORAS };
let banco;
let sistema;
const pessoas = {};
const ids = {};
const categorias = {};
const base = {};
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
  for (const { id, nome } of await sql('select id, nome from categorias_financeiras')) categorias[nome] = id;
  const [{ id: produto }] = await sql("insert into produtos (nome) values ('Tomate') returning id");
  base.kg = (await sql("insert into produto_unidades (produto_id, unidade_id) select $1, id from unidades where nome = 'Kg' returning id", [produto]))[0].id;
  base.fornecedor = (await sql("insert into fornecedores (nome) values ('João') returning id"))[0].id;
  base.cliente = (await sql('select id from clientes'))[0].id;
  base.endereco = (await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Rua A') returning id", [base.cliente]))[0].id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = SETE_HORAS;
  await sql("truncate lancamentos, coletas, encomendas, pagamentos_fornecedor, vendas_pedra, notas, pagamentos cascade; update perfis set ativo = true, papel = 'admin' where nome = 'Tia'");
});

const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, `/financeiro${url}`, dados);
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const codigo = ({ body }) => body.error?.code ?? 'ok';

const despesa = (dados) => ({ id: randomUUID(), tipo: 'despesa', categoriaId: categorias.Combustível, valorCentavos: 12000, data: HOJE, ...dados });
const receita = (dados) => despesa({ tipo: 'receita_avulsa', categoriaId: categorias['Outras receitas'], ...dados });
const retirada = (dados) => despesa({ tipo: 'retirada', categoriaId: categorias['Retirada de sócio'], socioId: ids.tia, ...dados });
const enviar = (corpo, quem = 'admin') => chamar(quem, 'post', '/lancamentos', corpo);
async function lancar(corpo, quem) {
  relogio.agora += 1000;
  return (await certo(enviar(corpo, quem), 201)).lancamento;
}
const pagar = (id, dados = {}, quem = 'admin') => chamar(quem, 'post', `/lancamentos/${id}/pagar`, { pagoEm: HOJE, ...dados });
const anular = (id, motivo = 'Valor errado', quem = 'admin') => chamar(quem, 'post', `/lancamentos/${id}/anular`, { motivo });
const listar = (mes) => certo(chamar('admin', 'get', `/lancamentos${mes === undefined ? '' : `?mes=${mes}`}`));
const gravados = () => sql('select * from lancamentos order by criado_em, id');

const CAMPOS = ['vendido_notas', 'vendido_pedra', 'receitas_avulsas', 'compras', 'despesas', 'resultado', 'entrou', 'saiu', 'movimento_caixa'];
const emCentavos = (texto) => Math.round(Number(texto) * 100);
async function resumo(inicio, fim) {
  const linhas = await lerComo(banco.pool, ids.admin, async (db) => (await db.query('select * from resumo_financeiro($1, $2)', [inicio, fim])).rows);
  expect(linhas).toHaveLength(1);
  expect(Object.keys(linhas[0])).toEqual(CAMPOS);
  return Object.fromEntries(Object.entries(linhas[0]).map(([campo, valor]) => [campo, emCentavos(valor)]));
}
const ZERO = Object.fromEntries(CAMPOS.map((campo) => [campo, 0]));
const doMes = (mes, ultimo = '31') => resumo(`${mes}-01`, `${mes}-${ultimo}`);

// Os outros fatos do financeiro, cada um pela sua rota.
async function coletar({ quantidade = 100, precoCentavos = 400, em } = {}) {
  if (em) relogio.agora = Date.parse(em);
  const corpo = { id: randomUUID(), pessoaId: ids.admin, fornecedorId: base.fornecedor, quantidade, haSegundos: 0, produtoUnidadeId: base.kg, ...(precoCentavos !== null && { precoCentavos }) };
  return (await certo(pessoas.admin.chamar('post', '/coleta/lancamentos', corpo), 201)).lancamento.id;
}
const pagarFornecedor = async (valorCentavos, pagoEm) =>
  (await certo(pessoas.admin.chamar('post', `/fornecedores/${base.fornecedor}/pagamentos`, { id: randomUUID(), valorCentavos, metodo: 'pix', pagoEm }), 201)).pagamento.id;
const estornarFornecedor = (id) => certo(pessoas.admin.chamar('post', `/fornecedores/${base.fornecedor}/pagamentos/${id}/estornar`, { motivo: 'Valor errado' }));
const anularColeta = (id) => certo(pessoas.admin.chamar('post', `/coleta/lancamentos/${id}/anular`, { motivo: 'Errado' }));

describe('a conta, sem contar em dobro', () => {
  test('1: a compra conta no resultado do dia da coleta, nos limites da meia-noite em São Paulo', async () => {
    await coletar({ quantidade: 1, precoCentavos: 100, em: '2026-11-01T02:59:59Z' }); // 31/10, 23:59:59
    await coletar({ quantidade: 1, precoCentavos: 1000, em: '2026-11-01T03:00:00Z' }); // 01/11, 00:00
    await coletar({ quantidade: 1, precoCentavos: 10000, em: '2026-12-01T02:59:59Z' }); // 30/11, 23:59:59
    await coletar({ quantidade: 1, precoCentavos: 100000, em: '2026-12-01T03:00:00Z' }); // 01/12, 00:00
    const compra = (valor) => ({ ...ZERO, compras: valor, resultado: -valor });
    expect(await doMes('2026-10')).toEqual(compra(100));
    expect(await doMes('2026-11', '30')).toEqual(compra(11000));
    expect(await resumo('2026-12-01', '2026-12-01')).toEqual(compra(100000));
  });

  test('1: sem preço não conta; pôr, trocar e anular depois mudam o dia da coleta, também em mês passado', async () => {
    const id = await coletar({ precoCentavos: null, em: '2026-10-10T12:00:00Z' });
    relogio.agora = SETE_HORAS;
    expect(await doMes('2026-10')).toEqual(ZERO);
    const por = (precoCentavos, vistoCentavos) => certo(pessoas.admin.chamar('post', '/compras/precos', { precos: [{ lancamentoId: id, precoCentavos, vistoCentavos }] }));
    await por(400);
    expect(await doMes('2026-10')).toMatchObject({ compras: 40000, resultado: -40000 });
    await por(500, 400);
    expect(await doMes('2026-10')).toMatchObject({ compras: 50000, resultado: -50000 });
    await anularColeta(id);
    expect([await doMes('2026-10'), await doMes('2026-12')]).toEqual([ZERO, ZERO]);
  });

  test('2: comprar em um mês e pagar em outro, com uma despesa à mão: nada conta duas vezes, e o estorno volta na data dele', async () => {
    await coletar({ em: '2026-10-10T12:00:00Z' });
    relogio.agora = Date.parse('2026-11-05T12:00:00Z');
    const pagamento = await pagarFornecedor(40000, '2026-11-05');
    relogio.agora = Date.parse('2026-11-06T12:00:00Z');
    await lancar(despesa({ data: '2026-11-06', pagoEm: '2026-11-06' }));
    const [outubro, novembro] = [{ ...ZERO, compras: 40000, resultado: -40000 }, { ...ZERO, despesas: 12000, resultado: -12000, saiu: 52000, movimento_caixa: -52000 }];
    expect([await doMes('2026-10'), await doMes('2026-11', '30'), await doMes('2026-12')]).toEqual([outubro, novembro, ZERO]);
    expect(await resumo('2026-10-01', '2026-12-31')).toEqual({ ...ZERO, compras: 40000, despesas: 12000, resultado: -52000, saiu: 52000, movimento_caixa: -52000 });
    // 30/11, 23:59:59 em São Paulo, e depois o segundo seguinte.
    relogio.agora = Date.parse('2026-12-01T02:59:59Z');
    const outro = await pagarFornecedor(700, '2026-11-30');
    await estornarFornecedor(outro);
    expect(await doMes('2026-11', '30')).toEqual({ ...novembro, entrou: 700, saiu: 52700 });
    relogio.agora += 1000;
    await estornarFornecedor(pagamento);
    expect(await doMes('2026-11', '30')).toEqual({ ...novembro, entrou: 700, saiu: 52700 });
    expect([await doMes('2026-10'), await doMes('2026-12')]).toEqual([outubro, { ...ZERO, entrou: 40000, movimento_caixa: 40000 }]);
  });

  test('1 e 3: despesa, receita e retirada, no mês delas e fora dele', async () => {
    await lancar(despesa({ valorCentavos: 1000, data: '2026-10-31' }));
    const paga = await lancar(despesa({ valorCentavos: 200, data: '2026-10-01' }));
    await lancar(receita({ valorCentavos: 30, data: '2026-10-31' }));
    await lancar(retirada({ valorCentavos: 4, data: '2026-10-31' }));
    const outubro = { ...ZERO, receitas_avulsas: 30, despesas: 1200, resultado: -1170, entrou: 30, saiu: 4, movimento_caixa: 26 };
    expect([await doMes('2026-10'), await doMes('2026-11', '30')]).toEqual([outubro, ZERO]);
    await certo(pagar(paga.id, { pagoEm: '2026-11-01' }));
    expect([await doMes('2026-10'), await doMes('2026-11', '30')]).toEqual([outubro, { ...ZERO, saiu: 200, movimento_caixa: -200 }]);
  });

  test('4: depois de 300 ações sorteadas, a função bate com outra conta feita sobre as linhas cruas, e `compras` com `fornecedores_resumo`', async () => {
    // Sorteio que se repete, para dar para refazer um erro.
    let semente = 20261231;
    const sortear = (n) => {
      semente = (semente * 1103515245 + 12345) % 2147483648;
      return Math.floor((semente / 2147483648) * n);
    };
    const umDe = (lista) => lista[sortear(lista.length)];
    const centavos = (texto) => BigInt(texto.replace('.', ''));
    const soma = (lista, valor) => lista.reduce((total, linha) => total + valor(linha), 0n);
    const vezes = (quantidade, preco) => (centavos(quantidade) * centavos(preco) + 500n) / 1000n;

    // A conta à parte: dias pelo relógio do Node, e centavos inteiros.
    async function aParte(inicio, fim) {
      const dentro = (dia) => dia !== null && dia >= inicio && dia <= fim;
      const noDia = (instante) => instante !== null && dentro(diaEmSaoPaulo(instante));
      const precos = new Map((await sql('select coleta_id, preco_unitario as p from coleta_precos where trocado_em is null')).map(({ coleta_id: id, p }) => [id, p]));
      const compras = (await sql('select id, quantidade as q, lancado_em, anulado_em from coletas')).filter((k) => !k.anulado_em && precos.has(k.id) && noDia(k.lancado_em));
      const lancados = (await sql('select tipo, valor, data, pago_em, anulado_em from lancamentos')).filter((l) => !l.anulado_em);
      const pedra = (await sql('select data, valor_pix as a, valor_dinheiro as b, valor_cartao as c, anulada_em from vendas_pedra')).filter((v) => !v.anulada_em && dentro(v.data));
      const itens = (await sql('select n.data_entrega as data, n.status, i.qtd_entregue as q, i.preco_unitario as p from notas n join pedidos p on p.nota_id = n.id join pedido_itens i on i.pedido_id = p.id')).filter((i) => i.status === 'entregue' && dentro(i.data));
      const recebidos = await sql('select valor, recebido_em, estornado_em from pagamentos');
      const fornecedor = await sql('select valor, pago_em, estornado_em from pagamentos_fornecedor');
      const valor = (l) => centavos(l.valor);
      const doTipo = (tipos, campo) => soma(lancados.filter((l) => tipos.includes(l.tipo) && dentro(l[campo])), valor);
      const notas = soma(itens, ({ q, p }) => vezes(q, p));
      const naPedra = soma(pedra, ({ a, b, c }) => centavos(a) + centavos(b) + centavos(c));
      const comprado = soma(compras, ({ id, q }) => vezes(q, precos.get(id)));
      const [avulsas, despesas] = [doTipo(['receita_avulsa'], 'data'), doTipo(['despesa'], 'data')];
      const entrou = soma(recebidos.filter((g) => noDia(g.recebido_em)), valor) + naPedra + doTipo(['receita_avulsa'], 'pago_em') + soma(fornecedor.filter((g) => noDia(g.estornado_em)), valor);
      const saiu = doTipo(['despesa', 'retirada'], 'pago_em') + soma(recebidos.filter((g) => noDia(g.estornado_em)), valor) + soma(fornecedor.filter((g) => dentro(g.pago_em)), valor);
      const conta = [notas, naPedra, avulsas, comprado, despesas, notas + naPedra + avulsas - comprado - despesas, entrou, saiu, entrou - saiu];
      return Object.fromEntries(CAMPOS.map((campo, i) => [campo, Number(conta[i])]));
    }
    const PERIODOS = [['2026-10-01', '2026-10-31'], ['2026-11-01', '2026-11-30'], ['2026-12-01', '2026-12-31'], ['2026-11-10', '2026-11-10'], ['2000-01-01', '2100-01-01']];
    async function conferir() {
      for (const [inicio, fim] of PERIODOS) expect([inicio, await resumo(inicio, fim)]).toEqual([inicio, await aParte(inicio, fim)]);
      const [{ comprado }] = await sql('select sum(comprado) as comprado from fornecedores_resumo');
      expect((await resumo('2000-01-01', '2100-01-01')).compras).toBe(emCentavos(comprado));
    }

    const feitos = { coletas: [], pagos: [], lancados: [], vendas: [], recebidos: [] };
    const algumDia = () => somarDias('2026-10-01', sortear(89));
    const haDias = (maximo) => somarDias(diaEmSaoPaulo(relogio.agora), -sortear(maximo));
    const acoes = {
      coletar: async () => feitos.coletas.push(await coletar({ quantidade: (1 + sortear(5000)) / 1000, precoCentavos: sortear(4) ? sortear(10000) : null })),
      anularColeta: async () => feitos.coletas.length > 0 && anularColeta(umDe(feitos.coletas)),
      pagarFornecedor: async () => feitos.pagos.push(await pagarFornecedor(1 + sortear(50000), haDias(20))),
      estornarFornecedor: async () => feitos.pagos.length > 0 && estornarFornecedor(umDe(feitos.pagos)),
      async lancar() {
        const data = haDias(30);
        const corpo = umDe([() => despesa({ data }), () => despesa({ data, pagoEm: haDias(30) }), () => receita({ data }), () => retirada({ data })])();
        feitos.lancados.push((await lancar({ ...corpo, valorCentavos: 1 + sortear(90000) })).id);
      },
      // Só despesa a pagar e ainda valendo muda: as outras são recusadas ou repetidas.
      pagar: async () => feitos.lancados.length > 0 && pagar(umDe(feitos.lancados), { pagoEm: diaEmSaoPaulo(relogio.agora) }),
      anular: async () => feitos.lancados.length > 0 && certo(anular(umDe(feitos.lancados))),
      async vender() {
        const corpo = { id: randomUUID(), pessoaId: ids.admin, haSegundos: 0, pixCentavos: sortear(5000), dinheiroCentavos: 1 + sortear(5000) };
        await certo(pessoas.admin.chamar('post', '/vendas-pedra', corpo), 201);
        feitos.vendas.push(corpo.id);
      },
      anularVenda: async () => feitos.vendas.length > 0 && certo(pessoas.admin.chamar('post', `/vendas-pedra/${umDe(feitos.vendas)}/anular`, { motivo: 'Errado' })),
      // Nota, recebimento e estorno do cliente direto no banco: aqui só importa a conta.
      async nota() {
        const entregue = sortear(3) > 0;
        const [{ id }] = await sql(
          `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_por, entregue_em, repetida_no_dia)
           values ($1, $2, $3, $4, $5, $6, true) returning id`,
          [base.cliente, base.endereco, algumDia(), entregue ? 'entregue' : 'em_rota', entregue ? ids.admin : null, entregue ? new Date(relogio.agora) : null]
        );
        await sql(
          `with p as (insert into pedidos (nota_id, criado_por) values ($1, $2) returning id)
           insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, situacao, qtd_pedida, qtd_entregue, preco_unitario) select id, $3, 'Tomate', 'Kg', 'ok', $4, $4, $5 from p`,
          [id, ids.cliente, base.kg, (1 + sortear(9000)) / 1000, (sortear(10000) / 100).toFixed(2)]
        );
      },
      async receber() {
        const id = randomUUID();
        await sql("insert into pagamentos (id, cliente_id, valor, metodo, recebido_por, recebido_em) values ($1, $2, $3, 'pix', $4, $5)", [id, base.cliente, ((1 + sortear(50000)) / 100).toFixed(2), ids.admin, new Date(relogio.agora)]);
        feitos.recebidos.push(id);
      },
      estornar: async () =>
        feitos.recebidos.length > 0 &&
        sql("update pagamentos set estornado_por = $2, estornado_em = $3, motivo_estorno = 'erro' where id = $1 and estornado_em is null", [umDe(feitos.recebidos), ids.admin, new Date(relogio.agora)]),
    };
    const nomes = Object.keys(acoes);
    const contagem = Object.fromEntries(nomes.map((nome) => [nome, 0]));
    // De outubro a dezembro, em horas que caem dos dois lados da meia-noite.
    relogio.agora = Date.parse('2026-10-01T03:00:00Z');
    for (let i = 1; i <= 300; i += 1) {
      const qual = umDe([...nomes, 'coletar', 'lancar', 'lancar', 'pagar']);
      contagem[qual] += 1;
      await acoes[qual]();
      if (i % 30 === 0) await conferir();
      // As sessões valem 30 dias sem uso: o relógio anda aos poucos.
      const proximo = sortear(16) * 60 * 60 * 1000;
      if (relogio.agora + proximo < SETE_HORAS) relogio.agora += proximo;
    }
    expect(diaEmSaoPaulo(relogio.agora) > '2026-12-01').toBe(true);
    for (const nome of nomes) expect([nome, contagem[nome] > 5]).toEqual([nome, true]);
    expect(Object.values(await resumo('2000-01-01', '2100-01-01')).filter((valor) => valor === 0)).toEqual([]);
  }, 60_000);
});

describe('lançar', () => {
  test('despesa a pagar, despesa paga, outra receita e retirada: o que volta e o que fica gravado', async () => {
    const aPagar = await lancar(despesa({ descricao: '  Diesel   do caminhão ', pagoEm: '', metodo: '', socioId: '' }));
    expect(aPagar).toEqual({
      id: aPagar.id, tipo: 'despesa', categoria: 'Combustível', descricao: 'Diesel do caminhão', valorCentavos: 12000, data: HOJE, pagoEm: null, metodo: null, socio: null,
      temComprovante: false, criadoPor: 'Tio', criadoEm: new Date(relogio.agora).toISOString(), pagoPor: null, anulacao: null,
    });
    expect(await lancar(despesa({ data: '2026-11-30', pagoEm: '2026-12-02', metodo: 'cartao' }))).toMatchObject({ data: '2026-11-30', pagoEm: '2026-12-02', metodo: 'cartao', pagoPor: null, descricao: null });
    expect(await lancar(receita({ data: '2026-12-01', metodo: 'dinheiro' }))).toMatchObject({ tipo: 'receita_avulsa', data: '2026-12-01', pagoEm: '2026-12-01', metodo: 'dinheiro', socio: null });
    expect(await lancar(retirada({ valorCentavos: 99_999_999 }), 'tia')).toMatchObject({ tipo: 'retirada', pagoEm: HOJE, metodo: null, socio: 'Tia', criadoPor: 'Tia', valorCentavos: 99_999_999 });
    expect((await gravados()).map((l) => [l.criado_por, l.pago_por, l.socio_id])).toEqual([[ids.admin, null, null], [ids.admin, null, null], [ids.admin, null, null], [ids.tia, null, ids.tia]]);
  });

  test('6: valor, data, categoria, forma e sócio errados são recusados, e nada é gravado', async () => {
    const { id: desativada } = (await sql("insert into categorias_financeiras (nome, tipo, ativo) values ('Velha', 'despesa', false) returning id"))[0];
    for (const [corpo, code, field] of [
      [despesa({ valorCentavos: 0 }), 'VALOR_INVALIDO', 'valorCentavos'], [despesa({ valorCentavos: -1 }), 'VALOR_INVALIDO', 'valorCentavos'], [despesa({ valorCentavos: 100_000_000 }), 'VALOR_INVALIDO', 'valorCentavos'],
      [despesa({ valorCentavos: 1.5 }), 'CAMPO_INVALIDO', 'valorCentavos'], [despesa({ valorCentavos: '100' }), 'CAMPO_INVALIDO', 'valorCentavos'], [despesa({ valorCentavos: undefined }), 'CAMPO_OBRIGATORIO', 'valorCentavos'],
      [despesa({ tipo: 'outra' }), 'TIPO_INVALIDO', 'tipo'], [despesa({ tipo: '' }), 'CAMPO_OBRIGATORIO', 'tipo'],
      [despesa({ data: '2026-12-29' }), 'DATA_INVALIDA', 'data'], [despesa({ data: '2026-02-30' }), 'CAMPO_INVALIDO', 'data'], [despesa({ data: '0000-01-01' }), 'CAMPO_INVALIDO', 'data'],
      [despesa({ pagoEm: '2026-12-29' }), 'DATA_INVALIDA', 'pagoEm'], [despesa({ pagoEm: 'ontem' }), 'CAMPO_INVALIDO', 'pagoEm'],
      [despesa({ pagoEm: HOJE, metodo: 'cheque' }), 'METODO_INVALIDO', 'metodo'], [despesa({ metodo: 'pix' }), 'CAMPO_INVALIDO', 'metodo'],
      [despesa({ categoriaId: categorias['Outras receitas'] }), 'CATEGORIA_INVALIDA', 'categoriaId'], [despesa({ categoriaId: desativada }), 'CATEGORIA_INVALIDA', 'categoriaId'],
      [despesa({ categoriaId: randomUUID() }), 'CATEGORIA_INVALIDA', 'categoriaId'], [despesa({ categoriaId: 'x' }), 'CATEGORIA_INVALIDA', 'categoriaId'],
      [despesa({ socioId: ids.tia }), 'CAMPO_INVALIDO', 'socioId'], [receita({ socioId: ids.tia }), 'CAMPO_INVALIDO', 'socioId'],
      [receita({ pagoEm: HOJE }), 'CAMPO_INVALIDO', 'pagoEm'], [retirada({ pagoEm: HOJE }), 'CAMPO_INVALIDO', 'pagoEm'],
      ...[undefined, '', 'x', randomUUID(), ids.ana, ids.cliente].map((socioId) => [retirada({ socioId }), 'SOCIO_INVALIDO', 'socioId']),
      [despesa({ descricao: 'a'.repeat(201) }), 'TEXTO_LONGO', 'descricao'], [despesa({ id: 'x' }), 'CAMPO_INVALIDO', 'id'], [despesa({ criadoPor: ids.tia }), 'CAMPO_DESCONHECIDO', undefined],
    ]) {
      expect([corpo, ...erroDe(await enviar(corpo))]).toEqual([corpo, 400, code, field]);
    }
    await sql("update perfis set ativo = false where nome = 'Tia'");
    expect(erroDe(await enviar(retirada()))).toEqual([400, 'SOCIO_INVALIDO', 'socioId']);
    expect(await gravados()).toEqual([]);
    await sql('delete from categorias_financeiras where id = $1', [desativada]);
  });

  test('5: o mesmo id dez vezes ao mesmo tempo grava uma linha; reenviar devolve o gravado, antes das regras, também anulado', async () => {
    const corpo = despesa();
    const respostas = await Promise.all(Array.from({ length: 10 }, () => enviar(corpo)));
    expect(respostas.map(({ status }) => status).sort()).toEqual([...Array(9).fill(200), 201]);
    expect(respostas.filter(({ body }) => body.data.repetido)).toHaveLength(9);
    const { lancamento } = respostas[0].body.data;
    for (const { body } of respostas) expect(body.data.lancamento).toEqual(lancamento);
    for (const mudou of [{ valorCentavos: 0 }, { data: '2030-01-01' }, { tipo: 'x' }, { id: corpo.id.toUpperCase() }]) expect(await certo(enviar({ ...corpo, ...mudou }))).toEqual({ lancamento, repetido: true });
    expect(erroDe(await enviar(corpo, 'tia'))).toEqual([409, 'ID_JA_USADO', undefined]);
    expect(await gravados()).toHaveLength(1);
    await certo(anular(corpo.id));
    expect(await certo(enviar(corpo))).toMatchObject({ repetido: true, lancamento: { anulacao: { motivo: 'Valor errado' } } });
    for (let i = 0; i < 10; i += 1) {
      const juntos = despesa();
      expect((await Promise.all([enviar(juntos), enviar(juntos, 'tia')])).map(codigo).sort()).toEqual(['ID_JA_USADO', 'ok']);
    }
  });

  test('à meia-noite, o dia é o de São Paulo', async () => {
    relogio.agora = Date.parse('2026-12-29T02:59:59Z');
    expect(codigo(await enviar(despesa({ data: '2026-12-29' })))).toBe('DATA_INVALIDA');
    relogio.agora += 1000;
    await certo(enviar(despesa({ data: '2026-12-29' })), 201);
  });
});

describe('pagar e anular', () => {
  test('pagar guarda quem marcou; repetir não troca a data nem a forma; só despesa valendo', async () => {
    const { id } = await lancar(despesa({ data: '2026-12-01' }));
    for (const [dados, code, field] of [
      [{ pagoEm: '2026-12-29' }, 'DATA_INVALIDA', 'pagoEm'], [{ pagoEm: '2026-13-01' }, 'CAMPO_INVALIDO', 'pagoEm'], [{ pagoEm: '' }, 'CAMPO_OBRIGATORIO', 'pagoEm'], [{ metodo: 'cheque' }, 'METODO_INVALIDO', 'metodo'],
    ]) {
      expect([dados, ...erroDe(await pagar(id, dados))]).toEqual([dados, 400, code, field]);
    }
    const { lancamento, repetido } = await certo(pagar(id, { pagoEm: '2026-12-20', metodo: 'pix' }, 'tia'));
    expect([repetido, lancamento]).toMatchObject([false, { data: '2026-12-01', pagoEm: '2026-12-20', metodo: 'pix', criadoPor: 'Tio', pagoPor: 'Tia' }]);
    expect(await certo(pagar(id, { metodo: 'dinheiro' }))).toEqual({ lancamento, repetido: true });
    for (const corpo of [receita(), retirada()]) expect(erroDe(await pagar((await lancar(corpo)).id))).toEqual([409, 'SO_DESPESA', undefined]);
    const anulada = await lancar(despesa());
    await certo(anular(anulada.id));
    expect(erroDe(await pagar(anulada.id))).toEqual([409, 'LANCAMENTO_ANULADO', undefined]);
    for (const errado of ['x', randomUUID()]) expect(erroDe(await pagar(errado))).toEqual([404, 'LANCAMENTO_NAO_ENCONTRADO', undefined]);
  });

  test('5: dez "pagar" ao mesmo tempo: vale o primeiro, e todos recebem o mesmo', async () => {
    const { id } = await lancar(despesa({ data: '2026-12-01' }));
    const respostas = await Promise.all(Array.from({ length: 10 }, (_, i) => certo(pagar(id, { pagoEm: somarDias('2026-12-01', i) }, i % 2 ? 'tia' : 'admin'))));
    expect(respostas.filter(({ repetido }) => !repetido)).toHaveLength(1);
    for (const { lancamento } of respostas) expect(lancamento).toEqual(respostas[0].lancamento);
  });

  test('7: anular exige motivo, vale o primeiro, sai do resultado e do caixa, e continua na lista', async () => {
    const { id } = await lancar(despesa({ pagoEm: HOJE }));
    for (const [motivo, code] of [['', 'CAMPO_OBRIGATORIO'], ['  ', 'CAMPO_OBRIGATORIO'], [undefined, 'CAMPO_OBRIGATORIO'], ['a'.repeat(201), 'TEXTO_LONGO']]) {
      expect(erroDe(await chamar('admin', 'post', `/lancamentos/${id}/anular`, { motivo }))).toEqual([400, code, 'motivo']);
    }
    for (const errado of ['x', randomUUID()]) expect(erroDe(await anular(errado))).toEqual([404, 'LANCAMENTO_NAO_ENCONTRADO', undefined]);
    expect(await doMes('2026-12')).toEqual({ ...ZERO, despesas: 12000, resultado: -12000, saiu: 12000, movimento_caixa: -12000 });
    const [a, b] = await Promise.all([certo(anular(id, 'Um')), certo(anular(id, 'Dois', 'tia'))]);
    expect(a).toEqual(b);
    relogio.agora += 60_000;
    expect(await certo(anular(id, 'Três'))).toEqual(a);
    expect([['Tio', 'Um'], ['Tia', 'Dois']]).toContainEqual([a.lancamento.anulacao.por, a.lancamento.anulacao.motivo]);
    expect(await doMes('2026-12')).toEqual(ZERO);
    expect((await listar()).lancamentos).toEqual([a.lancamento]);
  });

  test('pagar e anular ao mesmo tempo, 50 vezes: a anulação sempre vale, e nada trava', async () => {
    for (let i = 0; i < 50; i += 1) {
      const { id } = await lancar(despesa());
      const [paga, anulada] = await Promise.all([pagar(id), anular(id, 'Errado', 'tia')]);
      expect(codigo(anulada)).toBe('ok');
      const { lancamento } = await certo(chamar('admin', 'get', `/lancamentos/${id}`));
      expect([lancamento.anulacao.motivo, lancamento.pagoEm !== null]).toEqual(['Errado', codigo(paga) === 'ok']);
      if (codigo(paga) !== 'ok') expect(codigo(paga)).toBe('LANCAMENTO_ANULADO');
    }
    expect(await doMes('2026-12')).toEqual(ZERO);
  });
});

describe('ver', () => {
  test('a lista é do mês em que aconteceu, da mais nova para a mais antiga; os meses são os que têm algo, e o de hoje', async () => {
    expect(await listar()).toEqual({ hoje: HOJE, mes: '2026-12', meses: ['2026-12'], lancamentos: [] });
    const novembro = await lancar(despesa({ data: '2026-11-30', pagoEm: HOJE }));
    const primeiro = await lancar(despesa({ data: '2026-12-01' }));
    const [antes, depois] = [await lancar(receita()), await lancar(retirada())];
    await lancar(despesa({ data: '2025-02-10' }));
    expect(await listar()).toEqual({ hoje: HOJE, mes: '2026-12', meses: ['2026-12', '2026-11', '2025-02'], lancamentos: [depois, antes, primeiro] });
    expect((await listar('2026-11')).lancamentos).toEqual([novembro]);
    expect((await listar('2026-06')).lancamentos).toEqual([]);
    expect(await certo(chamar('tia', 'get', `/lancamentos/${novembro.id}`))).toEqual({ hoje: HOJE, lancamento: novembro });
    for (const mes of ['', '2026', '2026-13', '0000-01', 'x']) expect([mes, ...erroDe(await chamar('admin', 'get', `/lancamentos?mes=${mes}`))]).toEqual([mes, 400, 'CAMPO_INVALIDO', 'mes']);
    for (const errado of ['x', randomUUID()]) expect(erroDe(await chamar('admin', 'get', `/lancamentos/${errado}`))).toEqual([404, 'LANCAMENTO_NAO_ENCONTRADO', undefined]);
  });

  test('as opções trazem as categorias ativas e os admins ativos; quem é desativado depois continua na retirada antiga', async () => {
    const { id } = await lancar(retirada());
    const opcoes = await certo(chamar('admin', 'get', '/opcoes'));
    expect(opcoes).toEqual({ hoje: HOJE, categorias: expect.any(Array), socios: [{ id: ids.tia, nome: 'Tia' }, { id: ids.admin, nome: 'Tio' }] });
    expect(opcoes.categorias).toHaveLength(9);
    expect(opcoes.categorias).toContainEqual({ id: categorias.Combustível, nome: 'Combustível', tipo: 'despesa' });
    await sql("update perfis set ativo = false where nome = 'Tia'");
    expect((await certo(chamar('admin', 'get', '/opcoes'))).socios).toEqual([{ id: ids.admin, nome: 'Tio' }]);
    expect((await certo(chamar('admin', 'get', `/lancamentos/${id}`))).lancamento.socio).toBe('Tia');
  });

  test('8: 401 sem login, 403 para funcionário e cliente em todas as rotas, e zero linhas no banco e na função', async () => {
    const { id } = await lancar(despesa());
    const antes = await gravados();
    const rotas = [['get', '/opcoes'], ['get', '/lancamentos'], ['get', `/lancamentos/${id}`], ['post', '/lancamentos', despesa()], ['post', `/lancamentos/${id}/pagar`, { pagoEm: HOJE }], ['post', `/lancamentos/${id}/anular`, { motivo: 'x' }]];
    for (const [quem, status] of [['ninguem', 401], ['cliente', 403], ['ana', 403]]) {
      for (const [metodo, url, corpo] of rotas) expect([quem, metodo, url, (await chamar(quem, metodo, url, corpo)).status]).toEqual([quem, metodo, url, status]);
    }
    expect(await gravados()).toEqual(antes);
    for (const [fonte, doAdmin] of [['lancamentos', 1], ['categorias_financeiras', 9], ["resumo_financeiro('2000-01-01', '2100-01-01')", 1]]) {
      const linhas = (quem) => lerComo(banco.pool, ids[quem], async (db) => (await db.query(`select * from ${fonte}`)).rowCount);
      expect([fonte, await linhas('admin'), await linhas('ana'), await linhas('cliente')]).toEqual([fonte, doAdmin, 0, 0]);
    }
  });
});
