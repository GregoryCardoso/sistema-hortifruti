// Fatia 1.6: o que os testes do service não cobrem. Corridas que faltavam, isolamento pela API e pelo banco, e totais em todas as respostas.
const { randomUUID } = require('crypto');
const { lerComo } = require('../src/config/transacao');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, ligar } = require('./loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const AMANHA = '2026-12-28';
const DOCUMENTO = '12345678000199';
const TELEFONES = { A: '10900000011', B: '10900000012' };
const NOTA = 'select 1 from notas for update';
const relogio = { agora: INICIO };
let banco;
let sistema;
let adminId;
const pessoas = {};
const lojas = {};
const ruas = {};
const unidades = {};
const vinculos = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  adminId = (await sql('select id from perfis'))[0].id;
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  pessoas.ninguem = sistema.navegador();
  for (const [quem, telefone] of Object.entries(TELEFONES)) {
    const dados = await sistema.comoCliente(quem, telefone);
    lojas[quem] = dados.clienteId;
    pessoas[quem] = await sistema.dentro(dados);
    ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `Rua de ${quem}`]))[0].id;
  }
  await sql('update clientes set documento = $1 where id = $2', [DOCUMENTO, lojas.A]);
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql('truncate produtos, notas, pagamentos cascade');
  await criarProduto('Tomate', ['Caixa', 'Kg']);
  await criarProduto('Couve', ['Molho']);
  await criarProduto('Jiló', ['Caixa']);
  await precificar('Tomate Caixa', '75.00');
  await precificar('Tomate Kg', '3.33');
  await precificar('Jiló Caixa', '40.00');
});
// Vale em qualquer hora: nunca nota confirmada com pendência, e a corrente de cada item fecha.
afterEach(conferirBanco);
async function conferirBanco() {
  expect(await sql("select numero from notas_resumo where status = 'confirmada' and (pendencias > 0 or situacao_pagamento is null)")).toEqual([]);
  const linhas = await sql(`select i.id, i.qtd_pedida, i.qtd_entregue, e.qtd_antes, e.qtd_depois from pedido_itens i join nota_edicoes e on e.pedido_item_id = i.id order by i.id, e.editado_em, e.id`);
  linhas.forEach((linha, i) => {
    const primeira = linhas[i - 1]?.id !== linha.id;
    expect(linha.qtd_antes).toBe(primeira ? linha.qtd_pedida : linhas[i - 1].qtd_depois);
    if (linhas[i + 1]?.id !== linha.id) expect(linha.qtd_depois).toBe(linha.qtd_entregue);
  });
}

async function criarProduto(nome, quais) {
  const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
  vinculos[nome] = id;
  for (const [i, unidade] of quais.entries()) {
    vinculos[`${nome} ${unidade}`] = (await sql('insert into produto_unidades (produto_id, unidade_id, principal) values ($1, $2, $3) returning id', [id, unidades[unidade], i === 0]))[0].id;
  }
}
const precificar = (qual, valor) => sql('insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, $2, $3, $4)', [vinculos[qual], valor, new Date(INICIO - 1000), adminId]);
const item = (qual, quantidade, precoCentavos) => ({ produtoUnidadeId: vinculos[qual], quantidade, ...(precoCentavos !== undefined && { precoCentavos }) });
const escrito = (nome = 'gilo') => ({ nome, unidadeId: unidades.Caixa, quantidade: 2 });
const enviar = (dados, quem = 'A') => pessoas[quem].chamar('post', '/pedidos', { id: randomUUID(), dataEntrega: AMANHA, enderecoId: ruas[quem], itens: [], itensDigitados: [], ...dados });
async function pedir(dados, quem) {
  const res = await enviar(dados, quem);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data.pedido;
}
const ver = async ({ id }, quem = 'A') => (await pessoas[quem].chamar('get', `/pedidos/${id}`)).body.data.pedido;
const notaDe = async ({ id }) => (await sql('select nota_id from pedidos where id = $1', [id]))[0].nota_id;
const abrirNota = async (id) => (await pessoas.admin.chamar('get', `/notas/${id}`)).body.data.nota;
const agir = (id, acao, dados = {}, quem = 'admin') => pessoas[quem].chamar('post', `/notas/${id}/${acao}`, dados);
const editar = (visto, dados, quem = 'admin') =>
  pessoas[quem].chamar('put', `/notas/itens/${visto.id}`, {
    quantidade: visto.quantidade, quantidadeVista: visto.quantidade, ...(visto.precoCentavos !== null && { precoVistoCentavos: visto.precoCentavos }), motivo: 'Faltou na lavoura', ...dados,
  });
