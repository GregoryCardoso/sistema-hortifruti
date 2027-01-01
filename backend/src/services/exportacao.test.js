// Exportar o mês pela API, com banco de verdade. As somas são lidas do texto dos arquivos e comparadas com `resumo_financeiro`.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { lerCsv } = require('../../tests/lerCsv');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { lerComo } = require('../config/transacao');
const { diaEmSaoPaulo, somarDias } = require('../lib/datas');
const { subtotal } = require('../lib/dinheiro');
const exportacaoService = require('./exportacaoService');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const SETE_HORAS = Date.parse('2026-12-28T10:00:00Z');
const relogio = { agora: SETE_HORAS };
const pessoas = {};
const ids = {};
const categorias = {};
const base = {};
let banco;
let sistema;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

const DADOS_PESSOAIS = ['52998224725', '11222333000181', '10900000011', '10977777777', 'Rua Secreta'];

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  pessoas.ana = await sistema.dentro(FUNCIONARIO);
  pessoas.cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000011'));
  ids.ana = await sistema.idDe(FUNCIONARIO.telefone);
  ids.cliente = await sistema.idDe('10900000011');
  pessoas.ninguem = sistema.navegador();
  for (const { id, nome } of await sql('select id, nome from categorias_financeiras')) categorias[nome] = id;
  const [{ id: produto }] = await sql("insert into produtos (nome) values ('Tomate italiano') returning id");
  base.kg = (await sql("insert into produto_unidades (produto_id, unidade_id) select $1, id from unidades where nome = 'Kg' returning id", [produto]))[0].id;
  base.fornecedor = (await sql("insert into fornecedores (nome, documento, telefone) values ('Seu Zé', '11222333000181', '10977777777') returning id"))[0].id;
  base.cliente = (await sql("update clientes set documento = '52998224725' returning id"))[0].id;
  base.endereco = (await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Rua Secreta') returning id", [base.cliente]))[0].id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = SETE_HORAS;
  await sql("truncate lancamentos, coletas, encomendas, pagamentos_fornecedor, vendas_pedra, notas, pagamentos restart identity cascade; update clientes set nome = 'Loja de Bia'");
});

async function certo(res) {
  const { status, body } = await res;
  expect([status < 300, body.error]).toEqual([true, undefined]);
  return body.data;
}
const enviar = (url, corpo) => certo(pessoas.admin.chamar('post', url, corpo));
const em = (instante) => { relogio.agora = Date.parse(instante); };

const exportar = (mes) => certo(pessoas.admin.chamar('get', `/financeiro/exportar?mes=${mes}`));
// Cada arquivo pelo nome, já lido do texto.
async function ler(mes) {
  const { arquivos } = await exportar(mes);
  const lidos = arquivos.map(({ conteudo }) => lerCsv(conteudo));
  expect(arquivos.map(({ linhas }) => linhas)).toEqual(lidos.map((linhas) => linhas.length));
  const [notas, recebimentos, pedra, lancamentos] = lidos;
  return { notas, recebimentos, pedra, lancamentos };
}
function somar(linhas, coluna) {
  return linhas.reduce((soma, linha) => {
    expect(linha[coluna]).toMatch(/^\d+,\d{2}$/);
    return soma + Number(linha[coluna].replace(',', ''));
  }, 0);
}

const VAZIO = { vendido_notas: 0, vendido_pedra: 0, receitas_avulsas: 0, compras: 0, despesas: 0, entrou: 0, saiu: 0 };
// "Como bate com o Resumo", do plano.
function somasDos({ notas, recebimentos, pedra, lancamentos }) {
  const doTipo = (tipo) => lancamentos.filter(({ Tipo }) => Tipo === tipo);
  return {
    vendido_notas: somar(notas, 'Total'),
    vendido_pedra: somar(pedra, 'Total'),
    receitas_avulsas: somar(lancamentos, 'Receita do mês'),
    compras: somar(doTipo('Compra da coleta'), 'Despesa do mês'),
    despesas: somar(doTipo('Despesa'), 'Despesa do mês'),
    entrou: somar(recebimentos, 'Entrou') + somar(pedra, 'Total') + somar(lancamentos, 'Entrou no caixa'),
    saiu: somar(recebimentos, 'Saiu') + somar(lancamentos, 'Saiu do caixa'),
  };
}
async function resumo(mes) {
  const [linha] = await lerComo(banco.pool, ids.admin, async (db) => (await db.query("select * from resumo_financeiro($1::date, ($1::date + interval '1 month - 1 day')::date)", [`${mes}-01`])).rows);
  const centavos = Object.fromEntries(Object.entries(linha).map(([campo, valor]) => [campo, Math.round(Number(valor) * 100)]));
  expect(centavos.resultado).toBe(centavos.vendido_notas + centavos.vendido_pedra + centavos.receitas_avulsas - centavos.compras - centavos.despesas);
  return Object.fromEntries(Object.keys(VAZIO).map((campo) => [campo, centavos[campo]]));
}
async function conferir(mes) {
  const lidos = await ler(mes);
  const somas = somasDos(lidos);
  expect([mes, somas]).toEqual([mes, await resumo(mes)]);
  return { ...lidos, somas };
}

