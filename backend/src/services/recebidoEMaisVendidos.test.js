// Recebido por pessoa e mais vendidos (etapa 4.3) pela API, com banco de verdade. Os números são os critérios de aceite do plano.
const { centavos, montar, noPeriodo, somaDe, sortearAcoes, vezes } = require('../../tests/financeiroApoio');
const { diaEmSaoPaulo } = require('../lib/datas');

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
const caixa = (q, p) => ({ v: 'Tomate Caixa', q, p });
const formas = (pixCentavos = 0, dinheiroCentavos = 0, cartaoCentavos = 0) => ({ pixCentavos, dinheiroCentavos, cartaoCentavos, totalCentavos: pixCentavos + dinheiroCentavos + cartaoCentavos });
const recebido = (consulta = '?periodo=hoje') => f.ver(`/recebido${consulta}`);
const vendidos = (consulta = '?periodo=hoje') => f.ver(`/mais-vendidos${consulta}`);
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const linha = (nome, unidade, quantidade, valorCentavos, conteudo = null) => ({ chave: expect.any(String), nome, unidade, conteudo, quantidade, valorCentavos });

describe('recebido por pessoa', () => {
  test('1: duas pessoas, três formas, notas e pedra, cada valor no seu lugar', async () => {
    expect(await recebido()).toEqual({ hoje: HOJE, inicio: HOJE, fim: HOJE, pessoas: [], total: { recebeu: formas(), estornado: formas(), fica: formas() } });
    const nota = await f.nota({ dia: HOJE, itens: [kg(1, 100000)] });
    await f.receber('rui', [nota], 9000, 'pix');
    await f.receber('rui', [nota], 700, 'cartao');
    await f.receber('ana', [nota], 50, 'dinheiro');
    await f.vender('rui', { pixCentavos: 300, dinheiroCentavos: 200 });
    // O que não é recebimento de venda fica fora.
    await f.lancar('receita_avulsa', 11111);
    await f.lancar('despesa', 22222, { pagoEm: HOJE });
    await f.estornarFornecedor(await f.pagarFornecedor(33333));
    const ana = { id: f.ids.ana, nome: 'Ana', notas: formas(0, 50), pedra: formas(), recebeu: formas(0, 50), estornado: formas(), fica: formas(0, 50) };
    const rui = { id: f.ids.rui, nome: 'Rui', notas: formas(9000, 0, 700), pedra: formas(300, 200), recebeu: formas(9300, 200, 700), estornado: formas(), fica: formas(9300, 200, 700) };
    const total = formas(9300, 250, 700);
    expect(await recebido()).toEqual({ hoje: HOJE, inicio: HOJE, fim: HOJE, pessoas: [ana, rui], total: { recebeu: total, estornado: formas(), fica: total } });
    // Com o mesmo nome continuam duas; desativada ou com outro papel, os valores continuam nela.
    await f.sql("update perfis set nome = 'Rui' where nome = 'Ana'; update perfis set ativo = false where id = '" + f.ids.ana + "'; update perfis set papel = 'admin' where id = '" + f.ids.rui + "'");
    const { pessoas } = await recebido();
    expect(pessoas).toHaveLength(2);
    expect(pessoas).toEqual(expect.arrayContaining([{ ...ana, nome: 'Rui' }, rui]));
    await f.sql("update perfis set nome = 'Ana', ativo = true where id = '" + f.ids.ana + "'; update perfis set papel = 'funcionario' where id = '" + f.ids.rui + "'");
  });

  test('3: o pagamento a mais conta inteiro, e usar o crédito depois não muda nada', async () => {
    const nota = await f.nota({ dia: HOJE, itens: [kg(1, 1000)] });
    await f.receber('rui', [nota], 1500);
    const antes = await recebido();
    expect(antes.total.recebeu).toEqual(formas(1500));
    const outra = await f.nota({ dia: HOJE, itens: [kg(1, 400)] });
    await f.usarCredito(outra);
    expect(await f.saldoDe(outra.id)).toBe(0);
    expect(await recebido()).toEqual(antes);
  });

  test('4: o estorno conta no dia dele, em quem tinha recebido; a venda anulada some', async () => {
    em('2026-11-30T15:00:00Z');
    const nota = await f.nota({ dia: '2026-11-30', itens: [kg(1, 10000)] });
    const pix = await f.receber('rui', [nota], 5000, 'pix');
    const venda = await f.vender('rui', { cartaoCentavos: 90 });
    const novembro = await recebido('?mes=2026-11');
    expect(novembro.pessoas).toMatchObject([{ nome: 'Rui', recebeu: formas(5000, 0, 90), estornado: formas(), fica: formas(5000, 0, 90) }]);
    relogio.agora = SETE_HORAS;
    await f.estornar(pix);
    expect((await recebido('?mes=2026-11')).pessoas).toEqual(novembro.pessoas);
    const hoje = await recebido();
    expect(hoje.pessoas).toEqual([{ id: f.ids.rui, nome: 'Rui', notas: formas(), pedra: formas(), recebeu: formas(), estornado: formas(5000), fica: { ...formas(), pixCentavos: -5000, totalCentavos: -5000 } }]);
    expect(hoje.total).toEqual({ recebeu: formas(), estornado: formas(5000), fica: formas(-5000) });
    await f.anularVenda(venda);
    expect((await recebido('?mes=2026-11')).total.recebeu).toEqual(formas(5000));
    // No mesmo dia: recebeu 100, estornou 100, fica zero.
    await f.estornar(await f.receber('ana', [nota], 100, 'dinheiro'));
    expect((await recebido()).pessoas[0]).toMatchObject({ nome: 'Ana', recebeu: formas(0, 100), estornado: formas(0, 100), fica: formas() });
  });

  test('às 23:59 e às 00:01 em São Paulo são dias diferentes', async () => {
    const nota = await f.nota({ dia: '2026-12-01', itens: [kg(1, 10000)] });
    em('2026-12-29T02:59:59Z');
    const primeiro = await f.receber('rui', [nota], 1);
    await f.vender('rui', { dinheiroCentavos: 10 });
    em('2026-12-29T03:00:00Z');
    await f.receber('rui', [nota], 200);
    await f.vender('rui', { dinheiroCentavos: 4000 });
    await f.estornar(primeiro);
    const dia = async (qual) => (await recebido(`?inicio=${qual}&fim=${qual}`)).total;
    expect(await dia('2026-12-28')).toEqual({ recebeu: formas(1, 10), estornado: formas(), fica: formas(1, 10) });
    expect(await dia('2026-12-29')).toEqual({ recebeu: formas(200, 4000), estornado: formas(1), fica: formas(199, 4000) });
  });
});