const alterar = (pedido, mudar) =>
  pessoas.A.chamar('put', `/pedidos/${pedido.id}`, {
    versao: pedido.versao,
    itens: pedido.itens.filter((i) => i.situacao !== 'recusado' && i.quantidade > 0).map((i) => ({ id: i.id, quantidade: i.nome in mudar ? mudar[i.nome] : i.quantidade })).filter((i) => i.quantidade !== null),
  });
const resolver = (id, forma, dados) => pessoas.admin.chamar('post', `/itens-aguardando/${id}/${forma}`, dados);
const porPreco = (id, valorCentavos) => pessoas.admin.chamar('post', `/precos/itens/${id}`, { valorCentavos });
const doItem = ({ itens }, nome) => itens.find((i) => i.nome === nome);
const codigo = ({ body }) => body.error?.code ?? 'ok';
const statusDe = async (id) => (await sql('select status from notas where id = $1', [id]))[0].status;

async function esperarFila(quantos) {
  const limite = Date.now() + 5000;
  while (Date.now() < limite) {
    if ((await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0')).length >= quantos) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantos} à fila.`);
}
// Segura a nota, põe as ações na fila nesta ordem e solta.
async function emFila(acoes) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query(NOTA);
    const res = [];
    for (const [i, acao] of acoes.entries()) {
      res.push(acao().then((r) => r));
      await esperarFila(i + 1);
    }
    await db.query('commit');
    return (await Promise.all(res)).map(codigo);
  } finally {
    db.release(true);
  }
}
async function semErroNoServidor(fn) {
  const erros = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await fn();
    expect(erros.mock.calls.map(String)).toEqual([]);
  } finally {
    erros.mockRestore();
  }
}

describe('5: confirmar ao mesmo tempo que resolver e que pôr preço no avulso', () => {
  // `depois` é a pendência da nota quando a outra ação já gravou. Com zero, só a marca antiga impede a confirmação.
  const FORMAS = [
    ['recusar', { motivo: 'Fora de época' }, 0], ['ligar', () => ({ produtoId: vinculos['Jiló'] }), 0], ['aceitar', {}, 1], ['cadastrar', { nome: 'Gilo novo' }, 1],
  ];
  const comEscrito = async () => {
    const pedido = await pedir({ itens: [item('Tomate Caixa', 1, 7500)], itensDigitados: [escrito()] });
    return { pedido, gilo: doItem(pedido, 'gilo'), id: await notaDe(pedido) };
  };

  test.each(FORMAS)('%s, nas duas ordens', async (forma, dados, pendencias) => {
    for (const ordem of ['resolver', 'confirmar']) {
      await sql('truncate notas cascade');
      const { gilo, id } = await comEscrito();
      const { marca } = await abrirNota(id);
      const acoes = [() => resolver(gilo.id, forma, { versao: 1, ...(typeof dados === 'function' ? dados() : dados), ...(forma === 'cadastrar' && { nome: `Gilo ${ordem}` }) }), () => agir(id, 'confirmar', { marca })];
      if (ordem === 'resolver') expect(await emFila(acoes)).toEqual(['ok', 'NOTA_MUDOU']);
      else expect(await emFila(acoes.reverse())).toEqual(['NOTA_COM_PENDENCIA', 'ok']);
      const nota = await abrirNota(id);
      expect(nota).toMatchObject({ status: 'aberta', pendencias });
      // Com a nota de agora, só passa se não falta nada.
      expect(codigo(await agir(id, 'confirmar', { marca: nota.marca }))).toBe(pendencias ? 'NOTA_COM_PENDENCIA' : 'ok');
    }
  });

  test('preço no avulso, nas duas ordens', async () => {
    for (const ordem of ['preco', 'confirmar']) {
      await sql('truncate notas cascade');
      const { gilo, id } = await comEscrito();
      expect(codigo(await resolver(gilo.id, 'aceitar', { versao: 1 }))).toBe('ok');
      const { marca } = await abrirNota(id);
      const acoes = [() => porPreco(gilo.id, 4000), () => agir(id, 'confirmar', { marca })];
      if (ordem === 'preco') expect(await emFila(acoes)).toEqual(['ok', 'NOTA_MUDOU']);
      else expect(await emFila(acoes.reverse())).toEqual(['NOTA_COM_PENDENCIA', 'ok']);
      const nota = await abrirNota(id);
      expect(nota).toMatchObject({ status: 'aberta', pendencias: 0, totalCentavos: 15500 });
      expect(codigo(await agir(id, 'confirmar', { marca: nota.marca }))).toBe('ok');
    }
  });

  test('soltas, sem fila arrumada, 25 vezes: nunca confirmada com pendência, sem travamento', () =>
    semErroNoServidor(async () => {
      const vistos = new Set();
      for (let i = 0; i < 25; i += 1) {
        await sql('truncate notas cascade');
        const pedido = await pedir({ itens: [item('Tomate Caixa', 1, 7500), item('Couve Molho', 1)], itensDigitados: [escrito('gilo'), escrito('caqui')] });
        const id = await notaDe(pedido);
        await resolver(doItem(pedido, 'caqui').id, 'aceitar', { versao: 1 });
        const confirmar = async () => agir(id, 'confirmar', { marca: (await abrirNota(id)).marca });
        const res = await Promise.all([
          confirmar(), resolver(doItem(pedido, 'gilo').id, 'recusar', { versao: 2, motivo: 'x' }), confirmar(), porPreco(doItem(pedido, 'caqui').id, 100), confirmar(),
          editar(doItem(pedido, 'Couve'), { precoCentavos: 300 }), confirmar(), confirmar(),
        ]);
        res.map(codigo).forEach((c) => vistos.add(c));
        await conferirBanco();
      }
      expect([...vistos].filter((c) => !['ok', 'NOTA_COM_PENDENCIA', 'NOTA_MUDOU', 'PEDIDO_MUDOU'].includes(c))).toEqual([]);
    }));
});