// A nota vai direto ao banco: aqui só importa a conta. O resto vai pela rota de cada um.
async function criarNota(data, { quantidade = 1, precoCentavos = 10000, status = 'entregue' } = {}) {
  const entregue = status === 'entregue';
  const [{ id, numero }] = await sql(
    `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_por, entregue_em, motivo_cancelamento, repetida_no_dia)
     values ($1, $2, $3, $4, $5, $6, $7, true) returning id, numero`,
    [base.cliente, base.endereco, data, status, entregue ? ids.admin : null, entregue ? new Date(relogio.agora) : null, status === 'cancelada' ? 'desistiu' : null]
  );
  await sql(
    `with p as (insert into pedidos (nota_id, criado_por) values ($1, $2) returning id)
     insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, situacao, qtd_pedida, qtd_entregue, preco_unitario) select id, $3, 'Tomate', 'Kg', 'ok', $4, $4, $5 from p`,
    [id, ids.cliente, base.kg, quantidade, (precoCentavos / 100).toFixed(2)]
  );
  return { id, numero };
}
const saldosDe = async () => (await sql("select id, (saldo * 100)::int as saldo from notas_resumo where status = 'entregue' and saldo > 0 order by data_entrega, numero")).map(({ id, saldo }) => ({ id, saldoVistoCentavos: saldo }));
const receber = async (valorCentavos, notas, metodo = 'pix') => (await enviar('/pagamentos', { id: randomUUID(), clienteId: base.cliente, valorCentavos, metodo, notas })).pagamento.id;
const usarCredito = async (notas) => {
  const [{ credito }] = await sql('select coalesce(sum(sobra) * 100, 0)::int as credito from pagamentos_resumo');
  return credito > 0 && notas.length > 0 && enviar('/pagamentos/credito', { id: randomUUID(), clienteId: base.cliente, creditoVistoCentavos: credito, notas });
};
async function estornar(id, motivo = 'Valor errado') {
  const aplicacoes = await sql('select id from pagamento_notas where pagamento_id = $1 and desfeita_em is null', [id]);
  return enviar(`/pagamentos/${id}/estornar`, { motivo, aplicacoesVistas: aplicacoes.map((uma) => uma.id) });
}
const coletar = async ({ quantidade = 10, precoCentavos = 400 } = {}) =>
  (await enviar('/coleta/lancamentos', { id: randomUUID(), pessoaId: ids.admin, fornecedorId: base.fornecedor, quantidade, haSegundos: 0, produtoUnidadeId: base.kg, ...(precoCentavos !== null && { precoCentavos }) })).lancamento.id;
async function trocarPreco(lancamentoId, precoCentavos) {
  const [atual] = await sql('select (preco_unitario * 100)::int as preco from coleta_precos where coleta_id = $1 and trocado_em is null', [lancamentoId]);
  return enviar('/compras/precos', { precos: [{ lancamentoId, precoCentavos, ...(atual && { vistoCentavos: atual.preco }) }] });
}
const anularColeta = (id) => enviar(`/coleta/lancamentos/${id}/anular`, { motivo: 'Errado' });
const pagarFornecedor = async (valorCentavos, pagoEm, metodo = 'cheque') => (await enviar(`/fornecedores/${base.fornecedor}/pagamentos`, { id: randomUUID(), valorCentavos, metodo, pagoEm })).pagamento.id;
const estornarFornecedor = (id) => enviar(`/fornecedores/${base.fornecedor}/pagamentos/${id}/estornar`, { motivo: 'Errado' });
const lancar = async (dados) => (await enviar('/financeiro/lancamentos', { id: randomUUID(), tipo: 'despesa', categoriaId: categorias.Combustível, ...dados })).lancamento.id;
const RECEITA = () => ({ tipo: 'receita_avulsa', categoriaId: categorias['Outras receitas'] });
const RETIRADA = () => ({ tipo: 'retirada', categoriaId: categorias['Retirada de sócio'], socioId: ids.admin });
const vender = async (dados) => {
  const id = randomUUID();
  await enviar('/vendas-pedra', { id, pessoaId: ids.admin, haSegundos: 0, ...dados });
  return id;
};
const anularVenda = (id) => enviar(`/vendas-pedra/${id}/anular`, { motivo: 'Errado' });

