// Resumo, a receber e a pagar (etapa 4.2) pela API, com banco de verdade. Os números são os critérios de aceite do plano.
const { randomUUID } = require('crypto');
const { centavos, montar, noPeriodo, somaDe, sortearAcoes, vezes } = require('../../tests/financeiroApoio');
const { diaEmSaoPaulo } = require('../lib/datas');
const { lerComo } = require('../config/transacao');
const { verResumo } = require('./financeiroService');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const SETE_HORAS = Date.parse('2026-12-28T10:00:00Z');
const HOJE = '2026-12-28';
const relogio = { agora: SETE_HORAS };
let f;
beforeAll(async () => {
  f = await montar(relogio);
});
afterAll(() => f?.desligar());
beforeEach(async () => {
  relogio.agora = SETE_HORAS;
  await f.limpar();
});

const em = (instante) => { relogio.agora = Date.parse(instante); };
const kg = (q, p) => ({ v: 'Tomate Kg', q, p });
const resumo = (consulta = '') => f.ver(`/resumo${consulta}`);
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const LINHAS = ['notasCentavos', 'pedraCentavos', 'receitasCentavos', 'comprasCentavos', 'despesasCentavos', 'resultadoCentavos', 'entrouCentavos', 'saiuCentavos', 'movimentoCentavos'];
const ZERO = Object.fromEntries(LINHAS.map((linha) => [linha, 0]));

// A mesma tela, refeita com as linhas cruas e centavos inteiros, sem visão nem função do banco.
function aParte({ itens, pagamentos, aplicacoes, vendas, lancamentos, coletas, precos, pagosFornecedor }, periodo) {
  const { dentro, noDia } = noPeriodo(periodo);
  const valor = (linha) => centavos(linha.valor);
  const lancados = lancamentos.filter((l) => !l.anulado_em);
  const doTipo = (tipos, campo) => somaDe(lancados.filter((l) => tipos.includes(l.tipo) && dentro(l[campo])), valor);
  const entregues = itens.filter((i) => i.nota === 'entregue' && i.pedido === 'enviado');
  const precoDe = new Map(precos.filter((p) => !p.trocado_em).map((p) => [p.coleta_id, p.preco_unitario]));
  const colhidos = coletas.filter((k) => !k.anulado_em && k.fornecedor_id);
  const comprado = (lista) => somaDe(lista.filter((k) => precoDe.has(k.id)), (k) => vezes(k.quantidade, precoDe.get(k.id)));
  const notas = somaDe(entregues.filter((i) => dentro(i.data)), (i) => vezes(i.qtd_entregue, i.preco_unitario));
  const pedra = somaDe(vendas.filter((v) => !v.anulada_em && dentro(v.data)), (v) => centavos(v.valor_pix) + centavos(v.valor_dinheiro) + centavos(v.valor_cartao));
  const [receitas, despesas, compras] = [doTipo(['receita_avulsa'], 'data'), doTipo(['despesa'], 'data'), comprado(colhidos.filter((k) => noDia(k.lancado_em)))];
  const entrou = somaDe(pagamentos.filter((p) => noDia(p.recebido_em)), valor) + pedra + doTipo(['receita_avulsa'], 'pago_em') + somaDe(pagosFornecedor.filter((p) => noDia(p.estornado_em)), valor);
  const saiu = doTipo(['despesa', 'retirada'], 'pago_em') + somaDe(pagamentos.filter((p) => noDia(p.estornado_em)), valor) + somaDe(pagosFornecedor.filter((p) => dentro(p.pago_em)), valor);
  const conta = [notas, pedra, receitas, compras, despesas, notas + pedra + receitas - compras - despesas, entrou, saiu, entrou - saiu];

  const ativas = aplicacoes.filter((a) => !a.desfeita_em);
  const saldos = [...new Set(entregues.map((i) => i.nota_id))].map(
    (id) => somaDe(entregues.filter((i) => i.nota_id === id), (i) => vezes(i.qtd_entregue, i.preco_unitario)) - somaDe(ativas.filter((a) => a.nota_id === id), (a) => centavos(a.valor_aplicado))
  );
  const credito = somaDe(pagamentos.filter((p) => !p.estornado_em), valor) - somaDe(ativas, (a) => centavos(a.valor_aplicado));
  const falta = Object.values(f.fornecedores).map(
    (id) => comprado(colhidos.filter((k) => k.fornecedor_id === id)) - somaDe(pagosFornecedor.filter((p) => p.fornecedor_id === id && !p.estornado_em), valor)
  );
  const positivos = (lista) => somaDe(lista.filter((n) => n > 0n), (n) => n);
  const retirou = (id) => Number(somaDe(lancados.filter((l) => l.tipo === 'retirada' && l.socio_id === id && dentro(l.pago_em)), valor));
  return {
    numeros: Object.fromEntries(LINHAS.map((linha, i) => [linha, Number(conta[i])])),
    semDespesa: !lancados.some((l) => l.tipo === 'despesa' && dentro(l.data)),
    comprasSemPreco: colhidos.filter((k) => !precoDe.has(k.id) && noDia(k.lancado_em)).length,
    retiradas: [['tia', 'Tia'], ['admin', 'Tio']].map(([quem, nome]) => ({ id: f.ids[quem], nome, valorCentavos: retirou(f.ids[quem]) })).filter(({ valorCentavos }) => valorCentavos > 0),
    aReceberCentavos: Number(positivos(saldos)),
    creditoCentavos: Number(credito),
    aPagarCentavos: Number(positivos(falta) + somaDe(lancados.filter((l) => l.tipo === 'despesa' && !l.pago_em), valor)),
  };
}

