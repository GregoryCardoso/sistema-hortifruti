// Apoio dos testes do Financeiro: um banco com pessoas, clientes, fornecedores e produtos, os fatos lançados pelas rotas e a conta à parte.
const { randomUUID } = require('crypto');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, ligar } = require('./loginApoio');
const { diaEmSaoPaulo } = require('../src/lib/datas');

// Dinheiro e quantidade em texto viram inteiros exatos, sem passar por número quebrado nem pelas contas do sistema.
const centavos = (texto) => BigInt(Number(texto).toFixed(2).replace('.', ''));
const milesimos = (texto) => BigInt(Number(texto).toFixed(3).replace('.', ''));
const vezes = (quantidade, preco) => (milesimos(quantidade) * centavos(preco) + 500n) / 1000n;
const somaDe = (lista, valor) => lista.reduce((total, linha) => total + valor(linha), 0n);

async function montar(relogio) {
  const banco = await criarBanco();
  const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;
  const sistema = await ligar(banco, relogio);
  const pessoas = { admin: await sistema.admin(), ninguem: sistema.navegador() };
  const ids = { admin: (await sql('select id from perfis'))[0].id };
  for (const [quem, dados] of [['ana', FUNCIONARIO], ['rui', { nome: 'Rui', telefone: '10900000003', papel: 'funcionario' }], ['tia', { nome: 'Tia', telefone: '10900000004', papel: 'admin' }]]) {
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(dados.telefone);
  }
  const lojas = {};
  const ruas = {};
  for (const [nome, telefone] of [['Bia', '10900000011'], ['Caio', '10900000012']]) {
    const dados = await sistema.comoCliente(nome, telefone);
    lojas[nome] = dados.clienteId;
    pessoas[nome] = await sistema.dentro(dados);
    ids[nome] = await sistema.idDe(telefone);
    ruas[nome] = (await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Rua A') returning id", [dados.clienteId]))[0].id;
  }
  const unidades = Object.fromEntries((await sql('select id, nome from unidades')).map(({ id, nome }) => [nome, id]));
  const categorias = Object.fromEntries((await sql('select id, nome from categorias_financeiras')).map(({ id, nome }) => [nome, id]));
  const vinculos = {};
  for (const [produto, unidade, conteudo] of [['Tomate', 'Caixa', '20 kg'], ['Tomate', 'Kg', null], ['Alface', 'Molho', null]]) {
    await sql('insert into produtos (nome) select $1 where not exists (select 1 from produtos where nome = $1)', [produto]);
    vinculos[`${produto} ${unidade}`] = (await sql('insert into produto_unidades (produto_id, unidade_id, conteudo) select id, $2, $3 from produtos where nome = $1 returning id', [produto, unidades[unidade], conteudo]))[0].id;
  }
  const fornecedores = {};
  for (const nome of ['João', 'Zé']) fornecedores[nome] = (await sql('insert into fornecedores (nome) values ($1) returning id', [nome]))[0].id;

  const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
  async function certo(res, status = 200) {
    const { status: veio, body } = await res;
    if (veio !== status || body.error) throw new Error(`Esperava ${status}, e veio ${veio}: ${JSON.stringify(body.error)}`);
    return body.data;
  }
  const ver = (url) => certo(chamar('admin', 'get', `/financeiro${url}`));

  // Direto no banco: o caminho até a entrega já tem os seus testes. Item: { v: 'Tomate Kg' } ou { nome, unidade }, com q, p em centavos e, se for o caso, `cancelado`.
  async function nota({ dia, status = 'entregue', loja = 'Bia', itens }) {
    const entregue = status === 'entregue';
    const [{ id, numero }] = await sql(
      `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_por, entregue_em, motivo_cancelamento, repetida_no_dia) values ($1, $2, $3, $4, $5, $6, $7, true) returning id, numero::int`,
      [lojas[loja], ruas[loja], dia, status, entregue ? ids.ana : null, entregue ? new Date(relogio.agora) : null, status === 'cancelada' ? 'x' : null]
    );
    const criados = [];
    for (const { v, nome, unidade, q, p, cancelado = false, situacao = 'ok' } of itens) {
      const [{ id: pedido }] = await sql('insert into pedidos (nota_id, criado_por, status, criado_em) values ($1, $2, $3, $4) returning id', [id, ids[loja], cancelado ? 'cancelado' : 'enviado', new Date(relogio.agora)]);
      const [{ id: item }] = await sql(
        `insert into pedido_itens (pedido_id, produto_unidade_id, nome_digitado, unidade_digitada_id, nome, unidade, situacao, qtd_pedida, qtd_entregue, preco_unitario)
         values ($1, $2, $3, $4, $5, $6, $7, 5, $8, $9::numeric / 100) returning id`,
        [pedido, v ? vinculos[v] : null, nome ?? null, unidade ? unidades[unidade] : null, nome ?? v.split(' ')[0], unidade ?? v.split(' ')[1], situacao, q, p]
      );
      criados.push(item);
    }
    return { id, numero, loja, itens: criados };
  }
  const saldoDe = async (id) => Number((await sql('select (saldo * 100)::int as saldo from notas_resumo where id = $1', [id]))[0].saldo);
  async function receber(quem, notas, valorCentavos, metodo = 'pix') {
    const vistas = [];
    for (const { id } of notas) vistas.push({ id, saldoVistoCentavos: await saldoDe(id) });
    return (await certo(chamar(quem, 'post', '/pagamentos', { id: randomUUID(), clienteId: lojas[notas[0].loja], valorCentavos, metodo, notas: vistas }), 201)).pagamento.id;
  }
  const creditoDe = async (loja) => Number((await sql('select (coalesce(sum(sobra), 0) * 100)::int as c from pagamentos_resumo where cliente_id = $1', [lojas[loja]]))[0].c);
  const usarCredito = async (uma) =>
    certo(chamar('admin', 'post', '/pagamentos/credito', { id: randomUUID(), clienteId: lojas[uma.loja], creditoVistoCentavos: await creditoDe(uma.loja), notas: [{ id: uma.id, saldoVistoCentavos: await saldoDe(uma.id) }] }), 201);
  const estornar = async (id) =>
    certo(chamar('admin', 'post', `/pagamentos/${id}/estornar`, { motivo: 'Errado', aplicacoesVistas: (await sql('select id from pagamento_notas where pagamento_id = $1 and desfeita_em is null', [id])).map((x) => x.id) }));

  // Com itens, `formas` precisa bater com a soma deles. Item como o da nota.
  async function vender(quem, formas, itens) {
    const id = randomUUID();
    const dela = itens?.map(({ v, nome, unidade, q, p }) => ({ ...(v ? { produtoUnidadeId: vinculos[v] } : { nome, unidadeId: unidades[unidade] }), quantidade: q, precoCentavos: p }));
    await certo(chamar(quem, 'post', '/vendas-pedra', { id, pessoaId: ids[quem], haSegundos: 0, ...formas, ...(dela && { itens: dela }) }), 201);
    return id;
  }
  const anularVenda = (id) => certo(chamar('admin', 'post', `/vendas-pedra/${id}/anular`, { motivo: 'Errado' }));

  async function lancar(tipo, valorCentavos, dados = {}) {
    const nomes = { despesa: 'Combustível', receita_avulsa: 'Outras receitas', retirada: 'Retirada de sócio' };
    const corpo = { id: randomUUID(), tipo, categoriaId: categorias[nomes[tipo]], valorCentavos, data: diaEmSaoPaulo(relogio.agora), ...(tipo === 'retirada' && { socioId: ids.tia }), ...dados };
    return (await certo(chamar('admin', 'post', '/financeiro/lancamentos', corpo), 201)).lancamento;
  }
  const anularLancamento = (id) => certo(chamar('admin', 'post', `/financeiro/lancamentos/${id}/anular`, { motivo: 'Errado' }));
  const pagarDespesa = (id, pagoEm = diaEmSaoPaulo(relogio.agora)) => certo(chamar('admin', 'post', `/financeiro/lancamentos/${id}/pagar`, { pagoEm }));

  async function coletar(quantidade, precoCentavos = null, fornecedor = 'João') {
    const corpo = { id: randomUUID(), pessoaId: ids.admin, fornecedorId: fornecedores[fornecedor], quantidade, haSegundos: 0, produtoUnidadeId: vinculos['Tomate Kg'], ...(precoCentavos !== null && { precoCentavos }) };
    return (await certo(chamar('admin', 'post', '/coleta/lancamentos', corpo), 201)).lancamento.id;
  }
  const anularColeta = (id) => certo(chamar('admin', 'post', `/coleta/lancamentos/${id}/anular`, { motivo: 'Errado' }));
  const pagarFornecedor = async (valorCentavos, fornecedor = 'João') => ({
    fornecedor,
    id: (await certo(chamar('admin', 'post', `/fornecedores/${fornecedores[fornecedor]}/pagamentos`, { id: randomUUID(), valorCentavos, metodo: 'cheque', pagoEm: diaEmSaoPaulo(relogio.agora) }), 201)).pagamento.id,
  });
  const estornarFornecedor = ({ id, fornecedor }) => certo(chamar('admin', 'post', `/fornecedores/${fornecedores[fornecedor]}/pagamentos/${id}/estornar`, { motivo: 'Errado' }));

  // As linhas como estão nas tabelas, sem visão nem função do banco.
  async function linhasCruas() {
    const ler = (tabela) => sql(`select * from ${tabela}`);
    return {
      itens: await sql('select i.*, p.nota_id, p.status as pedido, p.criado_em, n.status as nota, n.data_entrega as data, n.cliente_id from pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id'),
      pagamentos: await ler('pagamentos'), aplicacoes: await ler('pagamento_notas'), vendas: await ler('vendas_pedra'), itensPedra: await ler('venda_pedra_itens'),
      lancamentos: await ler('lancamentos'), coletas: await ler('coletas'), precos: await ler('coleta_precos'), pagosFornecedor: await ler('pagamentos_fornecedor'),
    };
  }
  const limpar = () => sql('truncate lancamentos, coletas, encomendas, pagamentos_fornecedor, vendas_pedra, notas, pagamentos cascade');
  async function desligar() {
    await sistema.desligar();
    await banco.apagar();
  }
  return {
    anularColeta, anularLancamento, anularVenda, banco, certo, chamar, coletar, creditoDe, desligar, estornar, estornarFornecedor, fornecedores, ids, lancar, limpar, linhasCruas, lojas,
    nota, pagarDespesa, pagarFornecedor, pessoas, receber, saldoDe, sql, usarCredito, ver, vender, vinculos,
  };
}

const noPeriodo = ([inicio, fim]) => {
  const dentro = (dia) => dia !== null && dia >= inicio && dia <= fim;
  return { dentro, noDia: (instante) => instante !== null && dentro(diaEmSaoPaulo(instante)) };
};

// O sorteio que se repete, para dar para refazer um erro.
function criarSorteio(semente) {
  let atual = semente;
  const sortear = (n) => {
    atual = (atual * 1103515245 + 12345) % 2147483648;
    return Math.floor((atual / 2147483648) * n);
  };
  return { sortear, umDe: (lista) => lista[sortear(lista.length)] };
}

// 300 ações sorteadas, de outubro a 28 de dezembro de 2026, por várias pessoas e em horas dos dois lados da meia-noite. `conferir` roda a cada 50.
async function sortearAcoes(f, relogio, ate, conferir) {
  const { sortear, umDe } = criarSorteio(20261231);
  const feitos = { notas: [], recebidos: [], vendas: [], lancados: [], coletas: [], pagos: [] };
  const contagem = {};
  const item = () => ({ ...umDe([{ v: 'Tomate Caixa' }, { v: 'Tomate Kg' }, { v: 'Alface Molho' }, { nome: umDe(['Jiló', 'jilo ', 'JILÓ']), unidade: 'Kg' }]), q: (1 + sortear(5000)) / 1000, p: sortear(9000) });
  const itemInteiro = () => ({ ...umDe([{ v: 'Tomate Caixa' }, { v: 'Alface Molho' }, { nome: 'Jiló', unidade: 'Caixa' }]), q: 1 + sortear(5), p: 1 + sortear(9000) });
  const equipe = () => umDe(['admin', 'tia', 'ana', 'rui']);
  const metodo = () => umDe(['pix', 'dinheiro', 'cartao']);
  // Uma nota com saldo, ou nada a fazer.
  async function comSaldo() {
    for (const uma of [...feitos.notas].reverse()) if ((await f.saldoDe(uma.id)) > 0) return uma;
    return null;
  }
  const acoes = {
    async nota() {
      const status = umDe(['entregue', 'entregue', 'entregue', 'em_rota', 'cancelada']);
      const nova = await f.nota({
        dia: diaEmSaoPaulo(relogio.agora - sortear(5) * 24 * 60 * 60 * 1000), status, loja: umDe(['Bia', 'Caio']), itens: [item(), item(), { ...item(), cancelado: true }, { ...item(), q: 0 }],
      });
      if (status === 'entregue') feitos.notas.push(nova);
    },
    async receber() {
      const uma = await comSaldo();
      if (uma) feitos.recebidos.push(await f.receber(equipe(), [uma], Math.max(1, Math.round(((await f.saldoDe(uma.id)) * (1 + sortear(15))) / 10)), metodo()));
    },
    async usarCredito() {
      for (const uma of feitos.notas) {
        if ((await f.saldoDe(uma.id)) > 0 && (await f.creditoDe(uma.loja)) > 0) return f.usarCredito(uma);
      }
      return null;
    },
    estornar: async () => feitos.recebidos.length > 0 && f.estornar(umDe(feitos.recebidos)),
    venderComItens: async () => {
      const itens = [itemInteiro(), itemInteiro()];
      const total = itens.reduce((soma, { q, p }) => soma + q * p, 0);
      const pixCentavos = sortear(total);
      feitos.vendas.push(await f.vender(equipe(), { pixCentavos, dinheiroCentavos: total - pixCentavos }, itens));
    },
    venderSoTotal: async () => feitos.vendas.push(await f.vender(equipe(), { pixCentavos: sortear(5000), dinheiroCentavos: sortear(5000), cartaoCentavos: 1 + sortear(5000) })),
    anularVenda: async () => feitos.vendas.length > 0 && f.anularVenda(umDe(feitos.vendas)),
    async lancar() {
      const [tipo, dados] = umDe([['despesa', {}], ['despesa', { pagoEm: diaEmSaoPaulo(relogio.agora) }], ['receita_avulsa', {}], ['retirada', {}], ['retirada', { socioId: f.ids.admin }]]);
      const { id } = await f.lancar(tipo, 1 + sortear(90000), dados);
      feitos.lancados.push({ id, aPagar: tipo === 'despesa' && !dados.pagoEm });
    },
    async pagarDespesa() {
      const uma = feitos.lancados.find(({ aPagar }) => aPagar);
      if (!uma) return;
      uma.aPagar = false;
      await f.pagarDespesa(uma.id);
    },
    async anularLancamento() {
      if (feitos.lancados.length === 0) return;
      const uma = umDe(feitos.lancados);
      uma.aPagar = false;
      await f.anularLancamento(uma.id);
    },
    coletar: async () => feitos.coletas.push(await f.coletar((1 + sortear(5000)) / 1000, sortear(4) ? sortear(10000) : null, umDe(['João', 'Zé']))),
    anularColeta: async () => feitos.coletas.length > 0 && f.anularColeta(umDe(feitos.coletas)),
    pagarFornecedor: async () => feitos.pagos.push(await f.pagarFornecedor(1 + sortear(20000), umDe(['João', 'Zé']))),
    estornarFornecedor: async () => feitos.pagos.length > 0 && f.estornarFornecedor(umDe(feitos.pagos)),
  };
  const nomes = Object.keys(acoes);
  for (let i = 1; i <= 300; i += 1) {
    const qual = umDe([...nomes, 'nota', 'nota', 'receber', 'receber']);
    contagem[qual] = (contagem[qual] ?? 0) + 1;
    await acoes[qual]();
    if (i % 50 === 0) await conferir();
    // As sessões valem 30 dias sem uso: o relógio anda aos poucos.
    const proximo = sortear(14) * 60 * 60 * 1000;
    if (relogio.agora + proximo < ate) relogio.agora += proximo;
  }
  const poucas = nomes.filter((nome) => !(contagem[nome] > 5));
  if (poucas.length > 0) throw new Error(`O sorteio quase não fez: ${poucas.join(', ')}`);
}

module.exports = { centavos, montar, noPeriodo, somaDe, sortearAcoes, vezes };