describe('a soma dos arquivos é a do resumo', () => {
  test('1: depois de 300 ações sorteadas em três meses, cada número confere ao centavo, em cada mês', async () => {
    // Sorteio que se repete, para dar para refazer um erro.
    let semente = 20261231;
    const sortear = (n) => {
      semente = (semente * 1103515245 + 12345) % 2147483648;
      return Math.floor((semente / 2147483648) * n);
    };
    const umDe = (lista) => lista[sortear(lista.length)];
    const haDias = (maximo) => somarDias(diaEmSaoPaulo(relogio.agora), -sortear(maximo));
    const feitos = { coletas: [], pagos: [], lancados: [], vendas: [], recebidos: [] };
    const comUm = (lista, fn) => lista.length > 0 && fn(umDe(lista));
    const algumas = async () => (await saldosDe()).filter(() => sortear(3) === 0).slice(0, 100);
    const acoes = {
      nota: () => criarNota(haDias(20), { quantidade: (1 + sortear(9000)) / 1000, precoCentavos: sortear(10000), status: umDe(['entregue', 'entregue', 'entregue', 'em_rota', 'cancelada']) }),
      async receber() {
        const notas = await algumas();
        if (notas.length > 0) feitos.recebidos.push(await receber(1 + sortear(90000), notas, umDe(['pix', 'dinheiro', 'cartao'])));
      },
      usarCredito: async () => usarCredito(await algumas()),
      estornar: () => comUm(feitos.recebidos, estornar),
      coletar: async () => feitos.coletas.push(await coletar({ quantidade: (1 + sortear(5000)) / 1000, precoCentavos: sortear(4) ? sortear(10000) : null })),
      trocarPreco: () => comUm(feitos.coletas, async (id) => {
        const [{ anulada }] = await sql('select anulado_em is not null as anulada from coletas where id = $1', [id]);
        return !anulada && trocarPreco(id, sortear(10000));
      }),
      anularColeta: () => comUm(feitos.coletas, anularColeta),
      pagarFornecedor: async () => feitos.pagos.push(await pagarFornecedor(1 + sortear(50000), haDias(20))),
      estornarFornecedor: () => comUm(feitos.pagos, estornarFornecedor),
      async lancar() {
        const dados = umDe([() => ({}), () => ({ pagoEm: haDias(40), metodo: 'pix' }), RECEITA, RETIRADA])();
        feitos.lancados.push(await lancar({ ...dados, data: haDias(40), valorCentavos: 1 + sortear(90000) }));
      },
      // Só despesa a pagar e ainda valendo muda: as outras são recusadas ou repetidas.
      pagar: () => comUm(feitos.lancados, (id) => pessoas.admin.chamar('post', `/financeiro/lancamentos/${id}/pagar`, { pagoEm: diaEmSaoPaulo(relogio.agora) })),
      anular: () => comUm(feitos.lancados, (id) => enviar(`/financeiro/lancamentos/${id}/anular`, { motivo: 'Errado' })),
      async vender() {
        const [quantidade, precoCentavos] = [(1 + sortear(5000)) / 1000, 100 + sortear(5000)];
        const itens = [{ produtoUnidadeId: base.kg, quantidade, precoCentavos }];
        const comItens = sortear(2) && subtotal(quantidade, precoCentavos) > 0;
        feitos.vendas.push(await vender(comItens ? { cartaoCentavos: subtotal(quantidade, precoCentavos), itens } : { pixCentavos: sortear(5000), dinheiroCentavos: 1 + sortear(5000) }));
      },
      anularVenda: () => comUm(feitos.vendas, anularVenda),
    };
    const nomes = Object.keys(acoes);
    const MESES = ['2026-09', '2026-10', '2026-11', '2026-12'];
    em('2026-10-01T03:00:00Z');
    for (let i = 1; i <= 300; i += 1) {
      await acoes[umDe([...nomes, 'nota', 'receber', 'coletar', 'lancar', 'pagar'])]();
      if (i % 50 === 0) for (const mes of MESES) if (`${mes}-01` <= diaEmSaoPaulo(relogio.agora)) await conferir(mes);
      // De outubro a dezembro, em horas que caem dos dois lados da meia-noite.
      const proximo = sortear(15) * 60 * 60 * 1000;
      if (relogio.agora + proximo < SETE_HORAS) relogio.agora += proximo;
    }
    expect(diaEmSaoPaulo(relogio.agora) > '2026-12-01').toBe(true);
    // Os casos que mais enganam aconteceram no sorteio.
    const [quantos] = await sql(`
      select (select count(*) from pagamentos where to_char(estornado_em at time zone 'America/Sao_Paulo', 'YYYY-MM') > to_char(recebido_em at time zone 'America/Sao_Paulo', 'YYYY-MM'))::int as estorno_em_outro_mes,
             (select count(*) from lancamentos where anulado_em is null and to_char(pago_em, 'YYYY-MM') <> to_char(data, 'YYYY-MM'))::int as despesa_paga_em_outro_mes,
             (select count(*) from vendas_pedra where anulada_em is not null)::int as vendas_anuladas,
             (select count(*) from coleta_precos where trocado_em is not null)::int as precos_trocados,
             (select count(*) from pagamentos_fornecedor where to_char(estornado_em at time zone 'America/Sao_Paulo', 'YYYY-MM') > to_char(pago_em, 'YYYY-MM'))::int as fornecedor_estornado_em_outro_mes,
             (select count(*) from pagamento_notas where uso_id is not null)::int as credito_usado`);
    expect(Object.entries(quantos).filter(([, n]) => n === 0)).toEqual([]);
    // Nenhum número passou por estar sempre em zero: cada um tem valor em dois meses ou mais.
    const somas = [];
    for (const mes of ['2026-10', '2026-11', '2026-12']) somas.push((await conferir(mes)).somas);
    for (const campo of Object.keys(VAZIO)) expect([campo, somas.filter((soma) => soma[campo] > 0).length >= 2]).toEqual([campo, true]);
  }, 90_000);

  test('6: despesa de um mês paga em outro aparece nos dois, com as colunas certas; anulada e a pagar de outro mês, não', async () => {
    await lancar({ data: '2026-10-31', pagoEm: '2026-11-01', valorCentavos: 10000, metodo: 'pix', descricao: 'Diesel' });
    const anulada = await lancar({ data: '2026-10-31', pagoEm: '2026-11-01', valorCentavos: 700 });
    await enviar(`/financeiro/lancamentos/${anulada}/anular`, { motivo: 'Errado' });
    const comum = { Tipo: 'Despesa', Categoria: 'Combustível', Descrição: 'Diesel', Pessoa: '', Data: '31/10/2026', 'Pago em': '01/11/2026', Forma: 'Pix', Valor: '100,00', 'Receita do mês': '0,00', 'Entrou no caixa': '0,00' };
    expect((await conferir('2026-10')).lancamentos).toEqual([{ ...comum, 'Despesa do mês': '100,00', 'Saiu do caixa': '0,00' }]);
    expect((await conferir('2026-11')).lancamentos).toEqual([{ ...comum, 'Despesa do mês': '0,00', 'Saiu do caixa': '100,00' }]);
    expect((await conferir('2026-12')).lancamentos).toEqual([]);
  });

  test('compra trocada de preço vale pelo último; sem preço e anulada ficam fora; o estorno ao fornecedor volta no dia dele', async () => {
    em('2026-11-10T12:00:00Z');
    const compra = await coletar({ quantidade: 2.5, precoCentavos: 400 });
    await coletar({ precoCentavos: null });
    await anularColeta(await coletar());
    const pagamento = await pagarFornecedor(700, '2026-11-09');
    relogio.agora = SETE_HORAS;
    await trocarPreco(compra, 500);
    await estornarFornecedor(pagamento);
    const comum = { Categoria: '', Descrição: '', Pessoa: 'Seu Zé', 'Pago em': '09/11/2026', Forma: 'Cheque', Valor: '7,00', 'Receita do mês': '0,00', 'Despesa do mês': '0,00' };
    expect((await conferir('2026-11')).lancamentos).toEqual([
      { ...comum, Tipo: 'Compra da coleta', Descrição: '2,5 Kg de Tomate italiano', Data: '10/11/2026', 'Pago em': '', Forma: '', Valor: '12,50', 'Despesa do mês': '12,50', 'Entrou no caixa': '0,00', 'Saiu do caixa': '0,00' },
      { ...comum, Tipo: 'Pagamento a fornecedor', Data: '09/11/2026', 'Entrou no caixa': '0,00', 'Saiu do caixa': '7,00' },
    ]);
    expect((await conferir('2026-12')).lancamentos).toEqual([{ ...comum, Tipo: 'Estorno de pagamento a fornecedor', Data: '28/12/2026', 'Entrou no caixa': '7,00', 'Saiu do caixa': '0,00' }]);
  });

  test('outra receita e retirada, com o sócio', async () => {
    await lancar({ ...RECEITA(), data: '2026-12-01', valorCentavos: 30 });
    await lancar({ ...RETIRADA(), data: '2026-12-02', valorCentavos: 5000, metodo: 'dinheiro' });
    const { lancamentos } = await conferir('2026-12');
    expect(lancamentos.map((l) => [l.Tipo, l.Pessoa, l.Forma, l.Valor, l['Receita do mês'], l['Despesa do mês'], l['Entrou no caixa'], l['Saiu do caixa']])).toEqual([
      ['Outra receita', '', '', '0,30', '0,30', '0,00', '0,30', '0,00'],
      ['Retirada', 'Tio', 'Dinheiro', '50,00', '0,00', '0,00', '0,00', '50,00'],
    ]);
  });
});