describe('resumo', () => {
  test('sem nada: tudo zero, com o aviso de despesa, o mês de hoje e o anterior inteiro', async () => {
    expect(await resumo()).toEqual({
      hoje: HOJE, atual: { inicio: '2026-12-01', fim: '2026-12-31', ...ZERO }, anterior: { inicio: '2026-11-01', fim: '2026-11-30', ...ZERO },
      semDespesa: true, comprasSemPreco: 0, retiradas: [], aReceberCentavos: 0, aPagarCentavos: 0,
    });
    expect((await resumo('?periodo=semana')).anterior).toMatchObject({ inicio: '2026-12-21', fim: '2026-12-27' });
  });

  test('1: cada fato na sua linha, no período e no anterior, com os valores contados à mão', async () => {
    em('2026-11-15T12:00:00Z');
    await f.nota({ dia: '2026-11-30', itens: [kg(1, 70000)] });
    await f.coletar(2, 5000);
    em('2026-12-10T12:00:00Z');
    const nota = await f.nota({ dia: '2026-12-01', itens: [kg(2, 100000), { ...kg(9, 99999), cancelado: true }] });
    await f.nota({ dia: '2026-12-31', itens: [kg(1, 50000)] });
    await f.nota({ dia: '2026-12-10', status: 'em_rota', itens: [kg(1, 33333)] });
    await f.nota({ dia: '2026-12-10', status: 'cancelada', itens: [kg(1, 44444)] });
    await f.receber('ana', [nota], 260000);
    await f.vender('rui', { pixCentavos: 3000, cartaoCentavos: 2000 });
    await f.coletar(10, 4000);
    await f.coletar(3);
    await f.pagarFornecedor(15000);
    await f.lancar('despesa', 6000);
    await f.lancar('despesa', 700, { pagoEm: '2026-12-10' });
    await f.lancar('receita_avulsa', 900);
    await f.lancar('retirada', 1100);
    await f.lancar('retirada', 1300, { socioId: f.ids.admin });
    expect(await resumo('?mes=2026-12')).toEqual({
      hoje: '2026-12-10',
      atual: {
        inicio: '2026-12-01', fim: '2026-12-31', notasCentavos: 250000, pedraCentavos: 5000, receitasCentavos: 900, comprasCentavos: 40000, despesasCentavos: 6700, resultadoCentavos: 209200,
        entrouCentavos: 265900, saiuCentavos: 18100, movimentoCentavos: 247800,
      },
      anterior: { inicio: '2026-11-01', fim: '2026-11-30', ...ZERO, notasCentavos: 70000, comprasCentavos: 10000, resultadoCentavos: 60000 },
      semDespesa: false, comprasSemPreco: 1, retiradas: [{ id: f.ids.tia, nome: 'Tia', valorCentavos: 1100 }, { id: f.ids.admin, nome: 'Tio', valorCentavos: 1300 }],
      // O crédito de 600,00 não desconta: 700,00 de novembro e 500,00 do dia 31. A pagar: 500,00 menos 150,00 ao João, e 60,00.
      aReceberCentavos: 120000, aPagarCentavos: 41000,
    });
  });

  test('1 a 5: depois de 300 ações sorteadas, as três rotas batem com a conta feita sobre as linhas cruas', async () => {
    em('2026-10-01T03:00:00Z');
    const PERIODOS = [['?mes=2026-10', ['2026-10-01', '2026-10-31']], ['?mes=2026-11', ['2026-11-01', '2026-11-30']], ['?inicio=2026-10-20&fim=2026-11-05', ['2026-10-20', '2026-11-05']]];
    async function conferir() {
      const cruas = await f.linhasCruas();
      const [aReceber, aPagar] = [await f.ver('/a-receber'), await f.ver('/a-pagar')];
      for (const [consulta, periodo] of PERIODOS) {
        if (periodo[0] > diaEmSaoPaulo(relogio.agora)) continue;
        const { hoje, atual, anterior, ...resto } = await resumo(consulta);
        const { numeros, creditoCentavos, ...esperado } = aParte(cruas, periodo);
        expect([hoje, atual, resto]).toEqual([diaEmSaoPaulo(relogio.agora), { inicio: periodo[0], fim: periodo[1], ...numeros }, esperado]);
        expect(anterior).toEqual({ inicio: anterior.inicio, fim: anterior.fim, ...aParte(cruas, [anterior.inicio, anterior.fim]).numeros });
        expect([atual.resultadoCentavos, atual.movimentoCentavos]).toEqual([
          atual.notasCentavos + atual.pedraCentavos + atual.receitasCentavos - atual.comprasCentavos - atual.despesasCentavos, atual.entrouCentavos - atual.saiuCentavos,
        ]);
        expect([aReceber.totalCentavos, aReceber.creditoCentavos, aPagar.totalCentavos]).toEqual([resto.aReceberCentavos, creditoCentavos, resto.aPagarCentavos]);
      }
      expect(aReceber.clientes.flatMap(({ notas }) => notas).reduce((soma, nota) => soma + nota.saldoCentavos, 0)).toBe(aReceber.totalCentavos);
      // A tela Receber, da 2.2, mostra o mesmo.
      const { clientes } = await f.certo(f.chamar('admin', 'get', '/receber'));
      expect(clientes.reduce((soma, c) => soma + c.saldoCentavos, 0)).toBe(aReceber.totalCentavos);
      expect(clientes.reduce((soma, c) => soma + c.creditoCentavos, 0)).toBe(aReceber.creditoCentavos);
    }
    await sortearAcoes(f, relogio, SETE_HORAS, conferir);
    expect(relogio.agora > Date.parse('2026-12-01T00:00:00Z')).toBe(true);
    const { atual } = await resumo('?inicio=2026-01-01&fim=2026-12-31');
    expect(LINHAS.filter((linha) => atual[linha] === 0)).toEqual([]);
    expect((await f.ver('/a-receber')).creditoCentavos).toBeGreaterThan(0);
  }, 120_000);

  test('2: às 23:59 e às 00:01 em São Paulo, hoje é outro dia', async () => {
    em('2027-01-01T02:59:00Z');
    await f.vender('ana', { pixCentavos: 100 });
    expect(await resumo('?periodo=hoje')).toMatchObject({ hoje: '2026-12-31', atual: { inicio: '2026-12-31', fim: '2026-12-31', pedraCentavos: 100 }, anterior: { fim: '2026-12-30', pedraCentavos: 0 } });
    em('2027-01-01T03:01:00Z');
    await f.vender('ana', { pixCentavos: 7 });
    expect(await resumo('?periodo=hoje')).toMatchObject({ hoje: '2027-01-01', atual: { inicio: '2027-01-01', pedraCentavos: 7 }, anterior: { inicio: '2026-12-31', pedraCentavos: 100 } });
    expect(await resumo()).toMatchObject({ atual: { inicio: '2027-01-01', fim: '2027-01-31', pedraCentavos: 7 }, anterior: { inicio: '2026-12-01', pedraCentavos: 100 } });
  });

  test('3: período errado é recusado, sem erro 500', async () => {
    for (const [consulta, code, field] of [
      ['?periodo=ano', 'CAMPO_INVALIDO', 'periodo'], ['?periodo=hoje&mes=2026-12', 'CAMPO_INVALIDO', 'mes'], ['?inicio=2026-12-01', 'CAMPO_INVALIDO', 'fim'], ['?fim=2026-12-01', 'CAMPO_INVALIDO', 'inicio'],
      ['?inicio=2026-12-02&fim=2026-12-01', 'CAMPO_INVALIDO', 'fim'], ['?mes=2026-13', 'CAMPO_INVALIDO', 'mes'], ['?mes=0001-01', 'CAMPO_INVALIDO', 'mes'], ['?mes=2027-01', 'DATA_INVALIDA', 'mes'],
      ['?inicio=2026-12-29&fim=2026-12-29', 'DATA_INVALIDA', 'inicio'], ['?inicio=2024-01-01&fim=2025-01-01', 'PERIODO_LONGO', 'fim'], ['?mes=2026-12&mes=2026-11', 'CAMPO_INVALIDO', 'mes'], ['?dia=1', 'CAMPO_DESCONHECIDO', undefined],
    ]) {
      expect([consulta, ...erroDe(await f.chamar('admin', 'get', `/financeiro/resumo${consulta}`))]).toEqual([consulta, 400, code, field]);
    }
    expect((await resumo('?mes=0001-02')).atual).toMatchObject({ inicio: '0001-02-01', fim: '0001-02-28', ...ZERO });
    expect((await resumo('?inicio=2025-12-28&fim=2026-12-28')).anterior).toMatchObject({ inicio: '2024-12-27', fim: '2025-12-27' });
  });

  test('6 e 7: pagar a despesa só mexe no caixa; o estorno conta no mês dele; a venda anulada sai dos dois', async () => {
    em('2026-11-20T12:00:00Z');
    const { id } = await f.lancar('despesa', 5000);
    const nota = await f.nota({ dia: '2026-11-20', itens: [kg(1, 8000)] });
    const pagamento = await f.receber('ana', [nota], 8000);
    const venda = await f.vender('ana', { pixCentavos: 300 });
    relogio.agora = SETE_HORAS;
    const antes = await resumo();
    expect([antes.anterior, antes.aPagarCentavos, antes.aReceberCentavos]).toMatchObject([{ resultadoCentavos: 3300, entrouCentavos: 8300, saiuCentavos: 0 }, 5000, 0]);
    await f.pagarDespesa(id, '2026-12-05');
    await f.estornar(pagamento);
    await f.anularVenda(venda);
    const { atual, anterior, aPagarCentavos, aReceberCentavos } = await resumo();
    expect([aPagarCentavos, aReceberCentavos]).toEqual([0, 8000]);
    expect(anterior).toMatchObject({ pedraCentavos: 0, despesasCentavos: 5000, resultadoCentavos: 3000, entrouCentavos: 8000, saiuCentavos: 0 });
    expect(atual).toMatchObject({ resultadoCentavos: 0, entrouCentavos: 0, saiuCentavos: 13000, movimentoCentavos: -13000 });
    expect(await resumo('?inicio=2026-12-05&fim=2026-12-05')).toMatchObject({ atual: { saiuCentavos: 5000 } });
  });

  test('8: a compra da coleta não desliga o aviso de despesa; a anulada também não; o de preço conta só o período', async () => {
    em('2026-11-30T12:00:00Z');
    await f.coletar(1);
    relogio.agora = SETE_HORAS;
    await f.coletar(1, 100);
    const { id } = await f.lancar('despesa', 100);
    expect(await resumo()).toMatchObject({ semDespesa: false, comprasSemPreco: 0 });
    await f.anularLancamento(id);
    const semPreco = await f.coletar(1);
    expect(await resumo()).toMatchObject({ semDespesa: true, comprasSemPreco: 1 });
    await f.anularColeta(semPreco);
    expect(await resumo()).toMatchObject({ semDespesa: true, comprasSemPreco: 0 });
    expect(await resumo('?mes=2026-11')).toMatchObject({ comprasSemPreco: 1 });
    await f.lancar('despesa', 100, { data: '2026-11-30' });
    expect([(await resumo()).semDespesa, (await resumo('?mes=2026-11')).semDespesa]).toEqual([true, false]);
  });
});

