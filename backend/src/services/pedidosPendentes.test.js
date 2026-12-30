// Pedidos, do admin (RN01 a RN09 e RN22): o que está em nota aberta, de qualquer data, por cliente, sem valores, e os avisos do topo.
const { randomUUID } = require('crypto');
const { criarBanco, pararRelogioDoRls } = require('../../tests/bancoTemporario');
const { criarCenario } = require('../../tests/cenario');
const { ADMIN, FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { escrever, lerComo } = require('../config/transacao');
const { somarDias } = require('../lib/datas');
const notaModel = require('../models/notaModel');
const painelService = require('./painelService');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const HOJE = '2026-12-27';
const entregasDe = ({ clientes }) => clientes.flatMap(({ entregas }) => entregas);
const notasDe = (data) => entregasDe(data).map(({ notaId }) => notaId).sort();

describe('quais notas', () => {
  let banco;
  let cenario;
  let contexto;
  beforeAll(async () => {
    banco = await criarBanco();
    await pararRelogioDoRls(banco.pool, INICIO);
    cenario = await escrever(banco.pool, (db) => criarCenario(db, new Date(INICIO)));
    contexto = { pool: banco.pool, now: () => new Date(INICIO) };
  });
  afterAll(() => banco?.apagar());

  test('todas as abertas com pedido enviado, de qualquer dia e também de cliente desativado, conferidas com uma consulta à parte', async () => {
    const abertas = (await banco.pool.query("select distinct n.id from notas n, pedidos p where p.nota_id = n.id and p.status = 'enviado' and n.status = 'aberta'")).rows.map(({ id }) => id).sort();
    expect(abertas.length).toBeGreaterThan(5);
    const data = await painelService.verPedidos(contexto, cenario.viewer.admin.id, {});
    expect(notasDe(data)).toEqual(abertas);
    expect(data.clientes.map(({ nome }) => nome)).toEqual(['A', 'B', 'C']);
    const doCenario = cenario.linhas.notas.filter(({ nota, chave }) => nota.status === 'aberta' && nota.dia < 0 && abertas.includes(chave));
    expect(data.avisos.atrasados).toBe(doCenario.length);
  });

  test('só pelo RLS: funcionário e cliente não leem as que não são deles', async () => {
    const lidas = async ({ id }) => (await lerComo(banco.pool, id, (db) => notaModel.listarPendentes(db))).map(({ notaId }) => notaId).sort();
    const { admin, funcionario1, clienteA } = cenario.viewer;
    const todas = await lidas(admin);
    const daChave = new Map(cenario.linhas.notas.map((linha) => [linha.chave, linha]));
    expect(await lidas(funcionario1)).toEqual(todas.filter((id) => [0, 1].includes(daChave.get(id).nota.dia)));
    expect(await lidas(clienteA)).toEqual(todas.filter((id) => daChave.get(id).dono === 'A'));
  });
});

describe('o que vem na resposta', () => {
  const relogio = { agora: INICIO };
  const TELEFONES = { A: '10900000011', B: '10900000012' };
  const DOCUMENTO = '12345678000199';
  const pessoas = {};
  const lojas = {};
  const ruas = {};
  const unidades = {};
  const vinculos = {};
  let banco;
  let sistema;
  const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

  beforeAll(async () => {
    banco = await criarBanco();
    sistema = await ligar(banco, relogio);
    pessoas.admin = await sistema.admin();
    const adminId = await sistema.idDe(ADMIN.telefone);
    pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
    pessoas.ninguem = sistema.navegador();
    for (const quem of ['A', 'B']) {
      const dados = await sistema.comoCliente(quem, TELEFONES[quem]);
      lojas[quem] = dados.clienteId;
      pessoas[quem] = await sistema.dentro(dados);
      ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `Rua de ${quem}`]))[0].id;
    }
    await sql('update clientes set documento = $1', [DOCUMENTO]);
    for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
    for (const [nome, unidade, conteudo] of [['Tomate', 'Caixa', '20 kg'], ['Couve', 'Molho', null]]) {
      const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
      vinculos[nome] = (await sql('insert into produto_unidades (produto_id, unidade_id, conteudo, principal) values ($1, $2, $3, true) returning id', [id, unidades[unidade], conteudo]))[0].id;
    }
    await sql('insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, 75, $2, $3)', [vinculos.Tomate, new Date(INICIO - 60_000), adminId]);
  });
  afterAll(async () => {
    await sistema?.desligar();
    await banco?.apagar();
  });
  beforeEach(async () => {
    relogio.agora = INICIO;
    await sql('truncate notas cascade');
  });

  const chamar = async (quem, metodo, caminho, corpo) => {
    const res = await pessoas[quem].chamar(metodo, caminho, corpo);
    expect([caminho, res.status, res.body.error]).toEqual([caminho, res.status < 300 ? res.status : 200, undefined]);
    return res.body.data;
  };
  const ver = (filtro = '') => chamar('admin', 'get', `/painel/pedidos${filtro}`);
  const TOMATE = (quantidade = 10) => ({ produtoUnidadeId: vinculos.Tomate, quantidade, precoCentavos: 7500 });
  const COUVE = (quantidade = 5) => ({ produtoUnidadeId: vinculos.Couve, quantidade });
  const escrito = (nome) => ({ nome, unidadeId: unidades.Caixa, quantidade: 2 });
  async function pedir(quem, dados, dia = 3) {
    relogio.agora += 1000;
    const { pedido } = await chamar(quem, 'post', '/pedidos', { id: randomUUID(), dataEntrega: somarDias(HOJE, dia), enderecoId: ruas[quem], itens: [], ...dados });
    const [{ nota_id: notaId }] = await sql('select nota_id from pedidos where id = $1', [pedido.id]);
    return { ...pedido, notaId };
  }
  const levar = (notaId, dia) => sql('update notas set data_entrega = $1 where id = $2', [somarDias(HOJE, dia), notaId]);
  const editar = (item, quantidade) => chamar('admin', 'put', `/notas/itens/${item.id}`, { quantidade, quantidadeVista: item.quantidade, ...(item.precoCentavos !== null && { precoVistoCentavos: item.precoCentavos }), motivo: 'Faltou na lavoura' });
  const agir = async (notaId, acao) => {
    const { nota } = await chamar('admin', 'get', `/notas/${notaId}`);
    return chamar('admin', 'post', `/notas/${notaId}/${acao}`, acao === 'confirmar' ? { marca: nota.marca } : {});
  };

  test('cinco pedidos do mesmo cliente, dia e endereço: um cartão com os cinco separados; a resposta inteira, sem valor, telefone nem documento', async () => {
    const um = await pedir('A', { itens: [TOMATE(), COUVE()], observacao: 'cedo' });
    for (let i = 0; i < 3; i += 1) await pedir('A', { itens: [COUVE(1)] });
    relogio.agora += 1000;
    const daEquipe = await chamar('funcionario', 'post', `/pedir-para/${lojas.A}/pedidos`, { id: randomUUID(), dataEntrega: somarDias(HOJE, 3), enderecoId: ruas.A, itens: [COUVE(2)], itensDigitados: [escrito('gilo')] });
    const data = await ver();
    const item = (dados) => ({ id: expect.any(String), nomeDigitado: null, observacao: null, conteudo: null, situacao: 'ok', soDestaVez: false, ...dados });
    const couve = (n) => item({ nome: 'Couve', unidade: 'Molho', quantidadePedida: n, quantidade: n });
    const pedido = (dados) => ({ id: expect.any(String), criadoEm: expect.stringMatching(/^2026-12-27T18:00:0\d\.000Z$/), pelaEquipe: false, observacao: null, ...dados });
    expect(data).toEqual({
      hoje: HOJE, amanha: '2026-12-28', avisos: { aguardando: 1, semPreco: 5, atrasados: 0 },
      clientes: [{ id: lojas.A, nome: 'Loja de A', entregas: [{
        notaId: um.notaId, numero: um.notaNumero, dataEntrega: '2026-12-30', endereco: 'Rua de A', semPreco: 5,
        pedidos: [
          pedido({ id: um.id, observacao: 'cedo', itens: [couve(5), item({ nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', quantidadePedida: 10, quantidade: 10 })] }),
          ...Array(3).fill(pedido({ itens: [couve(1)] })),
          pedido({ id: daEquipe.pedidoId, pelaEquipe: true, itens: [couve(2), item({ nome: 'gilo', nomeDigitado: 'gilo', unidade: 'Caixa', quantidadePedida: 2, quantidade: 2, situacao: 'aguardando' })] }),
        ],
      }] }],
    });
    const texto = JSON.stringify(data);
    expect(texto).not.toMatch(/centavos|"(preco|valor|total|subtotal)|telefone|documento|criadoPor|versao|marca/i);
    for (const proibido of [DOCUMENTO, ...Object.values(TELEFONES), ADMIN.telefone, FUNCIONARIO.telefone, FUNCIONARIO.nome, '7500', '75.00']) expect(texto).not.toContain(proibido);
  });

  test('editado, removido, não atendido, aguardando, ligado a um produto e aceito só desta vez: cada um se distingue', async () => {
    const pedido = await pedir('A', { itens: [TOMATE(), COUVE()], itensDigitados: ['gilo', 'caqui', 'uva', 'tomatinho', 'Tomate'].map(escrito) });
    const de = (nome, digitado = null) => pedido.itens.find((i) => i.nome === nome && i.nomeDigitado === digitado);
    await editar(de('Tomate'), 8);
    await editar(de('Couve'), 0);
    let versao = 3;
    const resolver = (nome, forma, dados) => chamar('admin', 'post', `/itens-aguardando/${de(nome, nome).id}/${forma}`, { versao: versao++, ...dados });
    const [{ id: produtoId }] = await sql("select id from produtos where nome = 'Tomate'");
    await resolver('caqui', 'aceitar');
    await resolver('uva', 'recusar', { motivo: 'Acabou' });
    await resolver('tomatinho', 'ligar', { produtoId });
    await resolver('Tomate', 'ligar', { produtoId });
    const { avisos, clientes } = await ver();
    const itens = clientes[0].entregas[0].pedidos[0].itens.map((i) => [i.nome, i.nomeDigitado, i.quantidade, i.quantidadePedida, i.situacao, i.soDestaVez]);
    expect(itens).toHaveLength(7);
    expect(itens).toEqual(expect.arrayContaining([
      ['Tomate', null, 8, 10, 'ok', false], ['Couve', null, 0, 5, 'ok', false], ['gilo', 'gilo', 2, 2, 'aguardando', false], ['caqui', 'caqui', 2, 2, 'ok', true],
      ['uva', 'uva', 0, 2, 'recusado', false], ['Tomate', 'tomatinho', 2, 2, 'ok', false], ['Tomate', 'Tomate', 2, 2, 'ok', false],
    ]));
    // Removida, a couve não espera preço: só o caqui.
    expect(avisos).toEqual({ aguardando: 1, semPreco: 1, atrasados: 0 });
  });

  test('clientes em ordem alfabética, a entrega mais próxima primeiro, dois endereços em dois cartões, e a data filtra sem mudar os avisos', async () => {
    await sql("update clientes set nome = 'Águia' where id = $1", [lojas.B]);
    const [{ id: outra }] = await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Avenida de A') returning id", [lojas.A]);
    try {
      const longe = await pedir('A', { itens: [COUVE()] }, 14);
      const rua = await pedir('A', { itens: [COUVE()] }, 3);
      const avenida = await pedir('A', { itens: [COUVE()], enderecoId: outra }, 3);
      const velha = await pedir('A', { itens: [COUVE()] }, 5);
      await levar(velha.notaId, -1);
      const doB = await pedir('B', { itens: [TOMATE()], itensDigitados: [escrito('gilo')] }, 3);
      const resumo = ({ clientes }) => clientes.map(({ nome, entregas }) => [nome, entregas.map(({ notaId }) => notaId)]);
      const todas = await ver();
      expect(resumo(todas)).toEqual([['Águia', [doB.notaId]], ['Loja de A', [velha, rua, avenida, longe].map(({ notaId }) => notaId)]]);
      expect(todas.avisos).toEqual({ aguardando: 1, semPreco: 4, atrasados: 1 });
      for (const [dia, esperadas] of [[-1, [['Loja de A', [velha.notaId]]]], [3, [['Águia', [doB.notaId]], ['Loja de A', [rua.notaId, avenida.notaId]]]], [4, []], [14, [['Loja de A', [longe.notaId]]]]]) {
        const doDia = await ver(`?data=${somarDias(HOJE, dia)}`);
        expect([dia, resumo(doDia)]).toEqual([dia, esperadas]);
        expect([dia, doDia.avisos]).toEqual([dia, todas.avisos]);
      }
    } finally {
      await sql("update clientes set nome = 'Loja de B' where id = $1", [lojas.B]);
    }
  });

  test('os avisos têm o número da tela que cada um abre', async () => {
    const um = await pedir('A', { itens: [TOMATE(), COUVE()], itensDigitados: [escrito('gilo'), escrito('caqui')] });
    await chamar('admin', 'post', `/itens-aguardando/${um.itens.find((i) => i.nome === 'gilo').id}/aceitar`, { versao: 1 });
    await levar((await pedir('B', { itens: [COUVE()] })).notaId, -4);
    // Pedido cancelado e nota que não está aberta não contam em nenhum.
    await chamar('A', 'post', `/pedidos/${(await pedir('A', { itens: [COUVE()], itensDigitados: [escrito('uva')] })).id}/cancelar`, {});
    const saiu = await pedir('B', { itens: [COUVE()], itensDigitados: [escrito('uva')] });
    await levar(saiu.notaId, -2);
    await sql("update notas set status = 'em_rota' where id = $1", [saiu.notaId]);
    const { avisos, ...resto } = await ver();
    const { precos, avulsos } = await chamar('admin', 'get', '/precos');
    expect(avisos).toEqual({
      aguardando: (await chamar('admin', 'get', '/itens-aguardando')).itens.length,
      semPreco: precos.reduce((soma, preco) => soma + preco.itensSemPreco, 0) + avulsos.length,
      atrasados: entregasDe(resto).filter(({ dataEntrega }) => dataEntrega < HOJE).length,
    });
    expect(avisos).toEqual({ aguardando: 1, semPreco: 3, atrasados: 1 });
  });

  test('confirmar tira; reabrir e pedido da equipe em nota confirmada trazem de volta; cancelar um pedido tira só ele, e o último, a nota', async () => {
    const [um, dois] = [await pedir('A', { itens: [TOMATE()] }), await pedir('A', { itens: [TOMATE(1)] })];
    const vistos = async () => entregasDe(await ver()).map(({ pedidos }) => pedidos.map(({ id }) => id));
    expect(await vistos()).toEqual([[um.id, dois.id]]);
    await agir(um.notaId, 'confirmar');
    expect(await vistos()).toEqual([]);
    await agir(um.notaId, 'reabrir');
    expect(await vistos()).toEqual([[um.id, dois.id]]);
    await agir(um.notaId, 'confirmar');
    relogio.agora += 1000;
    const { pedidoId } = await chamar('admin', 'post', `/pedir-para/${lojas.A}/pedidos`, { id: randomUUID(), dataEntrega: somarDias(HOJE, 3), enderecoId: ruas.A, itens: [TOMATE(3)] });
    expect(await vistos()).toEqual([[um.id, dois.id, pedidoId]]);
    for (const [id, ficam] of [[dois.id, [[um.id, pedidoId]]], [um.id, [[pedidoId]]], [pedidoId, []]]) {
      await chamar('admin', 'post', `/notas/pedidos/${id}/cancelar`, { versao: 1, motivo: 'x' });
      expect(await vistos()).toEqual(ficam);
    }
  });

  test('lida enquanto a nota é confirmada, reaberta e recebe pedido: ou vem inteira, ou não vem', async () => {
    const { notaId } = await pedir('A', { itens: [TOMATE(), COUVE()] });
    await levar(notaId, -1);
    let acabou = false;
    const mudar = async () => {
      for (let i = 0; i < 15; i += 1) {
        // Dois pedidos na mesma transação, e a nota sai e volta.
        await escrever(banco.pool, async (db) => {
          const novos = (await db.query("insert into pedidos (nota_id, criado_por) select $1, criado_por from pedidos where nota_id = $1 limit 1 returning id", [notaId])).rows;
          const [{ id }] = (await db.query('insert into pedidos (nota_id, criado_por) select nota_id, criado_por from pedidos where id = $1 returning id', [novos[0].id])).rows;
          for (const pedidoId of [novos[0].id, id]) await db.query("insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue) values ($1, $2, 'Couve', 'Molho', 1, 1)", [pedidoId, vinculos.Couve]);
        });
        await sql("update notas set status = 'confirmada' where id = $1", [notaId]);
        await sql("update notas set status = 'aberta' where id = $1", [notaId]);
      }
      acabou = true;
    };
    const lidas = new Set();
    const lerSempre = async () => {
      while (!acabou) {
        const { avisos, clientes } = await ver();
        const pedidos = entregasDe({ clientes }).flatMap((e) => e.pedidos);
        lidas.add(pedidos.length);
        // "Sem preço" sai de outra consulta: durante uma mudança, pode ser de um instante depois. Parado, confere no fim.
        expect(avisos).toMatchObject({ aguardando: 0, atrasados: pedidos.length === 0 ? 0 : 1 });
        expect(pedidos.every(({ itens }) => itens.length > 0)).toBe(true);
        expect(pedidos.length === 0 || pedidos.length % 2 === 1).toBe(true);
      }
    };
    await Promise.all([mudar(), lerSempre(), lerSempre()]);
    expect(lidas.size).toBeGreaterThan(2);
    const { avisos, ...fim } = await ver();
    expect([entregasDe(fim)[0].pedidos.length, avisos.semPreco]).toEqual([31, 31]);
  });

  test('mais de cem notas vêm todas, e o atraso vira à meia-noite de São Paulo', async () => {
    await sql("insert into enderecos (cliente_id, descricao) select $1, 'Muitas ' || g from generate_series(1, 120) g", [lojas.A]);
    const adminId = await sistema.idDe(ADMIN.telefone);
    await sql(`with n as (insert into notas (cliente_id, endereco_id, data_entrega) select $1, id, $2 from enderecos where descricao like 'Muitas %' returning id)
      insert into pedidos (nota_id, criado_por) select id, $3 from n`, [lojas.A, HOJE, adminId]);
    relogio.agora = Date.parse('2026-12-28T02:59:59.999Z');
    const antes = await ver();
    expect([entregasDe(antes).length, antes.hoje, antes.amanha, antes.avisos.atrasados]).toEqual([120, HOJE, '2026-12-28', 0]);
    relogio.agora += 1;
    const depois = await ver();
    expect([entregasDe(depois).length, depois.hoje, depois.amanha, depois.avisos.atrasados]).toEqual([120, '2026-12-28', '2026-12-29', 120]);
  });

  test('só o admin; data errada e campo desconhecido são recusados', async () => {
    await pedir('A', { itens: [TOMATE()] });
    for (const [quem, status] of [['ninguem', 401], ['A', 403], ['funcionario', 403]]) {
      for (const filtro of ['', `?data=${somarDias(HOJE, 3)}`]) {
        const res = await pessoas[quem].chamar('get', `/painel/pedidos${filtro}`);
        expect([quem, res.status, JSON.stringify(res.body).includes('Loja de')]).toEqual([quem, status, false]);
      }
    }
    for (const filtro of ['?data=28/12/2026', '?data=2026-02-30', '?data=0000-01-01', '?data=', '?data=2026-12-28&data=2026-12-29']) {
      const { status, body } = await pessoas.admin.chamar('get', `/painel/pedidos${filtro}`);
      expect([filtro, status, body.error.code, body.error.field]).toEqual([filtro, 400, 'CAMPO_INVALIDO', 'data']);
    }
    expect((await pessoas.admin.chamar('get', '/painel/pedidos?x=1')).body.error.code).toBe('CAMPO_DESCONHECIDO');
    expect(await ver('?data=2099-01-01')).toMatchObject({ hoje: HOJE, clientes: [] });
  });
});