describe('as outras ações ao mesmo tempo', () => {
  const pronto = async () => {
    const pedido = await pedir({ itens: [item('Tomate Caixa', 10, 7500)] });
    const id = await notaDe(pedido);
    return { pedido, id, marca: (await abrirNota(id)).marca };
  };

  // [nome, estado antes, ação da nota, outra ação, resultado com a outra primeiro, resultado com a da nota primeiro]
  test.each([
    ['cancelar e editar', 'aberta', 'cancelar', ({ pedido }) => editar(pedido.itens[0], { quantidade: 5 }), ['ok', 'NOTA_MUDOU'], ['ITEM_FECHADO', 'ok']],
    ['cancelar e o cliente alterar', 'aberta', 'cancelar', ({ pedido }) => alterar(pedido, { Tomate: 5 }), ['ok', 'NOTA_MUDOU'], ['PEDIDO_FECHADO', 'ok']],
    ['reabrir e editar', 'confirmada', 'reabrir', ({ pedido }) => editar(pedido.itens[0], { quantidade: 5 }), ['ok', 'ok'], ['ok', 'ok']],
    ['reabrir e o cliente alterar', 'confirmada', 'reabrir', ({ pedido }) => alterar(pedido, { Tomate: 5 }), ['PEDIDO_FECHADO', 'ok'], ['ok', 'ok']],
    ['reabrir e o cliente pedir', 'confirmada', 'reabrir', () => enviar({ itens: [item('Tomate Caixa', 1, 7500)] }), ['NOTA_FECHADA', 'ok'], ['ok', 'ok']],
    ['reabrir e cancelar', 'confirmada', 'reabrir', ({ id, marca }) => agir(id, 'cancelar', { marca, motivo: 'x' }), ['ok', 'STATUS_NAO_PERMITE'], ['ok', 'ok']],
  ])('%s', async (_, estado, acao, outra, comOutra, comNota) => {
    for (const [ordem, esperado] of [['outra', comOutra], ['nota', comNota]]) {
      await sql('truncate notas cascade');
      const tudo = await pronto();
      if (estado === 'confirmada') expect(codigo(await agir(tudo.id, 'confirmar', { marca: tudo.marca }))).toBe('ok');
      const acoes = [() => outra(tudo), () => agir(tudo.id, acao, acao === 'reabrir' ? {} : { marca: tudo.marca, motivo: 'x' })];
      const res = ordem === 'outra' ? await emFila(acoes) : (await emFila(acoes.reverse())).reverse();
      expect([ordem, res]).toEqual([ordem, esperado]);
      await conferirBanco();
    }
  });

  test('cancelar e o cliente pedir: o pedido entra em uma nota viva ou é avisado, nunca some em nota cancelada', () =>
    semErroNoServidor(async () => {
      for (let i = 0; i < 20; i += 1) {
        await sql('truncate notas cascade');
        const { id, marca } = await pronto();
        const [novo, cancelada] = await Promise.all([enviar({ itens: [item('Tomate Caixa', 1, 7500)] }), agir(id, 'cancelar', { marca, motivo: 'x' })]);
        expect(codigo(novo)).toBe('ok');
        const naNota = (await notaDe(novo.body.data.pedido)) === id;
        expect([codigo(cancelada), await statusDe(id)]).toEqual(naNota ? ['NOTA_MUDOU', 'aberta'] : ['ok', 'cancelada']);
        expect(await statusDe(await notaDe(novo.body.data.pedido))).toBe('aberta');
      }
    }));

  test('cancelar e resolver, nas duas ordens', async () => {
    for (const [ordem, esperado] of [['resolver', ['ok', 'NOTA_MUDOU']], ['cancelar', ['ok', 'ITEM_FECHADO']]]) {
      await sql('truncate notas cascade');
      const pedido = await pedir({ itensDigitados: [escrito()] });
      const id = await notaDe(pedido);
      const { marca } = await abrirNota(id);
      const acoes = [() => resolver(pedido.itens[0].id, 'aceitar', { versao: 1 }), () => agir(id, 'cancelar', { marca, motivo: 'x' })];
      expect(await emFila(ordem === 'resolver' ? acoes : acoes.reverse())).toEqual(esperado);
    }
  });

  test('duas reduções na nota entregue e já paga em parte: o total nunca fica abaixo do pago', async () => {
    const pedido = await pedir({ itens: [item('Tomate Caixa', 2, 7500), item('Jiló Caixa', 2, 4000)] });
    const id = await notaDe(pedido);
    await sql("update notas set status = 'entregue', entregue_por = $1, entregue_em = now()", [adminId]);
    const [{ id: pagamento }] = await sql("insert into pagamentos (id, cliente_id, valor, metodo, recebido_por) values (gen_random_uuid(), $1, 150, 'pix', $2) returning id", [lojas.A, adminId]);
    await sql('insert into pagamento_notas (pagamento_id, nota_id, valor_aplicado, aplicado_por) values ($1, $2, 150, $3)', [pagamento, id, adminId]);
    // Total 230. Cada redução sozinha caberia; as duas juntas, não.
    const res = await emFila([() => editar(doItem(pedido, 'Tomate'), { quantidade: 1 }), () => editar(doItem(pedido, 'Jiló'), { quantidade: 0 })]);
    expect(res).toEqual(['ok', 'TOTAL_ABAIXO_DO_PAGO']);
    expect(await sql('select total, pago, saldo, status from notas_resumo')).toEqual([{ total: '155.00', pago: '150.00', saldo: '5.00', status: 'entregue' }]);
    // Um centavo abaixo não passa, o valor exato passa.
    const tomate = doItem(await ver(pedido), 'Tomate');
    expect(codigo(await editar(tomate, { precoCentavos: 6999 }))).toBe('TOTAL_ABAIXO_DO_PAGO');
    expect(codigo(await editar(tomate, { precoCentavos: 7000 }))).toBe('ok');
    expect(codigo(await agir(id, 'cancelar', { marca: (await abrirNota(id)).marca, motivo: 'x' }))).toBe('STATUS_NAO_PERMITE');
  });
});