describe('o que vai em cada arquivo', () => {
  test('notas: só as entregues, pela data da entrega, com o pago da hora e o aviso da RN51', async () => {
    await criarNota('2026-12-01');
    await criarNota('2026-12-31');
    await criarNota('2026-11-30');
    for (const status of ['aberta', 'confirmada', 'em_rota', 'cancelada']) await criarNota('2026-12-10', { status });
    const [, primeira] = await saldosDe();
    await receber(4000, [primeira]);
    // Entregue e depois corrigida para zero.
    const { id: zerada } = await criarNota('2026-12-31');
    await sql('update pedido_itens set qtd_entregue = 0 where pedido_id in (select id from pedidos where nota_id = $1)', [zerada]);
    const comum = { Cliente: 'Loja de Bia', Total: '100,00', Aviso: 'Controle interno, sem valor fiscal' };
    expect((await conferir('2026-12')).notas).toEqual([
      { ...comum, Número: '1', 'Data da entrega': '01/12/2026', Pago: '40,00', Falta: '60,00', Situação: 'Parcial' },
      { ...comum, Número: '2', 'Data da entrega': '31/12/2026', Pago: '0,00', Falta: '100,00', Situação: 'Pendente' },
      { ...comum, Número: expect.any(String), 'Data da entrega': '31/12/2026', Total: '0,00', Pago: '0,00', Falta: '0,00', Situação: 'Pago' },
    ]);
  });

  test('recebimentos: 23:59 do último dia é daquele mês; o estorno em outro mês é outra linha, com as notas que ele tinha pago', async () => {
    await criarNota('2026-11-01');
    await criarNota('2026-11-02');
    em('2026-12-01T02:59:59Z');
    const id = await receber(15000, await saldosDe(), 'cartao');
    em('2026-12-01T03:00:00Z');
    await receber(500, (await saldosDe()).slice(0, 1), 'dinheiro');
    em('2026-12-02T17:05:00Z');
    await estornar(id, 'Valor; errado');
    const cartao = { Cliente: 'Loja de Bia', Forma: 'Cartão', 'Recebido por': 'Tio', Notas: '1, 2' };
    expect((await conferir('2026-11')).recebimentos).toEqual([{ ...cartao, Tipo: 'Recebimento', Data: '30/11/2026', Hora: '23:59', Entrou: '150,00', Saiu: '0,00', 'Motivo do estorno': '' }]);
    expect((await conferir('2026-12')).recebimentos).toEqual([
      { ...cartao, Tipo: 'Recebimento', Data: '01/12/2026', Hora: '00:00', Forma: 'Dinheiro', Entrou: '5,00', Saiu: '0,00', Notas: '2', 'Motivo do estorno': '' },
      { ...cartao, Tipo: 'Estorno', Data: '02/12/2026', Hora: '14:05', Entrou: '0,00', Saiu: '150,00', 'Motivo do estorno': 'Valor; errado' },
    ]);
    // Recebido e estornado no mesmo mês: duas linhas.
    await estornar(await receber(100, (await saldosDe()).slice(0, 1)));
    expect((await conferir('2026-12')).recebimentos.map(({ Tipo }) => Tipo)).toEqual(['Recebimento', 'Estorno', 'Recebimento', 'Estorno']);
  });

  test('pedra: com itens e só com o total; a anulada fica fora', async () => {
    await vender({ pixCentavos: 1000, cartaoCentavos: 875, itens: [{ produtoUnidadeId: base.kg, quantidade: 2.5, precoCentavos: 750 }] });
    relogio.agora += 60_000;
    await vender({ dinheiroCentavos: 50000 });
    await anularVenda(await vender({ dinheiroCentavos: 999 }));
    const comum = { Data: '28/12/2026', 'Vendido por': 'Tio' };
    expect((await conferir('2026-12')).pedra).toEqual([
      { ...comum, Hora: '07:00', Pix: '10,00', Dinheiro: '0,00', Cartão: '8,75', Total: '18,75', Produtos: '2,5 Kg de Tomate italiano a 7,50' },
      { ...comum, Hora: '07:01', Pix: '0,00', Dinheiro: '500,00', Cartão: '0,00', Total: '500,00', Produtos: 'Só o total' },
    ]);
  });

  test('2: mês vazio traz os quatro, só com o cabeçalho, em bytes; o de hoje está aberto', async () => {
    const vazio = await exportar('2026-11');
    expect([vazio.mes, vazio.mesAberto, (await exportar('2026-12')).mesAberto]).toEqual(['2026-11', false, true]);
    expect(vazio.arquivos.map(({ nome, titulo, linhas }) => [nome, titulo, linhas])).toEqual([
      ['2026-11-notas.csv', 'Notas', 0], ['2026-11-recebimentos-e-estornos.csv', 'Recebimentos e estornos', 0], ['2026-11-vendas-na-pedra.csv', 'Vendas na pedra', 0], ['2026-11-lancamentos.csv', 'Lançamentos', 0],
    ]);
    const CABECALHOS = [
      'Número;Data da entrega;Cliente;Total;Pago;Falta;Situação;Aviso',
      'Tipo;Data;Hora;Cliente;Forma;Entrou;Saiu;Recebido por;Notas;Motivo do estorno',
      'Data;Hora;Pix;Dinheiro;Cartão;Total;Vendido por;Produtos',
      'Tipo;Categoria;Descrição;Pessoa;Data;Pago em;Forma;Valor;Receita do mês;Despesa do mês;Entrou no caixa;Saiu do caixa',
    ];
    const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
    for (const [i, { conteudo }] of vazio.arquivos.entries()) expect(Buffer.from(conteudo).toString('hex')).toBe(Buffer.concat([BOM, Buffer.from(`${CABECALHOS[i]}\r\n`)]).toString('hex'));
  });

  test('3 e 5: nome perigoso vira texto, na coluna certa; nenhum documento, telefone ou endereço vai', async () => {
    const nota = await criarNota('2026-12-10');
    await receber(100, [{ id: nota.id, saldoVistoCentavos: 10000 }]);
    await coletar();
    await pagarFornecedor(100, '2026-12-10');
    await vender({ pixCentavos: 100 });
    await lancar({ data: '2026-12-10', valorCentavos: 100, descricao: '+55 11' });
    for (const [nome, lido] of [['=SOMA(A1)', "'=SOMA(A1)"], ['João; "Filho"', 'João; "Filho"'], ['@a;"b"', `'@a;"b"`], ['Açaí\nLtda', 'Açaí\nLtda'], ['-1', "'-1"], ['\t=1', "'\t=1"]]) {
      await sql('update clientes set nome = $1', [nome]);
      const { notas, recebimentos, lancamentos } = await conferir('2026-12');
      expect([notas[0].Cliente, notas[0].Total, recebimentos[0].Cliente, recebimentos[0].Entrou]).toEqual([lido, '100,00', lido, '1,00']);
      expect(lancamentos[0].Descrição).toBe("'+55 11");
    }
    const { arquivos } = await exportar('2026-12');
    expect(arquivos.every(({ linhas }) => linhas > 0)).toBe(true);
    for (const { conteudo } of arquivos) for (const dado of DADOS_PESSOAIS) expect(conteudo).not.toContain(dado);
  });
});

