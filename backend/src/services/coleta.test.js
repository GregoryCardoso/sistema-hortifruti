// A lista de coleta (RN31 e RN32) pela API, com banco de verdade: a soma, quem vê cada dia, marcar, o que muda depois de marcado e as corridas.
const { randomUUID } = require('crypto');
const { criarBanco, pararRelogioDoRls } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { diaEmSaoPaulo, somarDias } = require('../lib/datas');
const coletaModel = require('../models/coletaModel');

// Domingo, 27/12/2026, 15:00 em São Paulo, na API, no RLS e no dia que o banco diz: nenhum teste depende da hora em que roda.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const UM_DIA = 24 * 60 * 60 * 1000;
const [ONTEM, HOJE, AMANHA, DEPOIS] = [-1, 0, 1, 2].map((dias) => somarDias('2026-12-27', dias));
const relogio = { agora: INICIO };
const lerHojeDeVerdade = coletaModel.lerHoje;
let banco;
let sistema;
let adminId;
const pessoas = {};
const lojas = {};
const ruas = {};
const unidades = {};
const vinculos = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

async function pararBanco(instante) {
  await pararRelogioDoRls(banco.pool, instante);
  coletaModel.lerHoje = async () => diaEmSaoPaulo(instante);
}

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  adminId = (await sql('select id from perfis'))[0].id;
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  pessoas.ninguem = sistema.navegador();
  for (const [quem, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
    const dados = await sistema.comoCliente(quem, telefone);
    lojas[quem] = dados.clienteId;
    pessoas[quem] = await sistema.dentro(dados);
    ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `Rua de ${quem}`]))[0].id;
  }
  await sql("update clientes set documento = '12345678000199'");
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  for (const [nome, quais] of [['Tomate', { Caixa: '20 kg', Kg: null }], ['Couve', { Molho: null }]]) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    for (const [unidade, conteudo] of Object.entries(quais)) {
      vinculos[`${nome} ${unidade}`] = (await sql('insert into produto_unidades (produto_id, unidade_id, conteudo) values ($1, $2, $3) returning id', [id, unidades[unidade], conteudo]))[0].id;
    }
  }
});
afterAll(async () => {
  coletaModel.lerHoje = lerHojeDeVerdade;
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await pararBanco(INICIO);
  await sql('truncate notas, coletas cascade; update clientes set ativo = true; update produtos set ativo = true, disponivel = true');
});