describe('4 e 14: isolamento', () => {
  const comMudancas = async () => {
    const pedido = await pedir({ itens: [item('Tomate Caixa', 10, 7500), item('Couve Molho', 3)] });
    await editar(doItem(pedido, 'Tomate'), { quantidade: 5, motivo: 'Segredo da edição' });
    return { pedido, id: await notaDe(pedido) };
  };

  test('sem login 401, cliente e funcionário 403 nas seis rotas, com dados certos, e nada muda', async () => {
    const { pedido, id } = await comMudancas();
    const { marca } = await abrirNota(id);
    const tomate = doItem(await ver(pedido), 'Tomate');
    const tabelas = ['notas', 'pedidos', 'pedido_itens', 'pedido_versoes', 'nota_edicoes', 'nota_historico'];
    const retrato = () => Promise.all(tabelas.map((t) => sql(`select * from ${t} order by id`)));
    const antes = await retrato();
    for (const [quem, esperado] of [['ninguem', 401], ['A', 403], ['B', 403], ['funcionario', 403]]) {
      const res = [
        await pessoas[quem].chamar('get', '/notas'), await pessoas[quem].chamar('get', `/notas/${id}`), await editar(tomate, { quantidade: 1 }, quem),
        await agir(id, 'confirmar', { marca }, quem), await agir(id, 'reabrir', {}, quem), await agir(id, 'cancelar', { marca, motivo: 'x' }, quem),
      ];
      expect([quem, res.map((r) => r.status)]).toEqual([quem, Array(6).fill(esperado)]);
      expect(JSON.stringify(res.map((r) => r.body))).not.toMatch(/Loja de|Segredo|Tomate/);
    }
    expect(await retrato()).toEqual(antes);
  });

  test('escrita do admin sem Origin, ou de outro site, é recusada', async () => {
    const { id } = await comMudancas();
    const { marca } = await abrirNota(id);
    for (const Origin of ['', 'http://outro.exemplo']) {
      const res = await pessoas.admin.chamar('post', `/notas/${id}/cancelar`, { marca, motivo: 'x' }, { Origin });
      expect(res.status).toBe(403);
    }
    expect(await statusDe(id)).toBe('aberta');
  });

  test('o cliente nunca recebe quem editou ou cancelou, nem a marca, em nenhuma resposta; o outro e o funcionário não recebem nada', async () => {
    await sql("update perfis set nome = 'Zulmira Editora' where id = $1", [adminId]);
    const { pedido, id } = await comMudancas();
    const respostas = [];
    const guardar = (res) => respostas.push(JSON.stringify(res.body)) && res;
    const lerTudo = async () => {
      for (const caminho of [`/pedidos/${pedido.id}`, '/pedidos', '/inicio']) expect(guardar(await pessoas.A.chamar('get', caminho)).status).toBe(200);
    };
    await lerTudo();
    expect(codigo(guardar(await alterar(await ver(pedido), { Tomate: 4 })))).toBe('ok');
    await agir(id, 'cancelar', { marca: (await abrirNota(id)).marca, motivo: 'Segredo do cancelamento' });
    await lerTudo();
    expect(codigo(guardar(await pessoas.A.chamar('post', `/pedidos/${pedido.id}/cancelar`, {})))).toBe('PEDIDO_FECHADO');
    const doCliente = respostas.join();
    expect(doCliente).toContain('Segredo da edição');
    expect(doCliente).toContain('Segredo do cancelamento');
    for (const proibido of ['Zulmira', adminId, '"por"', '"marca"', '"historico"', DOCUMENTO, ...Object.values(TELEFONES)]) expect(doCliente).not.toContain(proibido);

    for (const [quem, status] of [['B', 404], ['funcionario', 403]]) {
      const res = await pessoas[quem].chamar('get', `/pedidos/${pedido.id}`);
      expect([quem, res.status]).toEqual([quem, status]);
      expect(JSON.stringify(res.body)).not.toMatch(/Segredo|Tomate/);
    }
    expect(JSON.stringify([(await pessoas.B.chamar('get', '/pedidos')).body, (await pessoas.B.chamar('get', '/inicio')).body])).not.toMatch(/Segredo|Rua de A/);
  });

  test('nenhuma resposta de /notas traz telefone ou documento', async () => {
    const { pedido, id } = await comMudancas();
    const nota = await abrirNota(id);
    const respostas = [
      await pessoas.admin.chamar('get', '/notas'), await pessoas.admin.chamar('get', `/notas/${id}`), await editar(doItem(pedido, 'Couve'), { precoCentavos: 300 }),
      await agir(id, 'confirmar', { marca: nota.marca }), await agir(id, 'confirmar', { marca: (await abrirNota(id)).marca }), await agir(id, 'reabrir'),
      await agir(id, 'cancelar', { marca: (await abrirNota(id)).marca, motivo: 'x' }),
    ];
    expect(respostas.map(codigo)).toEqual(['ok', 'ok', 'ok', 'NOTA_MUDOU', 'ok', 'ok', 'ok']);
    const texto = JSON.stringify(respostas.map((r) => r.body));
    expect(texto).not.toMatch(/telefone|documento|cpf|cnpj|senha/i);
    for (const proibido of [DOCUMENTO, ...Object.values(TELEFONES), '10900000001']) expect(texto).not.toContain(proibido);
  });

  test('pelo banco, com o papel de leitura: o outro cliente não lê mudança, histórico, versão nem motivo', async () => {
    const { id } = await comMudancas();
    await agir(id, 'cancelar', { marca: (await abrirNota(id)).marca, motivo: 'Segredo do cancelamento' });
    const idDe = async (quem) => (await sql('select id from perfis where cliente_id = $1', [lojas[quem]]))[0].id;
    const CONSULTAS = [
      'select motivo from nota_edicoes', 'select motivo from nota_historico', 'select conteudo from pedido_versoes', 'select motivo_cancelamento from notas', 'select nome from pedido_itens', 'select total from notas_resumo',
      ...['nota_edicoes', 'nota_historico'].map((t) => `select * from ${t} where nota_id = '${id}'`),
    ];
    const ler = (usuario) => Promise.all(CONSULTAS.map((consulta) => lerComo(banco.pool, usuario, async (db) => (await db.query(consulta)).rows.length)));
    expect(await ler(await idDe('B'))).toEqual(CONSULTAS.map(() => 0));
    expect(await ler(randomUUID())).toEqual(CONSULTAS.map(() => 0));
    expect((await ler(adminId)).every((n) => n > 0)).toBe(true);
    // Quem lê não escreve.
    await expect(lerComo(banco.pool, await idDe('A'), (db) => db.query("update notas set motivo_cancelamento = 'x'"))).rejects.toThrow();
    await expect(lerComo(banco.pool, await idDe('A'), (db) => db.query('delete from nota_edicoes'))).rejects.toThrow();
  });
});

