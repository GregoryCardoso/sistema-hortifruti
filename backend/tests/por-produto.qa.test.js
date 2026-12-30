// Etapa 1.9c, além de `porProduto.test.js`: a soma contra os itens lidos crus do banco, depois de muitas ações pela API; lida enquanto tudo muda; e o que cada perfil alcança no banco.
const { randomUUID } = require('crypto');
const { lerComo } = require('../src/config/transacao');
const { somarDias } = require('../src/lib/datas');
const coletaModel = require('../src/models/coletaModel');
const { criarBanco, pararRelogioDoRls } = require('./bancoTemporario');
const { ADMIN, FUNCIONARIO, ligar } = require('./loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const HOJE = '2026-12-27';
const QUEM = ['A', 'B', 'C', 'D', 'E', 'F'];
const relogio = { agora: INICIO };
const pessoas = {}, ids = {}, lojas = {}, ruas = {}, unidades = {}, produtos = {}, vinculos = {};
let banco, sistema, erros;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  await pararRelogioDoRls(banco.pool, INICIO);
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = await sistema.idDe(ADMIN.telefone);
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  ids.funcionario = await sistema.idDe(FUNCIONARIO.telefone);
  for (const [i, quem] of QUEM.entries()) {
    const dados = await sistema.comoCliente(quem, `1090000003${i}`);
    lojas[quem] = dados.clienteId;
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(dados.telefone);
    ruas[quem] = [];
    for (const rua of ['Rua', 'Galpão']) ruas[quem].push((await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `${rua} de ${quem}`]))[0].id);
  }
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  for (const [nome, quais] of [['Tomate', ['Caixa', 'Kg']], ['Couve', ['Molho']], ['Água de coco', ['Caixa']]]) {
    produtos[nome] = (await sql('insert into produtos (nome) values ($1) returning id', [nome]))[0].id;
    for (const unidade of quais) {
      const [{ id }] = await sql('insert into produto_unidades (produto_id, unidade_id) values ($1, $2) returning id', [produtos[nome], unidades[unidade]]);
      vinculos[`${nome} ${unidade}`] = id;
      await sql('insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, 75, $2, $3)', [id, new Date(INICIO - 60_000), ids.admin]);
    }
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
// Erro 500 e travamento passam por `console.error`: nenhum teste pode terminar com um.
beforeEach(async () => {
  relogio.agora = INICIO;
  erros = jest.spyOn(console, 'error').mockImplementation(() => {});
  await sql('truncate notas, coletas cascade');
});
afterEach(() => {
  const inesperados = erros.mock.calls.map(String);
  erros.mockRestore();
  expect(inesperados).toEqual([]);
});

const chamar = (quem, metodo, caminho, dados) => pessoas[quem].chamar(metodo, caminho, dados);
async function certo(quem, metodo, caminho, dados) {
  const { status, body } = await chamar(quem, metodo, caminho, dados);
  expect([caminho, status < 300, body.error]).toEqual([caminho, true, undefined]);
  return body.data;
}
const item = (qual, quantidade) => ({ produtoUnidadeId: vinculos[qual], quantidade, precoCentavos: 7500 });
const escrito = (nome, unidade = 'Caixa', quantidade = 2) => ({ nome, unidadeId: unidades[unidade], quantidade });
async function pedir(quem, { dia, rua = 0, itens = [], itensDigitados = [] }) {
  relogio.agora += 1000;
  const { pedido } = await certo(quem, 'post', '/pedidos', { id: randomUUID(), dataEntrega: somarDias(HOJE, dia), enderecoId: ruas[quem][rua], itens, itensDigitados });
  const [{ nota_id: notaId }] = await sql('select nota_id from pedidos where id = $1', [pedido.id]);
  return { ...pedido, quem, notaId };
}
const doItem = ({ itens }, nome) => itens.find((i) => i.nome === nome);
const versaoDe = async ({ id }) => (await sql('select versao from pedidos where id = $1', [id]))[0].versao;
const editar = ({ id, quantidade, precoCentavos }, nova) => certo('admin', 'put', `/notas/itens/${id}`, { quantidade: nova, quantidadeVista: quantidade, precoVistoCentavos: precoCentavos, motivo: 'Faltou' });
const resolver = async (pedido, nome, forma, dados) => certo('admin', 'post', `/itens-aguardando/${doItem(pedido, nome).id}/${forma}`, { versao: await versaoDe(pedido), ...dados });
const cancelarPedido = async (pedido) => certo('admin', 'post', `/notas/pedidos/${pedido.id}/cancelar`, { versao: await versaoDe(pedido), motivo: 'Choveu' });
async function agir(notaId, acao, dados) {
  const { nota } = await certo('admin', 'get', `/notas/${notaId}`);
  return certo('admin', 'post', `/notas/${notaId}/${acao}`, { ...(acao !== 'reabrir' && { marca: nota.marca }), ...dados });
}
// Emite, com as outras notas do dia já vistas quando a data muda.
async function emitir(notaId, dia) {
  const [{ cliente_id: cliente, endereco_id: endereco }] = await sql('select cliente_id, endereco_id from notas where id = $1', [notaId]);
  const dataEntrega = somarDias(HOJE, dia);
  const outras = await sql("select id from notas where cliente_id = $1 and endereco_id = $2 and data_entrega = $3 and id <> $4 and status <> 'cancelada'", [cliente, endereco, dataEntrega, notaId]);
  await agir(notaId, 'confirmar', { dataEntrega, outrasVistas: outras.map(({ id }) => id) });
  return outras.length;
}
const consulta = (dia) => `/painel/pedidos/por-produto${dia === undefined ? '' : `?data=${somarDias(HOJE, dia)}`}`;

// Tabelas lidas cruas, sem filtro no banco. Quem entra e a conta, em milésimos, são daqui.
async function contaAParte(dia) {
  const porId = async (tabela, campos) => new Map((await sql(`select ${campos} from ${tabela}`)).map((l) => [l.id, l]));
  const [notas, pedidos, dosProdutos, dosVinculos, dasUnidades] = [
    await porId('notas', 'id, cliente_id, status::text, data_entrega::text as dia'), await porId('pedidos', 'id, nota_id, status::text'),
    await porId('produtos', 'id, nome'), await porId('produto_unidades', 'id, produto_id, unidade_id'), await porId('unidades', 'id, nome'),
  ];
  const somas = new Map();
  let aguardando = 0;
  for (const i of await sql('select *, qtd_entregue::text as quantidade, situacao::text as onde from pedido_itens')) {
    const pedido = pedidos.get(i.pedido_id);
    const nota = notas.get(pedido.nota_id);
    if (nota.status !== 'aberta' || pedido.status !== 'enviado' || (dia !== undefined && nota.dia !== somarDias(HOJE, dia))) continue;
    if (i.onde === 'aguardando') aguardando += 1;
    const milesimos = Math.round(Number(i.quantidade) * 1000);
    if (i.onde !== 'ok' || milesimos === 0) continue;
    const vinculo = dosVinculos.get(i.produto_unidade_id);
    const nome = vinculo ? dosProdutos.get(vinculo.produto_id).nome : i.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const chave = [vinculo ? 'produto' : 'escrito', nome, dasUnidades.get(vinculo?.unidade_id ?? i.unidade_digitada_id).nome].join('|');
    if (!somas.has(chave)) somas.set(chave, { milesimos: 0, clientes: new Set() });
    somas.get(chave).milesimos += milesimos;
    somas.get(chave).clientes.add(nota.cliente_id);
  }
  return { aguardando, linhas: [...somas].map(([chave, s]) => `${chave}|${s.milesimos / 1000}|${s.clientes.size}`).sort() };
}
const emTexto = ({ aguardando, linhas }) => ({
  aguardando,
  linhas: linhas.map((l) => [l.tipo, l.tipo === 'escrito' ? l.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() : l.nome, l.unidade, l.total, l.clientes].join('|')).sort(),
});
async function conferirTudo() {
  for (const dia of [undefined, ...Array(16).keys()]) {
    const soma = await certo('admin', 'get', consulta(dia));
    expect([dia, emTexto(soma)]).toEqual([dia, await contaAParte(dia)]);
    // Nunca duas linhas iguais, e sempre na ordem da tela.
    const nomes = soma.linhas.map(({ nome }) => nome);
    expect(nomes).toEqual([...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR')));
  }
  return contaAParte();
}

test('seis clientes, dois endereços e 48 pedidos com tudo que o admin pode fazer: a soma é igual à conta sobre os itens crus, em cada data e em todas', async () => {
  const pedidos = [];
  for (let i = 0; i < 48; i += 1) {
    pedidos.push(await pedir(QUEM[i % 6], {
      dia: 2 + (i % 5), rua: Math.floor(i / 6) % 2,
      itens: [item('Tomate Caixa', 2 + (i % 7)), item('Tomate Kg', (1 + (i % 9)) / 10), item('Couve Molho', 3)],
      itensDigitados: i % 4 === 3 ? [escrito(['Jiló', 'JILO', 'Maxixe'][i % 3]), escrito('caqui', i % 8 === 3 ? 'Kg' : 'Caixa')] : [],
    }));
  }
  await conferirTudo();
  const feito = {};
  const fez = (o) => (feito[o] = (feito[o] ?? 0) + 1);
  for (const [i, pedido] of pedidos.entries()) {
    if (i % 5 === 0) await editar(doItem(pedido, 'Tomate'), i % 2).then(() => fez(i % 2 ? 'editado' : 'removido'));
    if (i % 7 === 1) await editar(doItem(pedido, 'Couve'), 1).then(() => fez('editado'));
    if (i % 4 === 3) {
      const primeiro = pedido.itens.find((x) => x.situacao === 'aguardando' && x.nome !== 'caqui');
      const forma = ['aceitar', 'recusar', 'ligar', 'aceitar', 'deixar'][i % 5];
      if (forma !== 'deixar') await resolver(pedido, primeiro.nome, forma, { recusar: { motivo: 'Acabou' }, ligar: { produtoId: produtos['Água de coco'] } }[forma]);
      fez(forma);
    }
    if (i % 11 === 2) await cancelarPedido(pedido).then(() => fez('pedido cancelado'));
  }
  await conferirTudo();

  // Só as notas sem nada a resolver podem ser emitidas.
  const prontas = await sql(
    `select n.id, n.data_entrega - $1::date as dia from notas n join pedidos p on p.nota_id = n.id and p.status = 'enviado' join pedido_itens i on i.pedido_id = p.id
     where n.status = 'aberta' group by n.id having bool_and(i.situacao <> 'aguardando' and (i.preco_unitario is not null or i.qtd_entregue = 0 or i.situacao = 'recusado')) and sum(i.qtd_entregue) filter (where i.situacao = 'ok') > 0 order by n.numero`,
    [HOJE]
  );
  for (const [j, { id, dia }] of prontas.entries()) {
    const acao = ['emitir', 'emitir em outro dia', 'cancelar', 'reabrir', 'reabrir em outro dia'][j % 5];
    const outroDia = acao.endsWith('outro dia');
    if (acao === 'cancelar') await agir(id, 'cancelar', { motivo: 'Choveu' });
    else {
      await emitir(id, outroDia ? dia + 5 : dia);
      if (acao.startsWith('reabrir')) await agir(id, 'reabrir');
    }
    fez(acao);
  }
  // O produto mudou de nome depois do pedido, saiu do catálogo, e um cliente foi desativado.
  await sql("update produtos set nome = 'Verdura', ativo = false where id = $1", [produtos.Couve]);
  await sql('update clientes set ativo = false where id = $1', [lojas.F]);
  try {
    const fim = await conferirTudo();
    expect(Object.keys(feito).sort()).toEqual(['aceitar', 'cancelar', 'deixar', 'editado', 'emitir', 'emitir em outro dia', 'ligar', 'pedido cancelado', 'reabrir', 'reabrir em outro dia', 'recusar', 'removido']);
    expect(fim.aguardando).toBeGreaterThan(0);
    expect(fim.linhas.filter((l) => l.startsWith('produto|Verdura|Molho|'))).toHaveLength(1);
    expect(fim.linhas.some((l) => l.startsWith('escrito|jilo|Caixa|'))).toBe(true);
  } finally {
    await sql("update produtos set nome = 'Couve', ativo = true where id = $1", [produtos.Couve]);
    await sql('update clientes set ativo = true');
  }
});

test('duas notas do cliente no mesmo dia e endereço (RN66): somam juntas, com o cliente contado uma vez; emitir uma tira só a parte dela', async () => {
  const um = await pedir('A', { dia: 3, itens: [item('Tomate Caixa', 10)] });
  const dois = await pedir('A', { dia: 5, itens: [item('Tomate Caixa', 4)] });
  await pedir('A', { dia: 5, rua: 1, itens: [item('Tomate Caixa', 1)] });
  expect(await emitir(um.notaId, 5)).toBe(1);
  expect((await contaAParte(5)).linhas).toEqual(['produto|Tomate|Caixa|5|1']);
  await conferirTudo();
  await agir(um.notaId, 'reabrir');
  await pedir('B', { dia: 5, itens: [item('Tomate Caixa', 2)] });
  expect(emTexto(await certo('admin', 'get', consulta(5))).linhas).toEqual(['produto|Tomate|Caixa|17|2']);
  await conferirTudo();
  await emitir(dois.notaId, 5);
  expect(emTexto(await certo('admin', 'get', consulta(5))).linhas).toEqual(['produto|Tomate|Caixa|13|2']);
  await conferirTudo();
});

test('lida sem parar enquanto entram pedidos, notas são emitidas em outra data, reabertas e canceladas e itens são aceitos: nenhum erro nem soma de dois instantes', async () => {
  // Cada pedido tem o mesmo tanto dos dois produtos. Uma soma com metade de uma ação sairia diferente.
  const par = (quantidade) => ({ itens: [item('Tomate Caixa', quantidade), item('Couve Molho', quantidade)] });
  const notas = [];
  for (const quem of QUEM) notas.push(await pedir(quem, { dia: 4, ...par(3) }));
  // Resolver troca um aguardando por 2 na soma: os dois lados têm de mudar juntos.
  const nomes = ['um', 'dois', 'tres', 'quatro', 'cinco', 'seis'];
  const escritos = await pedir('A', { dia: 8, itensDigitados: nomes.map((nome) => escrito(nome)) });
  let acabou = false;
  const lidas = [];
  const ler = async (dia) => {
    while (!acabou) lidas.push([dia, await chamar('admin', 'get', consulta(dia))]);
  };
  const acoes = [
    ...notas.map(async ({ notaId }, i) => {
      if (i % 3 === 2) return agir(notaId, 'cancelar', { motivo: 'x' });
      for (let vez = 0; vez < 3; vez += 1) {
        await emitir(notaId, vez % 2 ? 4 : 9);
        await agir(notaId, 'reabrir');
      }
      return i === 0 && emitir(notaId, 9);
    }),
    ...QUEM.map(async (quem) => {
      for (const quantidade of [1, 2, 5]) await certo(quem, 'post', '/pedidos', { id: randomUUID(), dataEntrega: somarDias(HOJE, 6), enderecoId: ruas[quem][1], itensDigitados: [], ...par(quantidade) });
    }),
    (async () => {
      for (const nome of nomes) await resolver(escritos, nome, 'aceitar');
    })(),
  ];
  await Promise.all([Promise.all(acoes).finally(() => (acabou = true)), ler(), ler(), ler(4), ler(9)]);

  const vistas = new Set();
  for (const [dia, { status, body }] of lidas) {
    expect([dia, status, body.error]).toEqual([dia, 200, undefined]);
    const total = (nome) => body.data.linhas.filter((l) => l.nome === nome).map((l) => [l.total, l.clientes])[0] ?? [0, 0];
    expect([dia, total('Tomate')]).toEqual([dia, total('Couve')]);
    if (dia === undefined) {
      const aceitos = body.data.linhas.filter((l) => l.tipo === 'escrito');
      expect(aceitos.length + body.data.aguardando).toBe(nomes.length);
      expect(aceitos.every((l) => l.total === 2)).toBe(true);
    }
    vistas.add(JSON.stringify([dia, body.data]));
  }
  // Leu mesmo no meio: viu várias somas diferentes.
  expect(vistas.size).toBeGreaterThan(8);
  await conferirTudo();
  const fim = emTexto(await certo('admin', 'get', consulta()));
  expect(fim.aguardando).toBe(0);
  // Seis clientes com 8 cada, e as três notas do começo que ficaram abertas, de 3.
  expect(fim.linhas).toEqual(expect.arrayContaining(['produto|Tomate|Caixa|57|6', 'produto|Couve|Molho|57|6']));
});

test('no banco, a mesma consulta como cliente só alcança o que é dele; ninguém além do admin passa pela API, de nenhum jeito', async () => {
  await pedir('A', { dia: 3, itens: [item('Tomate Caixa', 10)] });
  await pedir('B', { dia: 3, itens: [item('Tomate Caixa', 3)] });
  const direto = (quem) => lerComo(banco.pool, ids[quem], (db) => coletaModel.somarPendentes(db));
  const tomate = (linhas) => linhas.filter((l) => l.tipo === 'produto').map(({ total, clientes }) => [total, clientes]);
  expect([tomate(await direto('admin')), tomate(await direto('A')), tomate(await direto('B')), tomate(await direto('C'))]).toEqual([[[13, 2]], [[10, 1]], [[3, 1]], []]);
  // Daqui a três dias, fora do que o funcionário vê.
  expect(tomate(await direto('funcionario'))).toEqual([]);
  for (const quem of ['A', 'funcionario']) {
    for (const caminho of ['', '/', `?data=${somarDias(HOJE, 3)}`, '?data=errada', '?papel=admin']) {
      const { status, body } = await chamar(quem, 'get', `/painel/pedidos/por-produto${caminho}`);
      expect([quem, caminho, status, body.data]).toEqual([quem, caminho, 403, undefined]);
    }
  }
  // Rebaixado no meio da sessão: vale na chamada seguinte.
  await sql("update perfis set papel = 'funcionario' where id = $1", [ids.admin]);
  try {
    expect((await chamar('admin', 'get', consulta())).status).toBe(403);
  } finally {
    await sql("update perfis set papel = 'admin' where id = $1", [ids.admin]);
  }
});