describe('a receber e a pagar', () => {
  test('4: quem deve há mais tempo primeiro, também o desativado; o crédito fica ao lado e conta quem não deve', async () => {
    expect(await f.ver('/a-receber')).toEqual({ totalCentavos: 0, creditoCentavos: 0, clientes: [] });
    const nova = await f.nota({ dia: '2026-12-20', itens: [kg(1, 1000)] });
    const velha = await f.nota({ dia: '2026-12-02', itens: [kg(1, 2000)] });
    const doCaio = await f.nota({ dia: '2026-12-01', loja: 'Caio', itens: [kg(1, 400)] });
    for (const status of ['aberta', 'confirmada', 'em_rota', 'cancelada']) await f.nota({ dia: '2026-12-01', status, itens: [kg(1, 77777)] });
    await f.receber('ana', [velha], 500);
    await f.sql("update clientes set ativo = false where nome = 'Loja de Caio'");
    const caio = { id: f.lojas.Caio, nome: 'Loja de Caio', ativo: false, saldoCentavos: 400, creditoCentavos: 0, notas: [{ id: doCaio.id, numero: doCaio.numero, dataEntrega: '2026-12-01', saldoCentavos: 400 }] };
    const bia = {
      id: f.lojas.Bia, nome: 'Loja de Bia', ativo: true, saldoCentavos: 2500, creditoCentavos: 0,
      notas: [{ id: velha.id, numero: velha.numero, dataEntrega: '2026-12-02', saldoCentavos: 1500 }, { id: nova.id, numero: nova.numero, dataEntrega: '2026-12-20', saldoCentavos: 1000 }],
    };
    expect(await f.ver('/a-receber')).toEqual({ totalCentavos: 2900, creditoCentavos: 0, clientes: [caio, bia] });
    await f.receber('ana', [doCaio], 1000);
    await f.receber('ana', [velha], 1800);
    expect(await f.ver('/a-receber')).toEqual({ totalCentavos: 1000, creditoCentavos: 900, clientes: [{ ...bia, saldoCentavos: 1000, creditoCentavos: 300, notas: [bia.notas[1]] }] });
    // No empate da data, a ordem é a do nome.
    await f.nota({ dia: '2026-12-20', loja: 'Caio', itens: [kg(1, 100)] });
    expect((await f.ver('/a-receber')).clientes.map(({ nome }) => nome)).toEqual(['Loja de Bia', 'Loja de Caio']);
    await f.sql('update clientes set ativo = true');
  });

  test('5: despesa em aberto entra, paga e anulada não; 400 a pagar e 50 adiantados dão 400', async () => {
    expect(await f.ver('/a-pagar')).toEqual({ hoje: HOJE, totalCentavos: 0, despesas: [], fornecedores: [] });
    const nova = await f.lancar('despesa', 300);
    const velha = await f.lancar('despesa', 200, { data: '2025-01-05' });
    await f.lancar('despesa', 7000, { pagoEm: HOJE });
    await f.anularLancamento((await f.lancar('despesa', 9000)).id);
    await f.lancar('retirada', 8000);
    await f.coletar(4, 100);
    await f.coletar(2);
    await f.pagarFornecedor(50, 'Zé');
    await f.sql("update fornecedores set ativo = false where nome = 'João'");
    const joao = { id: f.fornecedores.João, nome: 'João', faltaPagarCentavos: 400, semPreco: 1 };
    expect(await f.ver('/a-pagar')).toEqual({ hoje: HOJE, totalCentavos: 900, despesas: [velha, nova], fornecedores: [joao] });
    await f.pagarDespesa(velha.id);
    await f.coletar(1, 80, 'Zé');
    expect(await f.ver('/a-pagar')).toEqual({ hoje: HOJE, totalCentavos: 730, despesas: [nova], fornecedores: [joao, { id: f.fornecedores.Zé, nome: 'Zé', faltaPagarCentavos: 30, semPreco: 0 }] });
    await f.sql('update fornecedores set ativo = true');
  });
});

test('9: 401 sem login, 403 para funcionário e cliente, zero linhas na função, e erro em vez de zeros', async () => {
  for (const url of ['/resumo', '/resumo?periodo=hoje', '/a-receber', '/a-pagar']) {
    const status = [];
    for (const quem of ['ninguem', 'Bia', 'ana', 'tia']) status.push((await f.chamar(quem, 'get', `/financeiro${url}`)).status);
    expect([url, ...status]).toEqual([url, 401, 403, 403, 200]);
  }
  for (const quem of ['ana', 'Bia']) {
    const { rowCount } = await lerComo(f.banco.pool, f.ids[quem], (db) => db.query("select * from resumo_financeiro('2000-01-01', '2100-01-01')"));
    expect([quem, rowCount]).toEqual([quem, 0]);
  }
  await expect(verResumo({ pool: f.banco.pool, now: () => new Date(relogio.agora) }, f.ids.ana, {})).rejects.toThrow('resumo_financeiro');
  await expect(verResumo({ pool: f.banco.pool, now: () => new Date(relogio.agora) }, randomUUID(), {})).rejects.toThrow('resumo_financeiro');
});