describe('1: o mesmo total em todo lugar', () => {
  test('editado, removido, 0,125 e 1,005 Kg: nota, lista, pedido, lista do cliente, Início e notas_resumo', async () => {
    let pedido = await pedir({ itens: [item('Tomate Kg', 1, 333), item('Jiló Caixa', 3, 4000), item('Tomate Caixa', 1, 7500)] });
    const outro = await pedir({ itens: [item('Tomate Kg', 2.5, 333)] });
    const id = await notaDe(pedido);
    const conferir = async (doPedido, daNota) => {
      const [nota, lista, meus, inicio, resumo] = [
        await abrirNota(id), (await pessoas.admin.chamar('get', '/notas')).body.data.notas[0], (await pessoas.A.chamar('get', '/pedidos')).body.data.pedidos, (await pessoas.A.chamar('get', '/inicio')).body.data.proximasEntregas[0],
        (await sql('select total from notas_resumo'))[0],
      ];
      pedido = await ver(pedido);
      expect([pedido.totalCentavos, meus.find((p) => p.id === pedido.id).totalCentavos]).toEqual([doPedido, doPedido]);
      expect([nota.totalCentavos, lista.totalCentavos, inicio.totalCentavos, resumo.total]).toEqual([daNota, daNota, daNota, (daNota / 100).toFixed(2)]);
      const itens = nota.pedidos.flatMap((p) => p.itens);
      expect(itens.reduce((soma, i) => soma + (i.subtotalCentavos ?? 0), 0)).toBe(daNota);
    };
    // 2,5 × 3,33 = 8,325 → 8,33.
    await conferir(333 + 12000 + 7500, 333 + 12000 + 7500 + 833);
    const quilo = () => pedido.itens.find((i) => i.unidade === 'Kg');
    // 0,125 × 3,33 = 0,41625 → 0,42.
    expect(codigo(await editar(quilo(), { quantidade: 0.125 }))).toBe('ok');
    await conferir(42 + 19500, 42 + 19500 + 833);
    // 1,005 × 3,33 = 3,34665 → 3,35.
    expect(codigo(await editar(quilo(), { quantidade: 1.005 }))).toBe('ok');
    await conferir(335 + 19500, 335 + 19500 + 833);
    // 1,005 × 1,00 = 1,005 → 1,01, onde a conta com ponto flutuante daria 1,00.
    expect(codigo(await editar(quilo(), { precoCentavos: 100 }))).toBe('ok');
    await conferir(101 + 19500, 101 + 19500 + 833);
    expect(codigo(await editar(doItem(pedido, 'Jiló'), { quantidade: 0 }))).toBe('ok');
    await conferir(101 + 7500, 101 + 7500 + 833);
    expect(pedido.quantosItens).toBe(2);
    expect(codigo(await pessoas.A.chamar('post', `/pedidos/${outro.id}/cancelar`, {}))).toBe('ok');
    expect((await abrirNota(id)).totalCentavos).toBe(7601);
    expect((await sql('select total from notas_resumo'))[0].total).toBe('76.01');
  });
});