describe('mais vendidos', () => {
  test('6: o mesmo produto em nota e na pedra é uma linha, e cada unidade é outra; o escrito à mão junta pelo nome', async () => {
    expect(await vendidos()).toEqual({ hoje: HOJE, inicio: HOJE, fim: HOJE, origem: 'todas', totalCentavos: 0, soComTotalCentavos: 0, produtos: [] });
    await f.nota({ dia: HOJE, itens: [caixa(3, 7500), kg(2.5, 400), { nome: 'Jiló', unidade: 'Kg', q: 1, p: 500 }, { nome: 'Jiló', unidade: 'Caixa', q: 1, p: 500 }] });
    relogio.agora += 1000;
    await f.vender('ana', { pixCentavos: 8600 }, [caixa(1, 8000), { nome: 'jilo ', unidade: 'Kg', q: 2, p: 300 }, { nome: 'Tomate', unidade: 'Caixa', q: 1, p: 0 }]);
    await f.vender('ana', { pixCentavos: 700, dinheiroCentavos: 50 });
    const jilo = linha('jilo', 'Kg', 3, 1100);
    expect(await vendidos()).toEqual({
      hoje: HOJE, inicio: HOJE, fim: HOJE, origem: 'todas', totalCentavos: 33100, soComTotalCentavos: 750,
      // "Tomate" escrito à mão não se mistura com o do catálogo, e o de preço zero vai para o fim.
      produtos: [linha('Tomate', 'Caixa', 4, 30500, '20 kg'), jilo, linha('Tomate', 'Kg', 2.5, 1000), linha('Jiló', 'Caixa', 1, 500), linha('Tomate', 'Caixa', 1, 0)],
    });
    expect(await vendidos('?periodo=hoje&origem=notas')).toMatchObject({
      origem: 'notas', totalCentavos: 24500, soComTotalCentavos: 0,
      produtos: [linha('Tomate', 'Caixa', 3, 22500, '20 kg'), linha('Tomate', 'Kg', 2.5, 1000), linha('Jiló', 'Caixa', 1, 500), linha('Jiló', 'Kg', 1, 500)],
    });
    expect(await vendidos('?periodo=hoje&origem=pedra')).toMatchObject({ origem: 'pedra', totalCentavos: 8600, soComTotalCentavos: 750, produtos: [linha('Tomate', 'Caixa', 1, 8000, '20 kg'), linha('jilo', 'Kg', 2, 600), linha('Tomate', 'Caixa', 1, 0)] });
    expect((await vendidos('?periodo=hoje&origem=')).origem).toBe('todas');
    const chaves = (await vendidos()).produtos.map(({ chave }) => chave);
    expect(new Set(chaves).size).toBe(5);
  });

  test('fica fora o que não vale: outro status, outro dia, pedido cancelado, item zerado ou recusado e venda anulada', async () => {
    for (const status of ['aberta', 'confirmada', 'em_rota', 'cancelada']) await f.nota({ dia: HOJE, status, itens: [kg(1, 100)] });
    for (const dia of ['2026-12-27', '2026-12-29']) await f.nota({ dia, itens: [kg(1, 100)] });
    await f.nota({ dia: HOJE, itens: [{ ...kg(1, 100), cancelado: true }, kg(0, 100), { nome: 'Uva', unidade: 'Kg', q: 0, p: null, situacao: 'recusado' }] });
    await f.anularVenda(await f.vender('ana', { pixCentavos: 100 }, [kg(1, 100)]));
    await f.anularVenda(await f.vender('ana', { pixCentavos: 100 }));
    expect(await vendidos()).toMatchObject({ totalCentavos: 0, soComTotalCentavos: 0, produtos: [] });
  });

  test('7: três linhas de 0,335 Kg a R$ 1,50 somam R$ 1,50, na nota e na pedra', async () => {
    const tres = [kg(0.335, 150), kg(0.335, 150), kg(0.335, 150)];
    await f.nota({ dia: HOJE, itens: tres });
    await f.vender('ana', { pixCentavos: 150 }, tres);
    for (const [origem, vezesDois] of [['notas', 1], ['pedra', 1], ['todas', 2]]) {
      expect((await vendidos(`?periodo=hoje&origem=${origem}`)).produtos).toEqual([linha('Tomate', 'Kg', 1.005 * vezesDois, 150 * vezesDois)]);
    }
  });

  test('8: renomear muda o nome mostrado, e não a linha nem o valor; o item corrigido vale o final; o ligado ao catálogo conta no produto', async () => {
    const nota = await f.nota({ dia: HOJE, itens: [kg(2, 100), { nome: 'tomatinho', unidade: 'Kg', q: 1, p: 100 }] });
    const [antes] = (await vendidos()).produtos;
    await f.sql("update produtos set nome = 'Tomate novo', ativo = false where nome = 'Tomate'");
    await f.vender('ana', { pixCentavos: 100 }, [kg(1, 100)]);
    expect((await vendidos()).produtos[0]).toEqual({ ...antes, nome: 'Tomate novo', quantidade: 3, valorCentavos: 300 });
    await f.sql('update pedido_itens set produto_unidade_id = $2 where id = $1', [nota.itens[1], f.vinculos['Tomate Kg']]);
    expect((await vendidos()).produtos).toEqual([linha('Tomate novo', 'Kg', 4, 400)]);
    await f.certo(f.chamar('admin', 'put', `/notas/itens/${nota.itens[0]}`, { quantidade: 5, quantidadeVista: 2, precoVistoCentavos: 100, precoCentavos: 110, motivo: 'Conferi' }));
    expect((await vendidos()).produtos).toEqual([linha('Tomate novo', 'Kg', 7, 750)]);
    await f.sql("update produtos set nome = 'Tomate', ativo = true where nome = 'Tomate novo'");
  });
});