test('4: o que é gravado durante a exportação não entra em nenhum arquivo, e entra em todos na seguinte', async () => {
  const nota = await criarNota('2026-12-10');
  let gravou = false;
  // Grava assim que a primeira consulta responde, antes das outras.
  const pool = {
    async connect() {
      const db = await banco.pool.connect();
      return new Proxy(db, {
        get(alvo, campo) {
          if (campo !== 'query') return typeof alvo[campo] === 'function' ? alvo[campo].bind(alvo) : alvo[campo];
          return async (...args) => {
            const resposta = await alvo.query(...args);
            if (!gravou && /from notas_resumo/.test(args[0])) {
              gravou = true;
              await receber(4000, [{ id: nota.id, saldoVistoCentavos: 10000 }]);
              await vender({ pixCentavos: 100 });
              await lancar({ data: '2026-12-10', valorCentavos: 100 });
            }
            return resposta;
          };
        },
      });
    },
  };
  const { arquivos } = await exportacaoService.exportar({ ...sistema.contexto, pool }, ids.admin, { mes: '2026-12' });
  expect([gravou, arquivos.map(({ linhas }) => linhas), lerCsv(arquivos[0].conteudo)[0].Pago]).toEqual([true, [1, 0, 0, 0], '0,00']);
  const depois = await conferir('2026-12');
  expect([depois.notas[0].Pago, depois.recebimentos.length, depois.pedra.length, depois.lancamentos.length]).toEqual(['40,00', 1, 1, 1]);
});

