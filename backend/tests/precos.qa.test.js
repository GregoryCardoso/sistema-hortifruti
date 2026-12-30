// Fatia 1.5 por outro caminho: contas refeitas à parte em notas sorteadas, isolamento lido direto no banco, falha no meio da gravação,
// espera longa pela trava e acesso perdido. O caminho comum e as corridas estão em precos.test.js.
const { randomUUID } = require('crypto');
const { lerComo } = require('../src/config/transacao');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, ligar, semIds } = require('./loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const TRAVA = 20261230;
const relogio = { agora: INICIO };
let banco;
let sistema;
const pessoas = {};
const ids = {};
const lojas = {};
const ruas = {};
const unidades = {};
const vinculos = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  ids.funcionario = await sistema.idDe(FUNCIONARIO.telefone);
  pessoas.outroAdmin = await sistema.dentro({ nome: 'Segundo admin', telefone: '10950000009', papel: 'admin' });
  ids.outroAdmin = await sistema.idDe('10950000009');
  pessoas.ninguem = sistema.navegador();
  for (const [i, quem] of ['A', 'B', 'C'].entries()) {
    const telefone = `1097000000${i}`;
    lojas[quem] = (await sql('insert into clientes (nome, telefone, documento) values ($1, $2, $3) returning id', [`Loja ${quem}`, `109800000${i}0`, `SEGREDO-${quem}`]))[0].id;
    pessoas[quem] = await sistema.dentro({ nome: `Pessoa ${quem}`, telefone, papel: 'cliente', clienteId: lojas[quem] });
    ids[quem] = await sistema.idDe(telefone);
    ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `Rua de ${quem}`]))[0].id;
  }
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql('truncate produtos, notas cascade');
  for (const [nome, unidade] of [['Tomate', 'Kg'], ['Couve', 'Molho'], ['Jiló', 'Caixa']]) await criarProduto(nome, unidade);
});
afterEach(() => jest.restoreAllMocks());

async function criarProduto(nome, unidade) {
  const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
  vinculos[nome] = (await sql('insert into produto_unidades (produto_id, unidade_id, principal) values ($1, $2, true) returning id', [id, unidades[unidade]]))[0].id;
}
const precificar = (nome, valor, loja = null, em = INICIO - 1000) =>
  sql('insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por) values ($1, $2, $3, $4, $5)', [vinculos[nome], loja, valor, new Date(em), ids.admin]);
const item = (nome, quantidade = 1, precoCentavos) => ({ produtoUnidadeId: vinculos[nome], quantidade, ...(precoCentavos !== undefined && { precoCentavos }) });
const corpo = (dados, quem = 'A') => ({ id: randomUUID(), dataEntrega: '2026-12-28', enderecoId: ruas[quem], itens: [], itensDigitados: [], ...dados });
const enviar = (dados, quem = 'A') => pessoas[quem].chamar('post', '/pedidos', dados);
async function pedir(dados, quem = 'A') {
  const res = await enviar(corpo(dados, quem), quem);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data.pedido;
}
const ver = async ({ id }, quem = 'A') => (await pessoas[quem].chamar('get', `/pedidos/${id}`)).body.data.pedido;
const preco = (nome, valorCentavos, vistoCentavos) => ({ produtoUnidadeId: vinculos[nome], valorCentavos, ...(vistoCentavos !== undefined && { vistoCentavos }) });
function lancar(precos, quem = 'admin') {
  relogio.agora += 1000;
  return pessoas[quem].chamar('post', '/precos', { precos });
}
const listar = async () => (await pessoas.admin.chamar('get', '/precos')).body.data;
const definir = (id, valorCentavos, quem = 'admin') => pessoas[quem].chamar('post', `/precos/itens/${id}`, { valorCentavos });
async function avulso(quem = 'A', quantidade = 2) {
  const pedido = await pedir({ itensDigitados: [{ nome: 'gilo', unidadeId: unidades.Kg, quantidade }] }, quem);
  expect((await pessoas.admin.chamar('post', `/itens-aguardando/${pedido.itens[0].id}/aceitar`, { versao: 1 })).status).toBe(200);
  return { pedido, id: pedido.itens[0].id };
}
const erroDe = ({ status, body }) => [status, body.error?.code];
const codigo = ({ body }) => body.error?.code ?? 'ok';
const doCatalogo = async (nome, quem) => (await pessoas[quem].chamar('get', '/catalogo')).body.data.produtos.find((p) => p.nome === nome).unidades[0].precoCentavos;
const espiarErros = () => jest.spyOn(console, 'error').mockImplementation(() => {});