test('2 e 5: depois de 300 ações sorteadas, tudo bate com as linhas cruas e com o Resumo', async () => {
  em('2026-10-01T03:00:00Z');
  const PERIODOS = [['2026-10-01', '2026-10-31'], ['2026-11-01', '2026-11-30'], ['2026-10-20', '2026-11-05']];
  // "Jiló", "jilo " e "JILÓ" são o mesmo: a conta à parte tira acento e espaço do jeito do Node.
  const semAcento = (nome) => nome.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const METODOS = ['pix', 'dinheiro', 'cartao'];
  const emFormas = (valores) => formas(...METODOS.map((metodo) => Number(somaDe(valores.filter((v) => v[0] === metodo), (v) => v[1]))));

  function recebidoAParte({ pagamentos, vendas }, { dentro, noDia }) {
    const pessoas = [];
    for (const [quem, nome] of [['ana', 'Ana'], ['rui', 'Rui'], ['tia', 'Tia'], ['admin', 'Tio']]) {
      const id = f.ids[quem];
      const dele = pagamentos.filter((p) => p.recebido_por === id).map((p) => [p.metodo, centavos(p.valor), p]);
      const notas = dele.filter(([, , p]) => noDia(p.recebido_em));
      const estornos = dele.filter(([, , p]) => noDia(p.estornado_em));
      const pedra = vendas.filter((v) => v.vendido_por === id && !v.anulada_em && dentro(v.data)).flatMap((v) => METODOS.map((metodo) => [metodo, centavos(v[`valor_${metodo}`])]));
      if (notas.length + estornos.length + pedra.length === 0) continue;
      const [recebeu, estornado] = [emFormas([...notas, ...pedra]), emFormas(estornos)];
      const fica = Object.fromEntries(Object.keys(recebeu).map((forma) => [forma, recebeu[forma] - estornado[forma]]));
      pessoas.push({ id, nome, notas: emFormas(notas), pedra: emFormas(pedra), recebeu, estornado, fica });
    }
    return pessoas;
  }

  function vendidosAParte({ itens, vendas, itensPedra }, { dentro }, origem) {
    const daPedra = new Set(vendas.filter((v) => !v.anulada_em && dentro(v.data)).map((v) => v.id));
    const todos = [
      ...(origem === 'pedra' ? [] : itens.filter((i) => i.nota === 'entregue' && i.pedido === 'enviado' && dentro(i.data) && Number(i.qtd_entregue) > 0).map((i) => [i, i.qtd_entregue])),
      ...(origem === 'notas' ? [] : itensPedra.filter((i) => daPedra.has(i.venda_id)).map((i) => [i, i.quantidade])),
    ];
    const grupos = {};
    for (const [item, quantidade] of todos) {
      const qual = item.produto_unidade_id ?? `${item.unidade}: ${semAcento(item.nome)}`;
      grupos[qual] ??= { unidade: item.unidade, quantidade: 0, valorCentavos: 0 };
      grupos[qual].quantidade += Math.round(Number(quantidade) * 1000);
      grupos[qual].valorCentavos += Number(vezes(quantidade, item.preco_unitario));
    }
    return Object.values(grupos).map((g) => `${g.unidade} ${g.quantidade} ${g.valorCentavos}`).sort();
  }

  async function conferir() {
    const cruas = await f.linhasCruas();
    for (const [inicio, fim] of PERIODOS) {
      if (inicio > diaEmSaoPaulo(relogio.agora)) continue;
      const consulta = `?inicio=${inicio}&fim=${fim}`;
      const periodo = noPeriodo([inicio, fim]);
      const { atual } = await f.ver(`/resumo${consulta}`);

      const { pessoas, total } = await recebido(consulta);
      expect(pessoas).toEqual(recebidoAParte(cruas, periodo));
      const somaDas = (campo) => pessoas.reduce((soma, pessoa) => soma + pessoa[campo].totalCentavos, 0);
      expect([total.recebeu.totalCentavos, total.estornado.totalCentavos, total.fica.totalCentavos]).toEqual([somaDas('recebeu'), somaDas('estornado'), somaDas('recebeu') - somaDas('estornado')]);
      const avulsas = somaDe(cruas.lancamentos.filter((l) => l.tipo === 'receita_avulsa' && !l.anulado_em && periodo.dentro(l.pago_em)), (l) => centavos(l.valor));
      const devolvido = somaDe(cruas.pagosFornecedor.filter((p) => periodo.noDia(p.estornado_em)), (p) => centavos(p.valor));
      expect(total.recebeu.totalCentavos).toBe(atual.entrouCentavos - Number(avulsas + devolvido));

      const porOrigem = {};
      for (const origem of ['notas', 'pedra', 'todas']) {
        const res = await vendidos(`${consulta}&origem=${origem}`);
        porOrigem[origem] = res;
        expect([origem, res.produtos.map((p) => `${p.unidade} ${Math.round(p.quantidade * 1000)} ${p.valorCentavos}`).sort()]).toEqual([origem, vendidosAParte(cruas, periodo, origem)]);
        expect(res.totalCentavos).toBe(res.produtos.reduce((soma, p) => soma + p.valorCentavos, 0));
        expect(res.produtos.map((p) => p.valorCentavos)).toEqual(res.produtos.map((p) => p.valorCentavos).sort((a, b) => b - a));
      }
      const { notas, pedra, todas } = porOrigem;
      expect(notas.totalCentavos).toBe(atual.notasCentavos);
      expect(pedra.totalCentavos + pedra.soComTotalCentavos).toBe(atual.pedraCentavos);
      expect([todas.totalCentavos, todas.soComTotalCentavos]).toEqual([notas.totalCentavos + pedra.totalCentavos, pedra.soComTotalCentavos]);
    }
  }
  await sortearAcoes(f, relogio, SETE_HORAS, conferir);
  const { total } = await recebido('?inicio=2026-01-01&fim=2026-12-31');
  for (const campo of ['recebeu', 'estornado']) expect(Object.values(total[campo]).every((valor) => valor > 0)).toBe(true);
  expect(await vendidos('?inicio=2026-01-01&fim=2026-12-31')).toMatchObject({ produtos: expect.arrayContaining([linha(expect.stringMatching(/^jil[oó]$/i), 'Kg', expect.any(Number), expect.any(Number))]) });
}, 120_000);