test('7: quem pode, e o mês ausente, errado ou futuro', async () => {
  const pedir = async (quem, consulta) => {
    const { status, body } = await pessoas[quem].chamar('get', `/financeiro/exportar${consulta}`);
    return [status, body.error?.code, body.error?.field];
  };
  for (const [quem, status, code] of [['ninguem', 401, 'SEM_SESSAO'], ['ana', 403, 'SEM_PERMISSAO'], ['cliente', 403, 'SEM_PERMISSAO']]) expect(await pedir(quem, '?mes=2026-12')).toEqual([status, code, undefined]);
  for (const consulta of ['', '?mes=']) expect(await pedir('admin', consulta)).toEqual([400, 'CAMPO_OBRIGATORIO', 'mes']);
  for (const mes of ['2026', '2026-13', '2026-1', '0000-01', '2026-12-01', 'x', '2026-11&mes=2026-12']) expect([mes, ...(await pedir('admin', `?mes=${mes}`))]).toEqual([mes, 400, 'CAMPO_INVALIDO', 'mes']);
  const futuro = await pessoas.admin.chamar('get', '/financeiro/exportar?mes=2027-01');
  expect([futuro.status, futuro.body.error]).toMatchObject([400, { code: 'DATA_INVALIDA', field: 'mes', message: 'Escolha até o mês de hoje.' }]);
  // 31/12, 23:59 em São Paulo, e o segundo seguinte.
  em('2027-01-01T02:59:59Z');
  expect((await pedir('admin', '?mes=2027-01'))[1]).toBe('DATA_INVALIDA');
  em('2027-01-01T03:00:00Z');
  expect((await exportar('2027-01')).mesAberto).toBe(true);
  expect((await pessoas.admin.chamar('get', '/financeiro/exportar?mes=2026-12')).headers['cache-control']).toBe('no-store');
});

test('mesmo com erro na rota, o banco não devolve lançamento, compra nem fornecedor a quem não é admin', async () => {
  await lancar({ data: '2026-12-10', valorCentavos: 100 });
  await coletar();
  await pagarFornecedor(100, '2026-12-10');
  expect((await exportar('2026-12')).arquivos[3].linhas).toBe(3);
  for (const quem of ['ana', 'cliente']) expect([quem, (await exportacaoService.exportar(sistema.contexto, ids[quem], { mes: '2026-12' })).arquivos[3].linhas]).toEqual([quem, 0]);
});