const item = (qual, quantidade) => ({ produtoUnidadeId: vinculos[qual], quantidade });
const escrito = (dados) => ({ nome: 'gilo', unidadeId: unidades.Caixa, quantidade: 2, ...dados });
const corpo = (dados, quem) => ({ id: randomUUID(), dataEntrega: AMANHA, enderecoId: ruas[quem], itens: [], itensDigitados: [], ...dados });
const chamar = async (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const pedir = async (dados, quem = 'A') => (await certo(chamar(quem, 'post', '/pedidos', corpo(dados, quem)), 201)).pedido;
const pedirPelaEquipe = (dados, para = 'A') => certo(chamar('funcionario', 'post', `/pedir-para/${lojas[para]}/pedidos`, corpo(dados, para)), 201);
const ver = (quem, data = AMANHA) => chamar(quem, 'get', `/coleta${data ? `?data=${data}` : ''}`);
const lista = async (quem = 'admin', data = AMANHA) => certo(ver(quem, data));
const emTexto = ({ nome, unidade, cliente, total, coletado, falta }) => `${nome} ${unidade}${cliente ? ` de ${cliente}` : ''}: ${total}, ${coletado}, ${falta}`;
const linhas = async (quem, data) => (await lista(quem, data)).linhas.map(emTexto);
const linhaDe = async (nome, unidade = 'Caixa') => (await lista()).linhas.find((l) => l.nome === nome && l.unidade === unidade);
const marcar = ({ tipo, id }, coletado, visto, quem = 'funcionario', data = AMANHA) =>
  chamar(quem, 'put', `/coleta/${tipo === 'item' ? 'itens' : 'produtos'}/${id}`, { ...(tipo !== 'item' && { data }), coletado, visto });
const TOMATE = () => ({ tipo: 'produto', id: vinculos['Tomate Caixa'] });
const resolver = async (id, forma, dados) => {
  const [{ versao }] = await sql('select p.versao from pedidos p join pedido_itens i on i.pedido_id = p.id where i.id = $1', [id]);
  return chamar('admin', 'post', `/itens-aguardando/${id}/${forma}`, { versao, ...dados });
};
const notaDe = async ({ id }) => (await sql('select nota_id from pedidos where id = $1', [id]))[0].nota_id;
const abrirNota = async (id) => (await certo(chamar('admin', 'get', `/notas/${id}`))).nota;
const editar = ({ id, quantidade, precoCentavos }, nova) =>
  chamar('admin', 'put', `/notas/itens/${id}`, { quantidade: nova, quantidadeVista: quantidade, ...(precoCentavos !== null && { precoVistoCentavos: precoCentavos }), motivo: 'Faltou na lavoura' });
const alterar = (pedido, mudar) =>
  chamar('A', 'put', `/pedidos/${pedido.id}`, {
    versao: pedido.versao,
    itens: pedido.itens.map((i) => ({ id: i.id, quantidade: mudar[i.nome] === undefined ? i.quantidade : mudar[i.nome] })).filter((i) => i.quantidade !== null),
  });
const verPedido = async ({ id }) => (await certo(chamar('A', 'get', `/pedidos/${id}`))).pedido;
const doItem = ({ itens }, nome) => itens.find((i) => i.nome === nome);
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const codigo = ({ body }) => body.error?.code ?? 'ok';
const gravadas = () => sql('select data_entrega, produto_unidade_id, pedido_item_id, qtd_coletada::float as qtd, atualizado_por from coletas order by id');
// Um pedido com couve e um item escrito à mão, já aceito "só desta vez".
async function comAvulso(dados) {
  const pedido = await pedir({ itens: [item('Couve Molho', 3)], itensDigitados: [escrito(dados)] });
  await certo(resolver(doItem(pedido, dados?.nome ?? 'gilo').id, 'aceitar'));
  return verPedido(pedido);
}

async function esperarFila(quantos) {
  const limite = Date.now() + 5000;
  while (Date.now() < limite) {
    const presos = await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
    if (presos.length >= quantos) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantos} à fila.`);
}
// Prende a nota, põe as ações na fila nesta ordem e solta.
async function emFila(notaId, acoes) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query('select 1 from notas where id = $1 for update', [notaId]);
    const res = [];
    for (const [i, acao] of acoes.entries()) {
      res.push(acao().then((r) => r));
      await esperarFila(i + 1);
    }
    await db.query('commit');
    return await Promise.all(res);
  } finally {
    db.release(true);
  }
}

test('pronto quando da Etapa 1: cinco pedidos, um da equipe, viram uma nota, e a coleta mostra a soma de cada produto e unidade', async () => {
  const pedidos = [
    { itens: [item('Tomate Caixa', 4), item('Tomate Kg', 0.1)] },
    { itens: [item('Tomate Caixa', 3)] },
    { itens: [item('Tomate Kg', 0.2), item('Couve Molho', 5)] },
    { itens: [item('Tomate Caixa', 1)], itensDigitados: [escrito({ observacao: 'bem verde' })] },
  ];
  for (const pedido of pedidos) await pedir(pedido);
  await pedirPelaEquipe({ itens: [item('Tomate Caixa', 2), item('Couve Molho', 7)] });
  expect(await sql('select count(*)::int as notas, (select count(*)::int from pedidos) as pedidos from notas')).toEqual([{ notas: 1, pedidos: 5 }]);
  for (const quem of ['admin', 'funcionario']) {
    const { linhas: soma, aguardando, ...resto } = await lista(quem);
    expect(soma).toEqual([
      { tipo: 'produto', id: vinculos['Couve Molho'], nome: 'Couve', unidade: 'Molho', conteudo: null, cliente: null, observacao: null, total: 12, coletado: 0, falta: 12 },
      { tipo: 'produto', id: vinculos['Tomate Caixa'], nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', cliente: null, observacao: null, total: 10, coletado: 0, falta: 10 },
      { tipo: 'produto', id: vinculos['Tomate Kg'], nome: 'Tomate', unidade: 'Kg', conteudo: null, cliente: null, observacao: null, total: 0.3, coletado: 0, falta: 0.3 },
    ]);
    expect(aguardando).toEqual([{ id: expect.any(String), nome: 'gilo', unidade: 'Caixa', quantidade: 2, cliente: 'Loja de A', observacao: 'bem verde' }]);
    expect(resto).toEqual({ hoje: HOJE, amanha: AMANHA, data: AMANHA, atrasadas: 0 });
  }
});

// Todos os status de nota e de pedido, com cada tipo de item, em três dias. A conta à parte é em milésimos inteiros.
test('a soma é igual à calculada à parte, para o admin e para o funcionário, em hoje e amanhã', async () => {
  const STATUS = ['aberta', 'confirmada', 'em_rota', 'entregue', 'cancelada'];
  const esperado = {};
  let n = 0;
  for (const dia of [ONTEM, HOJE, AMANHA]) {
    esperado[dia] = { linhas: {}, aguardando: 0 };
    for (const status of STATUS) {
      const [{ id: rua }] = await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas.B, `${dia} ${status}`]);
      const [{ id: nota }] = await sql(
        `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_por, entregue_em, motivo_cancelamento)
         values ($1, $2, $3, $4::status_nota, case when $4 = 'entregue' then $5::uuid end, case when $4 = 'entregue' then now() end, case when $4 = 'cancelada' then 'x' end) returning id`,
        [lojas.B, rua, dia, status, adminId]
      );
      for (const doPedido of ['enviado', 'enviado', 'cancelado']) {
        const [{ id: pedido }] = await sql('insert into pedidos (nota_id, status, criado_por) values ($1, $2, $3) returning id', [nota, doPedido, adminId]);
        for (const [qual, situacao] of [['Tomate Caixa', 'ok'], ['Tomate Kg', 'ok'], ['Tomate Kg', 'ok'], ['Couve Molho', 'ok'], ['Couve Molho', 'recusado'], [null, 'ok'], [null, 'aguardando']]) {
          n += 1;
          // Editado, removido e quebrado. O recusado é sempre zero.
          const milesimos = situacao === 'recusado' || (n % 11 === 0 && situacao === 'ok') ? 0 : qual === 'Tomate Kg' ? 333 * n + 1 : 1000 * (n % 7 + 1);
          const [{ id }] = await sql(
            `insert into pedido_itens (pedido_id, produto_unidade_id, nome_digitado, unidade_digitada_id, nome, unidade, situacao, qtd_pedida, qtd_entregue)
             values ($1, $2, 'gilo', $3, 'nome antigo', 'unidade antiga', $4, 9, $5::numeric / 1000) returning id`,
            [pedido, qual && vinculos[qual], unidades.Caixa, situacao, milesimos]
          );
          if (status === 'cancelada' || doPedido === 'cancelado' || milesimos === 0) continue;
          if (situacao === 'aguardando') esperado[dia].aguardando += 1;
          else {
            const linha = qual ? vinculos[qual] : id;
            esperado[dia].linhas[linha] = (esperado[dia].linhas[linha] ?? 0) + milesimos;
          }
        }
      }
    }
  }
  for (const [quem, dias] of [['admin', [ONTEM, HOJE, AMANHA]], ['funcionario', [HOJE, AMANHA]]]) {
    for (const dia of dias) {
      const vista = await lista(quem, dia);
      const soma = Object.fromEntries(vista.linhas.map(({ id, total }) => [id, Math.round(total * 1000)]));
      expect([quem, dia, soma]).toEqual([quem, dia, esperado[dia].linhas]);
      expect(vista.linhas.every(({ total, falta, coletado }) => coletado === 0 && falta === total)).toBe(true);
      expect(vista.aguardando).toHaveLength(esperado[dia].aguardando);
      // O nome é o do cadastro de hoje, e o do avulso, o que foi escrito.
      expect([...new Set(vista.linhas.map(({ tipo, nome }) => `${tipo} ${nome}`))].sort()).toEqual(['item nome antigo', 'produto Couve', 'produto Tomate']);
    }
  }
  // Só em hoje, e o que ainda não saiu: o admin conta também a aberta.
  expect([(await lista('admin', HOJE)).atrasadas, (await lista('funcionario', HOJE)).atrasadas, (await lista('admin', AMANHA)).atrasadas]).toEqual([2, 1, 0]);
});

test('quilo quebrado: a soma e a diferença são exatas, e marcado não falta nada', async () => {
  for (let vez = 0; vez < 3; vez += 1) await pedir({ itens: [item('Tomate Kg', 0.333)] });
  expect((await linhaDe('Tomate', 'Kg')).total).toBe(0.999);
  const kg = { tipo: 'produto', id: vinculos['Tomate Kg'] };
  await certo(marcar(kg, 0.999, 0));
  expect(await linhaDe('Tomate', 'Kg')).toMatchObject({ total: 0.999, coletado: 0.999, falta: 0 });
  await pedir({ itens: [item('Tomate Kg', 0.1)] });
  expect(await linhaDe('Tomate', 'Kg')).toMatchObject({ total: 1.099, coletado: 0.999, falta: 0.1 });
});

test('aguardando fica à parte e não é marcado; aceito, é uma linha por item, sem juntar nomes iguais; ligado, entra no produto', async () => {
  const pedido = await pedir({ itens: [item('Tomate Caixa', 1)], itensDigitados: [escrito({ nome: 'Jiló' }), escrito({ nome: 'Jiló' }), escrito({ nome: 'jilo' }), escrito({ nome: 'tomati' })] });
  expect(await linhas()).toEqual(['Tomate Caixa: 1, 0, 1']);
  expect((await lista()).aguardando).toHaveLength(4);
  const espera = doItem(pedido, 'jilo');
  expect(erroDe(await marcar({ tipo: 'item', id: espera.id }, 2, 0))).toEqual([404, 'ITEM_NAO_ENCONTRADO', undefined]);
  for (const { id, nome } of pedido.itens.filter((i) => i.situacao === 'aguardando' && i.nome !== 'tomati')) {
    await certo(resolver(id, 'aceitar'));
    expect(nome).toMatch(/^jil/i);
  }
  const [{ id: produtoId }] = await sql("select id from produtos where nome = 'Tomate'");
  await certo(resolver(doItem(pedido, 'tomati').id, 'ligar', { produtoId }));
  const vista = await lista();
  expect(vista.aguardando).toEqual([]);
  expect(vista.linhas.filter((l) => l.tipo === 'item').map(emTexto).sort()).toEqual(['Jiló Caixa de Loja de A: 2, 0, 2', 'Jiló Caixa de Loja de A: 2, 0, 2', 'jilo Caixa de Loja de A: 2, 0, 2']);
  expect(vista.linhas.at(-1)).toMatchObject({ nome: 'Tomate', total: 3 });
  await certo(marcar(vista.linhas[1], 2, 0));
  // A ordem não muda ao marcar, e os outros continuam como estavam.
  const depois = await lista();
  expect(depois.linhas.map(({ id, coletado }) => [id, coletado])).toEqual(vista.linhas.map(({ id }, i) => [id, i === 1 ? 2 : 0]));
});

test('marcar guarda o que foi visto: falta, sobra, ninguém pede mais e desmarcar, sem apagar linha', async () => {
  const pedido = await pedir({ itens: [item('Tomate Caixa', 10)] });
  expect(await certo(marcar(TOMATE(), 10, 0))).toEqual({ coletado: 10 });
  const outro = await pedir({ itens: [item('Tomate Caixa', 2)] });
  expect(await linhas()).toEqual(['Tomate Caixa: 12, 10, 2']);
  // Quem ainda via 10 e repete não passa a ter 12.
  await certo(marcar(TOMATE(), 10, 0));
  expect(await linhas()).toEqual(['Tomate Caixa: 12, 10, 2']);
  await certo(marcar(TOMATE(), 12, 10, 'admin'));
  expect(await linhas()).toEqual(['Tomate Caixa: 12, 12, 0']);
  await certo(editar(doItem((await abrirNota(await notaDe(pedido))).pedidos.find((p) => p.id === pedido.id), 'Tomate'), 6));
  expect(await linhas()).toEqual(['Tomate Caixa: 8, 12, -4']);
  for (const p of [pedido, outro]) await certo(chamar('A', 'post', `/pedidos/${p.id}/cancelar`, {}));
  expect(await linhas()).toEqual(['Tomate Caixa: 0, 12, -12']);
  // A nota nova do mesmo dia entra, e o coletado continua valendo.
  await pedir({ itens: [item('Tomate Caixa', 5)] });
  expect(await linhas()).toEqual(['Tomate Caixa: 5, 12, -7']);
  await certo(marcar(TOMATE(), 0, 12));
  expect(await linhas()).toEqual(['Tomate Caixa: 5, 0, 5']);
  await sql("update notas set status = 'cancelada', motivo_cancelamento = 'x'");
  expect(await linhas()).toEqual([]);
  expect(await gravadas()).toEqual([{ data_entrega: AMANHA, produto_unidade_id: vinculos['Tomate Caixa'], pedido_item_id: null, qtd: 0, atualizado_por: await sistema.idDe(FUNCIONARIO.telefone) }]);
});

test('confirmar, reabrir e o pedido da equipe em nota confirmada não perdem a marca; produto em falta ou desativado continua na lista', async () => {
  const pedido = await pedir({ itens: [item('Tomate Caixa', 10)] });
  await certo(marcar(TOMATE(), 10, 0));
  const notaId = await notaDe(pedido);
  await sql('update pedido_itens set preco_unitario = 5');
  await certo(chamar('admin', 'post', `/notas/${notaId}/confirmar`, { marca: (await abrirNota(notaId)).marca }));
  expect(await linhas()).toEqual(['Tomate Caixa: 10, 10, 0']);
  expect((await pedirPelaEquipe({ itens: [item('Tomate Caixa', 1)] })).reabriu).toBe(true);
  expect(await linhas()).toEqual(['Tomate Caixa: 11, 10, 1']);
  await sql('update produtos set disponivel = false, ativo = false; update produto_unidades set ativo = false');
  try {
    expect(await linhas()).toEqual(['Tomate Caixa: 11, 10, 1']);
    await certo(marcar(TOMATE(), 11, 10));
  } finally {
    await sql('update produto_unidades set ativo = true');
  }
});

test('dez marcações iguais ao mesmo tempo são uma linha; tela antiga recebe COLETA_MUDOU sem gravar', async () => {
  const pedido = await comAvulso();
  await pedir({ itens: [item('Tomate Caixa', 10)] });
  const avulso = { tipo: 'item', id: doItem(pedido, 'gilo').id };
  for (const [linha, total] of [[TOMATE(), 10], [avulso, 2]]) {
    const res = await Promise.all(Array.from({ length: 10 }, (_, i) => marcar(linha, total, 0, i % 2 ? 'admin' : 'funcionario')));
    expect(res.map(codigo)).toEqual(Array(10).fill('ok'));
    for (const [novo, visto] of [[12, 0], [0, 7], [12, 9]]) {
      const recusada = await marcar(linha, novo, visto);
      expect([...erroDe(recusada), recusada.body.error.message]).toEqual([409, 'COLETA_MUDOU', undefined, 'Outra pessoa mudou este item. Veja como ficou.']);
    }
  }
  expect((await gravadas()).map((k) => k.qtd).sort()).toEqual([10, 2]);
  // Um desmarca enquanto o outro marca o total novo, vistos da mesma tela: só um vale.
  const juntas = await Promise.all([marcar(TOMATE(), 0, 10), marcar(TOMATE(), 12, 10)]);
  expect(juntas.map(codigo).sort()).toEqual(['COLETA_MUDOU', 'ok']);
  // Sem linha no banco, o visto só pode ser zero.
  expect(codigo(await marcar({ tipo: 'produto', id: vinculos['Couve Molho'] }, 3, 1))).toBe('COLETA_MUDOU');
});

describe('item "só desta vez" já marcado', () => {
  for (const desmarcar of [false, true]) {
    test(`o cliente diminui, aumenta e tira${desmarcar ? ', depois de desmarcado' : ''}: fica no pedido com zero e com o que foi pedido`, async () => {
      let pedido = await comAvulso({ quantidade: 4 });
      const { id } = doItem(pedido, 'gilo');
      await certo(marcar({ tipo: 'item', id }, 4, 0));
      if (desmarcar) await certo(marcar({ tipo: 'item', id }, 0, 4));
      const coletado = desmarcar ? 0 : 4;
      pedido = (await certo(alterar(pedido, { gilo: 3 }))).pedido;
      // Marcar não é ajuste do admin: aumentar continua valendo.
      pedido = (await certo(alterar(pedido, { gilo: 5 }))).pedido;
      expect(await linhaDe('gilo')).toMatchObject({ total: 5, coletado, falta: 5 - coletado });
      expect(await sql('select 1 from nota_edicoes')).toEqual([]);
      pedido = (await certo(alterar(pedido, { gilo: null }))).pedido;
      expect(doItem(pedido, 'gilo')).toMatchObject({ id, quantidade: 0, quantidadePedida: 5, situacao: 'ok', mudancas: [{ qtdAntes: 5, qtdDepois: 0, motivo: 'Tirado pelo cliente.' }] });
      expect(JSON.stringify(pedido)).not.toMatch(/colet|marcad/i);
      expect((await linhaDe('gilo')) ?? null).toEqual(desmarcar ? null : expect.objectContaining({ total: 0, coletado: 4, falta: -4 }));
      // O que não foi marcado continua saindo de vez.
      const outro = await pedir({ itens: [item('Couve Molho', 1), item('Tomate Caixa', 1)] });
      expect((await certo(alterar(outro, { Tomate: null }))).pedido.itens.map((i) => i.nome)).toEqual(['Couve']);
    });
  }

  test('cancelar o pedido ou a nota, e recusar ou remover o item: nada quebra, e o coletado continua à vista', async () => {
    const [um, dois, tres] = [await comAvulso(), await comAvulso({ nome: 'caqui' }), await comAvulso({ nome: 'uva' })];
    for (const [pedido, nome] of [[um, 'gilo'], [dois, 'caqui'], [tres, 'uva']]) await certo(marcar({ tipo: 'item', id: doItem(pedido, nome).id }, 2, 0));
    // Só o que está aguardando pode ser recusado, e o que está aguardando não é marcado.
    expect(codigo(await resolver(doItem(um, 'gilo').id, 'recusar', { motivo: 'Não temos' }))).toBe('ITEM_RESOLVIDO');
    await certo(editar(doItem(tres, 'uva'), 0));
    await certo(chamar('A', 'post', `/pedidos/${um.id}/cancelar`, {}));
    const avulsos = async () => (await lista()).linhas.filter((l) => l.tipo === 'item').map(({ nome, total, coletado }) => [nome, total, coletado]);
    expect(await avulsos()).toEqual([['caqui', 2, 2], ['gilo', 0, 2], ['uva', 0, 2]]);
    const notaId = await notaDe(dois);
    await certo(chamar('admin', 'post', `/notas/${notaId}/cancelar`, { marca: (await abrirNota(notaId)).marca, motivo: 'Desistiu' }));
    expect(await avulsos()).toEqual([['caqui', 0, 2], ['gilo', 0, 2], ['uva', 0, 2]]);
    for (const [pedido, nome] of [[um, 'gilo'], [dois, 'caqui'], [tres, 'uva']]) await certo(marcar({ tipo: 'item', id: doItem(pedido, nome).id }, 0, 2));
    expect((await lista()).linhas).toEqual([]);
  });

  test('ao mesmo tempo que o cliente tira o item, nas duas ordens', async () => {
    for (const marcarAntes of [true, false]) {
      const pedido = await comAvulso();
      const { id } = doItem(pedido, 'gilo');
      const acoes = [() => marcar({ tipo: 'item', id }, 2, 0), () => alterar(pedido, { gilo: null })];
      const res = (await emFila(await notaDe(pedido), marcarAntes ? acoes : acoes.reverse())).map(codigo);
      expect(res).toEqual(marcarAntes ? ['ok', 'ok'] : ['ok', 'ITEM_NAO_ENCONTRADO']);
      expect(await sql('select qtd_entregue::int as qtd from pedido_itens where id = $1', [id])).toEqual(marcarAntes ? [{ qtd: 0 }] : []);
    }
    // Soltas, em qualquer ordem: nunca erro inesperado, e o item marcado nunca some.
    for (let vez = 0; vez < 10; vez += 1) {
      const pedido = await comAvulso();
      const { id } = doItem(pedido, 'gilo');
      const [marcou, tirou, somou] = await Promise.all([marcar({ tipo: 'item', id }, 2, 0), alterar(pedido, { gilo: null }), marcar(TOMATE(), 1, 0)]);
      expect(['ok', 'ITEM_NAO_ENCONTRADO']).toContain(codigo(marcou));
      expect([codigo(tirou), codigo(somou)]).toEqual(['ok', 'ok']);
      expect(await sql('select 1 from pedido_itens where id = $1', [id])).toHaveLength(codigo(marcou) === 'ok' ? 1 : 0);
    }
  });
});

test('funcionário só vê e marca hoje e amanhã; o admin, qualquer dia', async () => {
  const pedido = await comAvulso();
  const avulso = { tipo: 'item', id: doItem(pedido, 'gilo').id };
  for (const [dia, pode] of [[ONTEM, false], [HOJE, true], [AMANHA, true], [DEPOIS, false]]) {
    await sql('truncate coletas');
    await sql('update notas set data_entrega = $1', [dia]);
    const doFuncionario = [await ver('funcionario', dia), await marcar(TOMATE(), 1, 0, 'funcionario', dia), await marcar(avulso, 2, 0)];
    expect([dia, doFuncionario.map(erroDe)]).toEqual([dia, pode ? Array(3).fill([200, undefined, undefined]) : [[400, 'DATA_INVALIDA', 'data'], [400, 'DATA_INVALIDA', 'data'], [404, 'ITEM_NAO_ENCONTRADO', undefined]]]);
    expect(await gravadas()).toHaveLength(pode ? 2 : 0);
    expect([await ver('admin', dia), await marcar(TOMATE(), 1, 0, 'admin', dia), await marcar(avulso, 2, 0, 'admin')].map(codigo)).toEqual(['ok', 'ok', 'ok']);
  }
  expect((await certo(ver('funcionario', null))).data).toBe(HOJE);
});

test('com o relógio da API e o do banco em dias diferentes, a soma do funcionário nunca vem menor', async () => {
  const saida = {};
  for (const [i, status] of ['aberta', 'confirmada', 'em_rota', 'entregue'].entries()) {
    const [{ id: rua }] = await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas.B, `Virada ${status}`]);
    for (const dia of [ONTEM, HOJE, AMANHA, DEPOIS]) {
      const [{ id }] = await sql(
        `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_por, entregue_em) values ($1, $2, $3, $4::status_nota, case when $4 = 'entregue' then $5::uuid end, case when $4 = 'entregue' then now() end) returning id`,
        [lojas.B, rua, dia, status, adminId]
      );
      await sql(`with p as (insert into pedidos (nota_id, criado_por) values ($1, $2) returning id)
        insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue) select id, $3, 'x', 'x', $4, $4 from p`, [id, adminId, vinculos['Tomate Caixa'], 10 ** i]);
    }
  }
  for (const daApi of [-1, 0, 1]) {
    for (const doBanco of [-1, 0, 1]) {
      relogio.agora = INICIO + daApi * UM_DIA;
      await pararBanco(INICIO + doBanco * UM_DIA);
      for (const [dia, data] of [ONTEM, HOJE, AMANHA, DEPOIS].entries()) {
        const res = await ver('funcionario', data);
        const nosDois = [daApi, doBanco].every((hoje) => [hoje, hoje + 1].includes(dia - 1));
        saida[nosDois] = (saida[nosDois] ?? 0) + 1;
        expect([daApi, doBanco, data, res.body.data?.linhas[0]?.total ?? codigo(res)]).toEqual([daApi, doBanco, data, nosDois ? 1111 : 'DATA_INVALIDA']);
        expect(codigo(await marcar(TOMATE(), 0, 0, 'funcionario', data))).toBe(nosDois ? 'ok' : 'DATA_INVALIDA');
      }
    }
  }
  expect(saida).toEqual({ true: 10, false: 26 });
});

test('o dia do banco é o de São Paulo, no relógio dele', async () => {
  const antes = diaEmSaoPaulo(Date.now());
  const doBanco = await lerHojeDeVerdade(banco.pool);
  // O teste pode atravessar a meia-noite.
  expect([antes, diaEmSaoPaulo(Date.now())]).toContain(doBanco);
});

test('sem login, cliente, dados errados e campo a mais são recusados, sem gravar; nada pessoal na resposta', async () => {
  const pedido = await comAvulso();
  await pedir({ itens: [item('Tomate Caixa', 10)] });
  const avulso = doItem(pedido, 'gilo').id;
  for (const [quem, status] of [['ninguem', 401], ['A', 403], ['B', 403]]) {
    const res = [await ver(quem), await marcar(TOMATE(), 10, 0, quem), await marcar({ tipo: 'item', id: avulso }, 2, 0, quem)];
    expect([quem, res.map((r) => r.status)]).toEqual([quem, [status, status, status]]);
    expect(JSON.stringify(res.map((r) => r.body))).not.toMatch(/Tomate|gilo|Loja/);
  }
  const certas = { data: AMANHA, coletado: 10, visto: 0 };
  const noProduto = (dados, id = vinculos['Tomate Caixa']) => chamar('funcionario', 'put', `/coleta/produtos/${id}`, { ...certas, ...dados });
  const noItem = (dados, id = avulso) => chamar('funcionario', 'put', `/coleta/itens/${id}`, { coletado: 2, visto: 0, ...dados });
  for (const [fazer, ...esperado] of [
    [() => noProduto({ coletado: 2.5 }), 400, 'QUANTIDADE_INTEIRA', 'coletado'],
    [() => noItem({ coletado: 2.5 }), 400, 'QUANTIDADE_INTEIRA', 'coletado'],
    ...[-1, '10', 100000, 0.0001, null].map((coletado) => [() => noProduto({ coletado }), 400, 'CAMPO_INVALIDO', 'coletado']),
    [() => noProduto({ visto: -1 }), 400, 'CAMPO_INVALIDO', 'visto'],
    [() => noItem({ visto: undefined }), 400, 'CAMPO_OBRIGATORIO', 'visto'],
    ...['28/12/2026', '2026-02-30', '0000-01-01'].map((data) => [() => noProduto({ data }), 400, 'CAMPO_INVALIDO', 'data']),
    [() => noProduto({ data: undefined }), 400, 'CAMPO_OBRIGATORIO', 'data'],
    [() => noProduto({}, 'abc'), 400, 'CAMPO_INVALIDO', 'id'],
    [() => noItem({}, 'abc'), 400, 'CAMPO_INVALIDO', 'id'],
    [() => noProduto({}, randomUUID()), 404, 'ITEM_NAO_ENCONTRADO', undefined],
    [() => noItem({}, randomUUID()), 404, 'ITEM_NAO_ENCONTRADO', undefined],
    // Item do catálogo não é marcado sozinho.
    [() => noItem({}, doItem(pedido, 'Couve').id), 404, 'ITEM_NAO_ENCONTRADO', undefined],
    [() => noProduto({ atualizadoPor: adminId }), 400, 'CAMPO_DESCONHECIDO', undefined],
    [() => noProduto({ total: 10 }), 400, 'CAMPO_DESCONHECIDO', undefined],
    [() => noItem({ data: AMANHA }), 400, 'CAMPO_DESCONHECIDO', undefined],
    [() => ver('admin', '2026-02-30'), 400, 'CAMPO_INVALIDO', 'data'],
    [() => chamar('admin', 'get', '/coleta?x=1'), 400, 'CAMPO_DESCONHECIDO', undefined],
    [() => pessoas.funcionario.chamar('put', `/coleta/produtos/${vinculos['Tomate Caixa']}`, certas, { Origin: 'http://outro.exemplo' }), 403, 'ORIGEM_RECUSADA', undefined],
  ]) {
    expect(erroDe(await fazer())).toEqual(esperado);
  }
  expect(await gravadas()).toEqual([]);
  await certo(noProduto({}));
  await certo(noItem({}));
  for (const quem of ['admin', 'funcionario']) {
    const texto = JSON.stringify(await lista(quem));
    expect(texto).toContain('Loja de A');
    expect(texto).not.toMatch(/telefone|documento|preco|"(por|em|quem|atualizado\w*)"/i);
    for (const proibido of ['10900000', '12345678000199', FUNCIONARIO.nome, adminId]) expect(texto).not.toContain(proibido);
  }
});