test('9 e entrada: 401, 403 também com o período do dia e a origem, e consulta errada', async () => {
  for (const url of ['/recebido', '/recebido?periodo=hoje', '/mais-vendidos', '/mais-vendidos?periodo=hoje&origem=pedra']) {
    const status = [];
    for (const quem of ['ninguem', 'Bia', 'ana', 'tia']) status.push((await f.chamar(quem, 'get', `/financeiro${url}`)).status);
    expect([url, ...status]).toEqual([url, 401, 403, 403, 200]);
  }
  for (const [url, code, field] of [
    ['/mais-vendidos?origem=coleta', 'CAMPO_INVALIDO', 'origem'], ['/mais-vendidos?origem=notas&origem=pedra', 'CAMPO_INVALIDO', 'origem'], ['/recebido?origem=notas', 'CAMPO_DESCONHECIDO', undefined],
    ['/recebido?mes=2027-01', 'DATA_INVALIDA', 'mes'], ['/mais-vendidos?inicio=2024-01-01&fim=2025-01-01', 'PERIODO_LONGO', 'fim'], ['/recebido?periodo=mes', 'CAMPO_INVALIDO', 'periodo'],
  ]) {
    expect([url, ...erroDe(await f.chamar('admin', 'get', `/financeiro${url}`))]).toEqual([url, 400, code, field]);
  }
});
