// Etapa 1.13b, critérios 1 a 4 e 8: GET /minhas-entregas. A conta é a do dono, só o próprio fornecedor vê, e nada do que é interno sai.
const { randomUUID } = require('crypto');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, ligar } = require('./loginApoio');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const relogio = { agora: Date.parse('2026-12-28T10:00:00Z') };
const NOMES = ['João', 'Pedro'];
const pessoas = {};
const ids = {};
const fornecedores = {};
let banco;
let sistema;
let kg;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const dadosDe = (res) => {
  expect([res.status, res.body.error]).toEqual([expect.any(Number), undefined]);
  return res.body.data;
};
const minhas = async (quem, busca = '') => dadosDe(await pessoas[quem].chamar('get', `/minhas-entregas${busca}`));
const conta = async (nome, busca = '') => dadosDe(await pessoas.admin.chamar('get', `/fornecedores/${fornecedores[nome]}/conta${busca}`));

// Direto no banco, para escolher a hora. `preco` em reais.
async function coletar(nome, { quantidade = 10, preco, em = new Date(relogio.agora), produto = 'Tomate', conteudo = null, anulada = false } = {}) {
  const [{ id }] = await sql(
    `insert into coletas (unidade_digitada_id, nome, unidade, conteudo, quantidade, fornecedor_id, lancado_por, lancado_em, anulado_por, anulado_em, motivo_anulacao)
     values ($1, $2, 'Kg', $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
    [kg, produto, conteudo, quantidade, fornecedores[nome], ids.funcionario, em, ...(anulada ? [ids.admin, em, 'MOTIVO-ANULACAO'] : [null, null, null])]
  );
  if (preco !== undefined) await sql('insert into coleta_precos (coleta_id, preco_unitario, definido_por) values ($1, $2, $3)', [id, preco, ids.admin]);
  return id;
}
const pagar = (nome, valorCentavos, pagoEm = '2026-12-28', metodo = 'pix') =>
  pessoas.admin.chamar('post', `/fornecedores/${fornecedores[nome]}/pagamentos`, { id: randomUUID(), valorCentavos, metodo, pagoEm });

beforeEach(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  pessoas.funcionario = await sistema.dentro({ ...FUNCIONARIO, nome: 'AUTOR-DA-COLETA' });
  ids.funcionario = await sistema.idDe(FUNCIONARIO.telefone);
  pessoas.cliente = await sistema.dentro(await sistema.comoCliente('CLIENTE-SECRETO', '10900000004'));
  kg = (await sql("select id from unidades where nome = 'Kg'"))[0].id;
  for (const [i, nome] of NOMES.entries()) {
    fornecedores[nome] = (await sql("insert into fornecedores (nome, telefone, documento) values ($1, '10977770000', $2) returning id", [nome, `DOC-DE-${nome}`]))[0].id;
    pessoas[nome] = await sistema.dentro({ nome: `Pessoa ${nome}`, telefone: `1090000001${i}`, papel: 'fornecedor', fornecedorId: fornecedores[nome] });
  }
});
afterEach(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});

test('1: depois de 300 ações sorteadas, os quatro números são os do dono, e as listas de todos os meses somam os totais', async () => {
  // Sorteio que se repete: a mesma semente dá a mesma sequência.
  let semente = 20261228;
  const sortear = (n) => (semente = (semente * 1103515245 + 12345) % 2147483648) % n;
  const coletas = { João: [], Pedro: [] };
  const pagamentos = { João: [], Pedro: [] };
  for (let i = 0; i < 300; i += 1) {
    const nome = NOMES[sortear(2)];
    const [coleta, pagamento] = [coletas[nome], pagamentos[nome]].map((lista) => lista[sortear(lista.length || 1)]);
    const acao = sortear(6);
    const dia = `2026-${String(10 + sortear(3)).padStart(2, '0')}-${String(1 + sortear(28)).padStart(2, '0')}`;
    if (acao <= 1 || !coleta) {
      coletas[nome].push(await coletar(nome, { quantidade: (1 + sortear(9999)) / 1000, em: `${dia}T02:30:00Z`, ...(sortear(3) && { preco: (sortear(9999) / 100).toFixed(2) }) }));
    } else if (acao === 2) {
      await sql('update coleta_precos set trocado_em = now() where coleta_id = $1 and trocado_em is null', [coleta]);
      await sql('insert into coleta_precos (coleta_id, preco_unitario, definido_por) values ($1, $2, $3)', [coleta, (sortear(9999) / 100).toFixed(2), ids.admin]);
    } else if (acao === 3) {
      await sql("update coletas set anulado_em = now(), anulado_por = $2, motivo_anulacao = 'x' where id = $1 and anulado_em is null", [coleta, ids.admin]);
    } else if (acao === 4 || !pagamento) {
      pagamentos[nome].push(dadosDe(await pagar(nome, 1 + sortear(50000), dia, ['pix', 'dinheiro', 'cartao', 'cheque'][sortear(4)])).pagamento.id);
    } else {
      dadosDe(await pessoas.admin.chamar('post', `/fornecedores/${fornecedores[nome]}/pagamentos/${pagamento}/estornar`, { motivo: 'x' }));
    }
    const [dele, doDono] = [await minhas(nome), await conta(nome)];
    expect([i, dele.entregueCentavos, dele.recebidoCentavos, dele.aReceberCentavos, dele.semPreco]).toEqual([
      i, doDono.compradoCentavos, doDono.pagoCentavos, doDono.faltaPagarCentavos, doDono.semPreco,
    ]);
    expect(dele.meses).toEqual(doDono.meses);
  }
  for (const nome of NOMES) {
    const { meses, entregueCentavos, recebidoCentavos, semPreco } = await minhas(nome);
    let [entregue, recebido, faltando] = [0, 0, 0];
    for (const mes of meses) {
      const [dele, doDono] = [await minhas(nome, `?mes=${mes}`), await conta(nome, `?mes=${mes}`)];
      expect(dele.entregas.map(({ id }) => id)).toEqual(doDono.lancamentos.map(({ id }) => id));
      expect(dele.recebimentos.map(({ id }) => id).sort()).toEqual(doDono.pagamentos.map(({ id }) => id).sort());
      expect([...dele.entregas.map(({ dia }) => dia), ...dele.recebimentos.map(({ pagoEm }) => pagoEm)].every((dia) => dia.startsWith(mes))).toBe(true);
      for (const e of dele.entregas) {
        entregue += e.totalCentavos ?? 0;
        if (!e.anulada && e.precoCentavos === null) faltando += 1;
      }
      for (const r of dele.recebimentos) if (!r.estornado) recebido += r.valorCentavos;
    }
    expect([nome, entregue, recebido, faltando]).toEqual([nome, entregueCentavos, recebidoCentavos, semPreco]);
  }
}, 60000);

test('2 e 3: só os campos combinados, e nada de autor, motivo, encomenda, cliente, documento ou outro fornecedor', async () => {
  await coletar('João', { preco: '40.00', conteudo: '20 kg' });
  await coletar('João', { produto: 'Jiló', quantidade: 3.5 });
  await coletar('João', { produto: 'Alface', preco: '77.77', anulada: true });
  await coletar('João', { produto: 'Couve', preco: '0.00' });
  await coletar('Pedro', { produto: 'PRODUTO-DO-PEDRO', preco: '99.99' });
  await sql(
    `insert into encomendas (id, fornecedor_id, unidade_digitada_id, nome, unidade, quantidade, encomendado_por, cancelado_por, cancelado_em, motivo_cancelamento)
     values (gen_random_uuid(), $1, $2, 'ENCOMENDA-SECRETA', 'Kg', 5, $3, $3, now(), 'MOTIVO-ENCOMENDA')`,
    [fornecedores['João'], kg, ids.admin]
  );
  await pagar('João', 30000, '2026-12-27', 'cheque');
  const { pagamento } = dadosDe(await pagar('João', 1234));
  await pessoas.admin.chamar('post', `/fornecedores/${fornecedores['João']}/pagamentos/${pagamento.id}/estornar`, { motivo: 'MOTIVO-ESTORNO' });
  await pagar('Pedro', 5555);

  const dele = await minhas('João');
  const { entregas, recebimentos, ...resto } = dele;
  // `toEqual` com a chave dita: campo a mais falha.
  expect(resto).toEqual({
    hoje: '2026-12-28', fornecedor: 'João', entregueCentavos: 40000, recebidoCentavos: 30000, aReceberCentavos: 10000, semPreco: 1, mes: '2026-12', meses: ['2026-12'],
  });
  const id = expect.any(String);
  const comum = { id, dia: '2026-12-28', unidade: 'Kg', conteudo: null, quantidade: 10, anulada: false };
  const porNome = (a, b) => a.nome.localeCompare(b.nome);
  expect([...entregas].sort(porNome)).toEqual([
    { ...comum, nome: 'Alface', precoCentavos: null, totalCentavos: null, anulada: true },
    { ...comum, nome: 'Couve', precoCentavos: 0, totalCentavos: 0 },
    { ...comum, nome: 'Jiló', quantidade: 3.5, precoCentavos: null, totalCentavos: null },
    { ...comum, nome: 'Tomate', conteudo: '20 kg', precoCentavos: 4000, totalCentavos: 40000 },
  ]);
  expect(recebimentos).toEqual([
    { id, pagoEm: '2026-12-28', valorCentavos: 1234, metodo: 'pix', estornado: true },
    { id, pagoEm: '2026-12-27', valorCentavos: 30000, metodo: 'cheque', estornado: false },
  ]);
  const texto = JSON.stringify(dele);
  for (const segredo of ['AUTOR', 'Tio', 'MOTIVO', 'ENCOMENDA', 'CLIENTE', 'DOC-DE', 'Pedro', 'PEDRO', '7777', '9999', '5555', ids.admin, ids.funcionario, ...Object.values(fornecedores)]) {
    expect([segredo, texto.includes(segredo)]).toEqual([segredo, false]);
  }
});

test('o mês é o do dia da coleta em São Paulo, e mês vazio traz só os totais', async () => {
  // 30/11, 23:59, e 01/12, 00:00.
  await coletar('João', { produto: 'Novembro', preco: '1.00', em: '2026-12-01T02:59:59Z' });
  await coletar('João', { produto: 'Dezembro', preco: '2.00', em: '2026-12-01T03:00:00Z' });
  const nomes = async (busca) => (await minhas('João', busca)).entregas.map(({ nome, dia }) => [nome, dia]);
  expect(await nomes('')).toEqual([['Dezembro', '2026-12-01']]);
  expect(await nomes('?mes=2026-11')).toEqual([['Novembro', '2026-11-30']]);
  expect(await minhas('João', '?mes=2025-01')).toMatchObject({ mes: '2025-01', meses: ['2026-12', '2026-11'], entregueCentavos: 3000, entregas: [], recebimentos: [] });
});

test('4 e 8: mês errado e qualquer outro campo são recusados, e só o fornecedor entra', async () => {
  for (const mes of ['2026-13', '2026-1', '0000-01', 'x', '']) expect([mes, ...erroDe(await pessoas['João'].chamar('get', `/minhas-entregas?mes=${mes}`))]).toEqual([mes, 400, 'CAMPO_INVALIDO', 'mes']);
  for (const campo of ['fornecedor', 'id', 'fornecedorId']) {
    expect(erroDe(await pessoas['João'].chamar('get', `/minhas-entregas?${campo}=${fornecedores.Pedro}`)).slice(0, 2)).toEqual([400, 'CAMPO_DESCONHECIDO']);
  }
  for (const quem of ['admin', 'funcionario', 'cliente']) expect([quem, ...erroDe(await pessoas[quem].chamar('get', '/minhas-entregas'))]).toEqual([quem, 403, 'SEM_PERMISSAO', undefined]);
  expect(erroDe(await sistema.navegador().chamar('get', '/minhas-entregas'))).toEqual([401, 'SEM_SESSAO', undefined]);
});