describe('11: o cliente depois do admin', () => {
  test('só o preço corrigido já torna o item editado: aumentar é recusado, diminuir guarda a mudança com o preço novo', async () => {
    let pedido = await pedir({ itens: [item('Tomate Caixa', 10, 7500), item('Jiló Caixa', 1, 4000)] });
    await editar(doItem(pedido, 'Tomate'), { precoCentavos: 7000, motivo: 'Combinado' });
    pedido = await ver(pedido);
    expect(codigo(await alterar(pedido, { Tomate: 11 }))).toBe('ITEM_AJUSTADO');
    pedido = (await alterar(pedido, { Tomate: 8 })).body.data.pedido;
    expect(doItem(pedido, 'Tomate')).toMatchObject({ quantidadePedida: 10, quantidade: 8, precoCentavos: 7000, subtotalCentavos: 56000 });
    expect(doItem(pedido, 'Tomate').mudancas.map(({ qtdAntes, qtdDepois, motivo }) => [qtdAntes, qtdDepois, motivo])).toEqual([[10, 10, 'Combinado'], [10, 8, 'Diminuído pelo cliente.']]);
    // O item que o cliente mudou, sem nunca ter sido editado, não ganha linha.
    expect(codigo(await alterar(pedido, { 'Jiló': 5 }))).toBe('ok');
    expect(await sql('select 1 from nota_edicoes')).toHaveLength(2);
  });

  test('tirar o último item que resta é recusado, e o caminho é cancelar; depois de removido pelo cliente, o admin ainda devolve', async () => {
    let pedido = await pedir({ itens: [item('Tomate Caixa', 10, 7500), item('Jiló Caixa', 1, 4000)] });
    await editar(doItem(pedido, 'Tomate'), { quantidade: 6 });
    await editar(doItem(pedido, 'Jiló'), { quantidade: 0 });
    pedido = await ver(pedido);
    expect(codigo(await alterar(pedido, { Tomate: null }))).toBe('PEDIDO_VAZIO');
    await editar(doItem(pedido, 'Jiló'), { quantidade: 1 });
    pedido = (await alterar(await ver(pedido), { Tomate: null })).body.data.pedido;
    expect(pedido).toMatchObject({ quantosItens: 1, totalCentavos: 4000 });
    expect(codigo(await editar(doItem(pedido, 'Tomate'), { quantidade: 2 }))).toBe('ok');
    expect(await ver(pedido)).toMatchObject({ quantosItens: 2, totalCentavos: 19000 });
    expect(doItem(await ver(pedido), 'Tomate').mudancas.map(({ qtdDepois }) => qtdDepois)).toEqual([6, 0, 2]);
  });

  test('duas alterações do cliente ao mesmo tempo no item editado: uma vale, a outra vê que mudou', async () => {
    let pedido = await pedir({ itens: [item('Tomate Caixa', 10, 7500)] });
    await editar(pedido.itens[0], { quantidade: 6 });
    pedido = await ver(pedido);
    expect(await emFila([() => alterar(pedido, { Tomate: 5 }), () => alterar(pedido, { Tomate: 5 })])).toEqual(['ok', 'PEDIDO_MUDOU']);
    expect(await sql('select 1 from nota_edicoes')).toHaveLength(2);
  });
});