async function esperarPresos(quantos) {
  const fim = Date.now() + 5000;
  while (Date.now() < fim) {
    const presos = await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
    if (presos.length >= quantos) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantos} à espera.`);
}
// Segura `trava` em uma transação de fora, põe as ações na fila nesta ordem e solta.
async function emFila(trava, acoes) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query(trava);
    const respostas = [];
    for (const [i, acao] of acoes.entries()) {
      respostas.push(acao().then((r) => r));
      await esperarPresos(i + 1);
    }
    await db.query('commit');
    return await Promise.all(respostas);
  } finally {
    db.release(true);
  }
}

// O sorteio é sempre o mesmo: a falha se repete.
function sorteador(semente) {
  let s = semente;
  return (n) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return Math.floor((s / 2147483648) * n);
  };
}

test('2, 3 e 4: em 120 notas sorteadas, só muda o que deve, cada item com o preço do seu cliente, e o total é o mesmo na conta à parte, na API e em notas_resumo', async () => {
  const sortear = sorteador(7);
  const NOMES = ['Tomate', 'Couve', 'Jiló'];
  await precificar('Tomate', '3.33', lojas.A);
  await precificar('Couve', '0.07', lojas.B);
  await precificar('Couve', '9.99', lojas.B, INICIO - 5000);
  const proprio = { A: { Tomate: 333 }, B: { Couve: 7 }, C: {} };
  const STATUS = ['aberta', 'aberta', 'aberta', 'confirmada', 'em_rota', 'entregue', 'cancelada'];
  const linhas = [];
  for (let n = 0; n < 120; n += 1) {
    const quem = 'ABC'[n % 3];
    const status = STATUS[sortear(STATUS.length)];
    const dia = new Date(Date.UTC(2026, 11, 10 + Math.floor(n / 3))).toISOString().slice(0, 10);
    const [{ id: notaId }] = await sql(
      `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_por, entregue_em, motivo_cancelamento)
       values ($1, $2, $3, $4::text::status_nota, case when $4::text = 'entregue' then $5::uuid end, case when $4::text = 'entregue' then now() end, case when $4::text = 'cancelada' then 'x' end) returning id`,
      [lojas[quem], ruas[quem], dia, status, ids.admin]
    );
    for (let p = 0; p < 2; p += 1) {
      const enviado = sortear(4) > 0;
      const [{ id: pedidoId }] = await sql('insert into pedidos (nota_id, status, criado_por) values ($1, $2, $3) returning id', [notaId, enviado ? 'enviado' : 'cancelado', ids[quem]]);
      for (let i = 0; i < 3; i += 1) {
        const nome = NOMES[sortear(3)];
        const situacao = ['ok', 'ok', 'ok', 'aguardando', 'recusado'][sortear(5)];
        const milesimos = situacao === 'recusado' || sortear(6) === 0 ? 0 : 1 + sortear(5000);
        const antes = [null, null, 0, 1234][sortear(4)];
        const [{ id }] = await sql(
          `insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, situacao, qtd_pedida, qtd_entregue, preco_unitario) values ($1, $2, $3, 'x', $4::situacao_item, 5, $5::numeric / 1000, $6::numeric / 100) returning id`,
          [pedidoId, vinculos[nome], nome, situacao, milesimos, antes]
        );
        linhas.push({ id, quem, notaId, pedidoId, status, enviado, nome, situacao, milesimos, antes });
      }
    }
  }
  const GERAL = { Tomate: 455, Couve: 250 };
  const falta = (l) => l.status === 'aberta' && l.enviado && l.situacao === 'ok' && l.milesimos > 0 && l.antes === null;
  const esperados = linhas.filter((l) => falta(l) && l.nome in GERAL);
  // O sorteio cobre os dois casos.
  expect(esperados.length).toBeGreaterThan(20);
  expect(esperados.filter((l) => l.nome in proprio[l.quem]).length).toBeGreaterThan(3);
  expect(Object.fromEntries((await listar()).precos.map((p) => [p.nome, p.itensSemPreco]))).toEqual(Object.fromEntries(NOMES.map((nome) => [nome, linhas.filter((l) => falta(l) && l.nome === nome).length])));

  const versoes = await sql('select id, versao from pedidos order by id');
  expect((await lancar([preco('Tomate', GERAL.Tomate), preco('Couve', GERAL.Couve)])).body.data).toEqual({ precosSalvos: 2, itensPreenchidos: esperados.length });
  const depois = (l) => (esperados.includes(l) ? (proprio[l.quem][l.nome] ?? GERAL[l.nome]) : l.antes);
  const noBanco = new Map((await sql('select id, (preco_unitario * 100)::int as preco, (qtd_entregue * 1000)::int as qtd, situacao from pedido_itens')).map((i) => [i.id, [i.preco, i.qtd, i.situacao]]));
  expect(linhas.filter((l) => JSON.stringify(noBanco.get(l.id)) !== JSON.stringify([depois(l), l.milesimos, l.situacao]))).toEqual([]);
  // RN04: preencher não é alterar.
  expect(await sql('select id, versao from pedidos order by id')).toEqual(versoes);

  // Milésimos vezes centavos em inteiros, com a metade para cima.
  const subtotal = (l) => Math.floor((l.milesimos * (depois(l) ?? 0) + 500) / 1000);
  const contar = (quais) => ({ total: quais.reduce((s, l) => s + subtotal(l), 0), pendencias: quais.filter((l) => l.situacao === 'aguardando' || (l.milesimos > 0 && depois(l) === null)).length });
  const resumo = new Map((await sql('select id, (total * 100)::int as total, pendencias::int from notas_resumo')).map(({ id, ...r }) => [id, r]));
  const porNota = Map.groupBy(linhas, (l) => l.notaId);
  for (const [notaId, quais] of porNota) {
    if (quais[0].status !== 'aberta') continue;
    const conta = contar(quais.filter((l) => l.enviado));
    expect([notaId, resumo.get(notaId).total]).toEqual([notaId, conta.total]);
    expect([notaId, resumo.get(notaId).pendencias]).toEqual([notaId, conta.pendencias]);
    const pedidos = [...new Set(quais.filter((l) => l.enviado).map((l) => l.pedidoId))];
    const daApi = await Promise.all(pedidos.map((id) => ver({ id }, quais[0].quem)));
    expect([notaId, daApi.reduce((s, p) => s + p.totalCentavos, 0)]).toEqual([notaId, conta.total]);
  }
}, 60000);

describe('isolamento do preço próprio (RN14)', () => {
  test('o de A nunca aparece para B, para o funcionário nem na tela do admin, e o lançamento não o toca', async () => {
    await precificar('Tomate', '6.66', lojas.A);
    const linhaDeA = () => sql('select * from precos where cliente_id is not null');
    const antes = await linhaDeA();
    const deB = await pedir({ itens: [item('Tomate')] }, 'B');
    await sql("update pedido_itens set preco_unitario = null");
    const deA = await pedir({ itens: [item('Tomate', 1, 666)] });
    await sql('update pedido_itens set preco_unitario = null where pedido_id = $1', [deA.id]);
    expect((await listar()).precos.find((p) => p.nome === 'Tomate')).toMatchObject({ precoCentavos: null, desde: null, itensSemPreco: 2 });
    const res = await lancar([preco('Tomate', 100)]);
    expect(res.body.data).toEqual({ precosSalvos: 1, itensPreenchidos: 2 });
    expect([(await ver(deA)).totalCentavos, (await ver(deB, 'B')).totalCentavos]).toEqual([666, 100]);
    expect(await linhaDeA()).toEqual(antes);
    expect([await doCatalogo('Tomate', 'A'), await doCatalogo('Tomate', 'B')]).toEqual([666, 100]);
    expect(semIds(JSON.stringify([await listar(), res.body]))).not.toMatch(/666|6\.66/);

    // Direto no banco, com o papel de leitura.
    const valores = (quem) => lerComo(banco.pool, ids[quem], async (db) => (await db.query('select valor from precos order by valor')).rows.map((r) => r.valor));
    expect([await valores('A'), await valores('B'), await valores('C')]).toEqual([['1.00', '6.66'], ['1.00'], ['1.00']]);
    // B também não chega ao pedido de A nem trocando o id.
    expect((await pessoas.B.chamar('get', `/pedidos/${deA.id}`)).status).toBe(404);
  });

  test('o papel de leitura não grava em precos nem muda preço de item, de nenhum perfil', async () => {
    await pedir({ itens: [item('Tomate')] });
    for (const quem of ['A', 'funcionario', 'admin']) {
      for (const [texto, valores] of [
        ['insert into precos (produto_unidade_id, valor, definido_por) values ($1, 1, $2)', [vinculos.Tomate, ids[quem]]], ['update precos set valor = 1', []], ['delete from precos', []], ['update pedido_itens set preco_unitario = 1', []],
      ]) {
        // Sem o "read only" da leitura: quem barra é a permissão do papel.
        const db = await banco.pool.connect();
        try {
          await db.query('begin');
          await db.query('set local role app_leitura');
          await db.query("select set_config('app.usuario_id', $1, true)", [ids[quem]]);
          await expect(db.query(texto, valores)).rejects.toMatchObject({ code: '42501' });
        } finally {
          await db.query('rollback');
          db.release();
        }
      }
    }
    expect(await sql('select 1 from precos')).toEqual([]);
    expect(await sql('select preco_unitario from pedido_itens')).toEqual([{ preco_unitario: null }]);
  });

  test('RN12: quem tem preço próprio não é avisado quando só o geral muda; quem não tem é avisado uma vez', async () => {
    await precificar('Tomate', '4.00');
    await precificar('Tomate', '3.00', lojas.A);
    const [deA, deB] = [corpo({ itens: [item('Tomate', 1, 300)] }), corpo({ itens: [item('Tomate', 1, 400)] }, 'B')];
    await lancar([preco('Tomate', 500, 400)]);
    expect([codigo(await enviar(deA)), codigo(await enviar(deB, 'B'))]).toEqual(['ok', 'PRECO_MUDOU']);
    expect(codigo(await enviar({ ...deB, itens: [item('Tomate', 1, 500)] }, 'B'))).toBe('ok');
    expect((await sql('select preco_unitario from pedido_itens order by 1')).map((i) => i.preco_unitario)).toEqual(['3.00', '5.00']);
  });
});

describe('quem pode', () => {
  test('sem login é 401 nas três rotas; admin rebaixado ou desativado perde o acesso na chamada seguinte', async () => {
    const { id } = await avulso();
    const tentar = async (quem) => [await pessoas[quem].chamar('get', '/precos'), await lancar([preco('Tomate', 1)], quem), await definir(id, 1, quem)].map(erroDe);
    expect(await tentar('ninguem')).toEqual(Array(3).fill([401, 'SEM_SESSAO']));
    try {
      await sql("update perfis set papel = 'funcionario' where id = $1", [ids.outroAdmin]);
      expect(await tentar('outroAdmin')).toEqual(Array(3).fill([403, 'SEM_PERMISSAO']));
      await sql("update perfis set papel = 'admin', ativo = false where id = $1", [ids.outroAdmin]);
      expect(await tentar('outroAdmin')).toEqual(Array(3).fill([401, 'SEM_SESSAO']));
    } finally {
      await sql("update perfis set papel = 'admin', ativo = true where id = $1", [ids.outroAdmin]);
    }
    expect(await sql('select 1 from precos')).toEqual([]);
    expect((await ver({ id: (await sql('select id from pedidos'))[0].id })).itensSemPreco).toBe(1);
  });

  test('o autor é quem está na sessão, no lançamento e no avulso; não há como apagar nem trocar preço por outra rota', async () => {
    const { id } = await avulso();
    expect((await lancar([preco('Tomate', 100)], 'outroAdmin')).status).toBe(200);
    expect((await definir(id, 100, 'outroAdmin')).status).toBe(200);
    expect(await sql('select definido_por, cliente_id from precos')).toEqual([{ definido_por: ids.outroAdmin, cliente_id: null }]);
    expect((await sql('select alterado_por from pedido_versoes order by alterado_em')).at(-1)).toEqual({ alterado_por: ids.outroAdmin });
    for (const metodo of ['put', 'patch', 'delete']) for (const url of ['/precos', `/precos/${vinculos.Tomate}`, `/precos/itens/${id}`]) expect((await pessoas.admin.chamar(metodo, url, {})).status).toBe(404);
    expect(await sql('select valor from precos')).toEqual([{ valor: '1.00' }]);
  });
});

describe('falha no meio', () => {
  const comDefeito = async (tabela, momento, acao) => {
    const erros = espiarErros();
    await sql(`create function quebrar() returns trigger language plpgsql as $$ begin raise exception 'defeito do teste'; end $$; create trigger quebrar ${momento} on ${tabela} for each row execute function quebrar()`);
    try {
      return await acao();
    } finally {
      await sql('drop function quebrar cascade');
      expect(erros).toHaveBeenCalled();
    }
  };

  test('se o preenchimento falha, o preço também não fica; tentar de novo grava tudo', async () => {
    await pedir({ itens: [item('Tomate')] });
    const res = await comDefeito('pedido_itens', 'before update', () => lancar([preco('Tomate', 100), preco('Couve', 200)]));
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('defeito do teste');
    expect(await sql('select 1 from precos')).toEqual([]);
    expect((await lancar([preco('Tomate', 100), preco('Couve', 200)])).body.data).toEqual({ precosSalvos: 2, itensPreenchidos: 1 });
  });

  test('se o preço do avulso falha, a versão também não fica; repetir depois de resposta perdida não muda nada', async () => {
    const { pedido, id } = await avulso();
    expect((await comDefeito('pedido_itens', 'before update', () => definir(id, 700))).status).toBe(500);
    expect(await sql('select versao, (select count(*)::int from pedido_versoes) as guardadas from pedidos')).toEqual([{ versao: 2, guardadas: 1 }]);
    expect((await definir(id, 700)).status).toBe(200);
    for (const valor of [700, 900]) expect(erroDe(await definir(id, valor))).toEqual([409, 'ITEM_COM_PRECO']);
    expect(await ver(pedido)).toMatchObject({ versao: 3, totalCentavos: 1400 });
    expect(await sql('select count(*)::int as n from pedido_versoes')).toEqual([{ n: 2 }]);
  });

  test('pedido que espera mais de 10 s pela trava dá erro, nada é gravado, e tentar de novo não duplica', async () => {
    const erros = espiarErros();
    const dados = corpo({ itens: [item('Tomate')] });
    const db = await banco.pool.connect();
    try {
      await db.query('begin');
      await db.query(`select pg_advisory_xact_lock(${TRAVA})`);
      const inicio = Date.now();
      const res = await enviar(dados);
      expect(res.status).toBeGreaterThanOrEqual(500);
      expect(Date.now() - inicio).toBeGreaterThan(8000);
      expect(Date.now() - inicio).toBeLessThan(13000);
      await db.query('commit');
    } finally {
      db.release(true);
    }
    expect(erros).toHaveBeenCalled();
    expect(await sql('select (select count(*)::int from notas) as notas, (select count(*)::int from pedidos) as pedidos')).toEqual([{ notas: 0, pedidos: 0 }]);
    expect((await enviar(dados)).status).toBe(201);
    expect((await enviar(dados)).body.data.pedido.id).toBe(dados.id);
    expect(await sql('select count(*)::int as n from pedidos')).toEqual([{ n: 1 }]);
    // A trava ficou livre.
    expect((await lancar([preco('Tomate', 100)])).body.data.itensPreenchidos).toBe(1);
  }, 30000);
});

describe('avulso e mudança do pedido ao mesmo tempo', () => {
  const alterar = (pedido, versao, itens) => pessoas.A.chamar('put', `/pedidos/${pedido.id}`, { versao, itens });

  test('cliente altera a quantidade antes: o preço entra e o total usa a nova; depois: ele é avisado, e o preço fica', async () => {
    const um = await avulso();
    const antes = await emFila('select 1 from notas for update', [() => alterar(um.pedido, 2, [{ id: um.id, quantidade: 1.005 }]), () => definir(um.id, 100)]);
    expect(antes.map(codigo)).toEqual(['ok', 'ok']);
    expect(await ver(um.pedido)).toMatchObject({ versao: 4, totalCentavos: 101, itensSemPreco: 0 });
    expect(await sql('select total, pendencias::int from notas_resumo')).toEqual([{ total: '1.01', pendencias: 0 }]);

    await sql('truncate notas cascade');
    const dois = await avulso();
    const depois = await emFila('select 1 from notas for update', [() => definir(dois.id, 100), () => alterar(dois.pedido, 2, [{ id: dois.id, quantidade: 5 }])]);
    expect(depois.map(codigo)).toEqual(['ok', 'PEDIDO_MUDOU']);
    expect((await alterar(dois.pedido, 3, [{ id: dois.id, quantidade: 5 }])).body.data.pedido).toMatchObject({ totalCentavos: 500, itensSemPreco: 0 });
  });

  test('cliente cancela ou tira o item antes: o admin recebe o erro, e nada ganha preço', async () => {
    const um = await avulso();
    const cancelado = await emFila('select 1 from notas for update', [() => pessoas.A.chamar('post', `/pedidos/${um.pedido.id}/cancelar`), () => definir(um.id, 100)]);
    expect(cancelado.map(codigo)).toEqual(['ok', 'ITEM_FECHADO']);
    expect((await listar()).avulsos).toEqual([]);

    const pedido = await pedir({ itens: [item('Tomate')], itensDigitados: [{ nome: 'gilo', unidadeId: unidades.Kg, quantidade: 1 }] });
    const id = pedido.itens.find((i) => i.nomeDigitado).id;
    const outro = pedido.itens.find((i) => !i.nomeDigitado).id;
    await pessoas.admin.chamar('post', `/itens-aguardando/${id}/aceitar`, { versao: 1 });
    const tirado = await emFila('select 1 from notas for update', [() => alterar(pedido, 2, [{ id: outro, quantidade: 1 }]), () => definir(id, 100)]);
    expect(tirado.map(codigo)).toEqual(['ok', 'ITEM_NAO_ENCONTRADO']);
    expect(await sql('select 1 from pedido_itens where preco_unitario is not null')).toEqual([]);
  });
});

test('13: a nota com item do catálogo e avulso zera as pendências; confirmada, trocar o preço não a altera (RN15)', async () => {
  const pedido = await pedir({ itens: [item('Tomate', 1.005), item('Couve', 3)], itensDigitados: [{ nome: 'gilo', unidadeId: unidades.Kg, quantidade: 0.125 }] });
  const { id } = pedido.itens.find((i) => i.nomeDigitado);
  const resumo = async () => (await sql('select total, pendencias::int from notas_resumo'))[0];
  expect(await resumo()).toEqual({ total: '0', pendencias: 3 });
  // Preço lançado com o item ainda aguardando: não o toca.
  await lancar([preco('Tomate', 100), preco('Couve', 0), preco('Jiló', 500)]);
  expect(await resumo()).toEqual({ total: '1.01', pendencias: 1 });
  await pessoas.admin.chamar('post', `/itens-aguardando/${id}/aceitar`, { versao: 1 });
  expect((await listar()).avulsos.map((a) => a.id)).toEqual([id]);
  await definir(id, 100);
  expect(await resumo()).toEqual({ total: '1.14', pendencias: 0 });
  await sql("update notas set status = 'confirmada', confirmada_por = $1, confirmada_em = now()", [ids.admin]);
  const antes = await sql('select * from pedido_itens order by id');
  expect((await lancar([preco('Tomate', 900, 100), preco('Couve', 900, 0)])).body.data).toEqual({ precosSalvos: 2, itensPreenchidos: 0 });
  expect(await sql('select * from pedido_itens order by id')).toEqual(antes);
  expect([(await ver(pedido)).totalCentavos, await resumo()]).toEqual([114, { total: '1.14', pendencias: 0 }]);
});

test('envio cheio, com 500 linhas: grava todas de uma vez, e uma linha errada no meio desfaz as outras', async () => {
  await sql(`with novos as (insert into produtos (nome) select 'Produto ' || g from generate_series(1, 500) g returning id)
    insert into produto_unidades (produto_id, unidade_id, principal) select id, $1, true from novos`, [unidades.Kg]);
  const todos = (await listar()).precos.filter((p) => p.nome.startsWith('Produto ')).map(({ produtoUnidadeId }, i) => ({ produtoUnidadeId, valorCentavos: i }));
  expect(todos).toHaveLength(500);
  expect(erroDe(await lancar(todos.with(250, { ...todos[250], vistoCentavos: 5 })))).toEqual([409, 'PRECO_JA_MUDOU']);
  expect(await sql('select 1 from precos')).toEqual([]);
  expect((await lancar(todos)).body.data).toEqual({ precosSalvos: 500, itensPreenchidos: 0 });
  const gravados = new Map((await listar()).precos.map((p) => [p.produtoUnidadeId, p.precoCentavos]));
  expect(todos.filter((t) => gravados.get(t.produtoUnidadeId) !== t.valorCentavos)).toEqual([]);
});
