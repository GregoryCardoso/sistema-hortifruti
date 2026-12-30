// 1.8, além de `coleta.test.js`: a soma montada só pela API, o item "só desta vez" até o fim da nota, corridas sem ordem combinada e o que cada um alcança no banco.
const { randomUUID } = require('crypto');
const { escrever, lerComo } = require('../src/config/transacao');
const coletaModel = require('../src/models/coletaModel');
const { criarBanco, pararRelogioDoRls } = require('./bancoTemporario');
const { FUNCIONARIO, ligar, semIds } = require('./loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const [HOJE, AMANHA, DEPOIS] = ['2026-12-27', '2026-12-28', '2026-12-29'];
const lerHojeDeVerdade = coletaModel.lerHoje;
const relogio = { agora: INICIO };
let banco, sistema;
const pessoas = {}, ids = {}, lojas = {}, ruas = {}, unidades = {}, vinculos = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  coletaModel.lerHoje = async () => HOJE;
  await pararRelogioDoRls(banco.pool, INICIO);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  for (const [quem, dados] of [['funcionario', FUNCIONARIO], ['caio', { nome: 'Caio', telefone: '10900000003', papel: 'funcionario' }]]) {
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(dados.telefone);
  }
  for (const [quem, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
    const dados = await sistema.comoCliente(quem, telefone);
    lojas[quem] = dados.clienteId;
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(telefone);
    ruas[quem] = [];
    for (const n of [1, 2]) ruas[quem].push((await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `Rua ${n} de ${quem}`]))[0].id);
  }
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  for (const [nome, quais] of [['Tomate', ['Caixa', 'Kg']], ['Couve', ['Molho']], ['Alface', ['Caixa']]]) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    for (const unidade of quais) vinculos[`${nome} ${unidade}`] = (await sql('insert into produto_unidades (produto_id, unidade_id) values ($1, $2) returning id', [id, unidades[unidade]]))[0].id;
  }
});
afterAll(async () => {
  coletaModel.lerHoje = lerHojeDeVerdade;
  await sistema?.desligar();
  await banco?.apagar();
});
// Erro 500 e travamento (40P01) passam por `console.error`: nenhum teste pode terminar com um.
let erros;
beforeEach(async () => {
  relogio.agora = INICIO;
  erros = jest.spyOn(console, 'error').mockImplementation(() => {});
  await sql('truncate notas, coletas, precos cascade');
});
afterEach(() => {
  const inesperados = erros.mock.calls.map(String);
  erros.mockRestore();
  expect(inesperados).toEqual([]);
});

const item = (qual, quantidade) => ({ produtoUnidadeId: vinculos[qual], quantidade });
const escrito = (nome, quantidade = 2, unidade = 'Caixa') => ({ nome, unidadeId: unidades[unidade], quantidade });
const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
const codigo = ({ body }) => body.error?.code ?? 'ok';
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const pedir = async (itens, itensDigitados = [], { quem = 'A', rua = 0, dia = AMANHA } = {}) =>
  (await certo(chamar(quem, 'post', '/pedidos', { id: randomUUID(), dataEntrega: dia, enderecoId: ruas[quem][rua], itens, itensDigitados }), 201)).pedido;
const doItem = ({ itens }, nome) => itens.find((i) => i.nome === nome);
const resolver = async (id, forma, dados) => {
  const [{ versao }] = await sql('select p.versao from pedidos p join pedido_itens i on i.pedido_id = p.id where i.id = $1', [id]);
  return chamar('admin', 'post', `/itens-aguardando/${id}/${forma}`, { versao, ...dados });
};
const verPedido = async ({ id }, quem = 'A') => (await certo(chamar(quem, 'get', `/pedidos/${id}`))).pedido;
const alterar = (pedido, mudar) =>
  chamar('A', 'put', `/pedidos/${pedido.id}`, {
    versao: pedido.versao,
    itens: pedido.itens.filter((i) => i.quantidade > 0).map((i) => ({ id: i.id, quantidade: mudar[i.nome] === undefined ? i.quantidade : mudar[i.nome] })).filter((i) => i.quantidade !== null),
  });
const cancelar = ({ id }, quem = 'A') => chamar(quem, 'post', `/pedidos/${id}/cancelar`, {});
const notaDe = async ({ id }) => (await sql('select nota_id from pedidos where id = $1', [id]))[0].nota_id;
const abrirNota = async (id) => (await certo(chamar('admin', 'get', `/notas/${id}`))).nota;
const agir = async (id, acao, dados = {}) => chamar('admin', 'post', `/notas/${id}/${acao}`, { ...(acao !== 'reabrir' && { marca: (await abrirNota(id)).marca }), ...dados });
const editar = ({ id, quantidade, precoCentavos = null }, nova, dados) =>
  chamar('admin', 'put', `/notas/itens/${id}`, { quantidade: nova, quantidadeVista: quantidade, ...(precoCentavos !== null && { precoVistoCentavos: precoCentavos }), motivo: 'Faltou na lavoura', ...dados });
const ver = async (quem = 'admin', dia = AMANHA) => certo(chamar(quem, 'get', `/coleta?data=${dia}`));
const linhas = async (quem, dia) => (await ver(quem, dia)).linhas.map((l) => `${l.nome} ${l.unidade}${l.cliente ? ` de ${l.cliente}` : ''}: ${l.total}, ${l.coletado}, ${l.falta}`);
const PRODUTO = (qual) => ({ tipo: 'produto', id: vinculos[qual] });
const AVULSO = (id) => ({ tipo: 'item', id });
const marcar = ({ tipo, id }, coletado, visto, quem = 'funcionario', data = AMANHA) =>
  chamar(quem, 'put', `/coleta/${tipo === 'item' ? 'itens' : 'produtos'}/${id}`, { ...(tipo === 'produto' && { data }), coletado, visto });
async function comAvulso(nome = 'gilo', quantidade = 4, extra = [item('Couve Molho', 3)]) {
  const pedido = await pedir(extra, [escrito(nome, quantidade)]);
  await certo(resolver(doItem(pedido, nome).id, 'aceitar'));
  return verPedido(pedido);
}
const embaralhar = (lista) => lista.map((v) => [Math.random(), v]).sort(([a], [b]) => a - b).map(([, v]) => v);

test('a soma, só pela API: duas notas do mesmo cliente, dois clientes, Caixa e Kg, 0,125 e 1,005, removido, recusado, cancelado, em rota e entregue', async () => {
  await pedir([item('Tomate Caixa', 4), item('Tomate Kg', 0.125)]);
  const segunda = await pedir([item('Tomate Caixa', 3), item('Tomate Kg', 1.005)], [], { rua: 1 });
  const editado = await pedir([item('Tomate Caixa', 9), item('Couve Molho', 6), item('Alface Caixa', 5)], [escrito('uva'), escrito('gilo', 0.125, 'Kg'), escrito('tomati', 2, 'Kg')]);
  const deB = await pedir([item('Tomate Caixa', 10), item('Tomate Kg', 0.07)], [], { quem: 'B' });
  const saiu = await pedir([item('Tomate Caixa', 100), item('Couve Molho', 20)], [], { quem: 'B', rua: 1 });
  const cancelado = await pedir([item('Tomate Caixa', 1000)]);
  await pedir([item('Tomate Caixa', 5000)], [], { dia: DEPOIS });
  await certo(cancelar(cancelado));
  await certo(resolver(doItem(editado, 'uva').id, 'recusar', { motivo: 'Não temos' }));
  await certo(resolver(doItem(editado, 'gilo').id, 'aceitar'));
  const [{ id: produtoId }] = await sql("select id from produtos where nome = 'Tomate'");
  await certo(resolver(doItem(editado, 'tomati').id, 'ligar', { produtoId }));
  const visto = await verPedido(editado);
  await certo(editar(doItem(visto, 'Alface'), 0));
  await certo(editar(doItem(visto, 'Couve'), 7));
  // Até a 2.1, nenhuma nota sai pelo app.
  await sql("update notas set status = 'em_rota' where id = $1", [await notaDe(saiu)]);
  await sql("update notas set status = 'entregue', entregue_por = $2, entregue_em = now() where id = $1", [await notaDe(segunda), ids.admin]);
  expect(await sql('select count(*)::int as n from notas where data_entrega = $1', [AMANHA])).toEqual([{ n: 4 }]);

  // Caixa: 4 + 3 + 9 + 10 + 100. Kg: 0,125 + 1,005 + 2 + 0,07. Molho: 7 + 20.
  const SOMA = ['Couve Molho: 27, 0, 27', 'gilo Kg de Loja de A: 0.125, 0, 0.125', 'Tomate Caixa: 126, 0, 126', 'Tomate Kg: 3.2, 0, 3.2'];
  for (const quem of ['admin', 'funcionario']) expect([quem, await linhas(quem)]).toEqual([quem, SOMA]);
  expect((await ver()).aguardando).toEqual([]);
  await certo(marcar(PRODUTO('Tomate Kg'), 3.2, 0));
  await certo(cancelar(deB, 'B'));
  expect((await linhas()).at(-1)).toBe('Tomate Kg: 3.13, 3.2, -0.07');
  expect(await linhas('admin', DEPOIS)).toEqual(['Tomate Caixa: 5000, 0, 5000']);
});

describe('item "só desta vez" já marcado, tirado pelo cliente', () => {
  test('o cliente vê removido, sem saber da coleta; segue até confirmar sem preço para ele, e o admin pode voltar a quantidade', async () => {
    let pedido = await comAvulso();
    const { id } = doItem(pedido, 'gilo');
    await certo(marcar(AVULSO(id), 4, 0));
    pedido = (await certo(alterar(pedido, { gilo: null }))).pedido;
    const [versoes] = await sql('select count(*)::int as n from pedido_versoes where pedido_id = $1', [pedido.id]);
    // Repetir com a tela antiga não muda nada, e o removido não pode ser mandado de volta.
    expect(codigo(await chamar('A', 'put', `/pedidos/${pedido.id}`, { versao: pedido.versao, itens: [...pedido.itens.map((i) => ({ id: i.id, quantidade: 1 }))] }))).toBe('CAMPO_INVALIDO');
    pedido = (await certo(alterar(pedido, { Couve: 2 }))).pedido;
    expect(doItem(pedido, 'gilo')).toMatchObject({ quantidade: 0, quantidadePedida: 4, mudancas: [{ qtdAntes: 4, qtdDepois: 0, motivo: 'Tirado pelo cliente.' }] });
    expect(await sql('select count(*)::int as n from pedido_versoes where pedido_id = $1', [pedido.id])).toEqual([{ n: versoes.n + 1 }]);
    const notaId = await notaDe(pedido);
    const vistos = [];
    for (const rota of [`/pedidos/${pedido.id}`, '/pedidos', '/inicio']) vistos.push(await certo(chamar('A', 'get', rota)));
    expect(JSON.stringify(vistos)).not.toMatch(/colet|marcad|Tio|"Ana"|Caio/i);

    await certo(editar(doItem(pedido, 'Couve'), 2, { precoCentavos: 300 }));
    await certo(agir(notaId, 'confirmar'));
    expect(await linhas()).toEqual(['Couve Molho: 2, 0, 2', 'gilo Caixa de Loja de A: 0, 4, -4']);
    await certo(agir(notaId, 'reabrir'));
    await certo(editar(doItem(await verPedido(pedido), 'gilo'), 3));
    expect((await linhas())[1]).toBe('gilo Caixa de Loja de A: 3, 4, -1');
    await certo(cancelar(pedido));
    expect(await linhas()).toEqual(['gilo Caixa de Loja de A: 0, 4, -4']);
    await certo(marcar(AVULSO(id), 0, 4));
    expect(await linhas()).toEqual([]);
    expect(await sql('select qtd_coletada::float as qtd from coletas')).toEqual([{ qtd: 0 }]);
  });

  test('é o único item: tirar pede para cancelar, como em qualquer pedido, e cancelar funciona', async () => {
    const pedido = await comAvulso('gilo', 4, []);
    const { id } = doItem(pedido, 'gilo');
    await certo(marcar(AVULSO(id), 4, 0));
    const res = await alterar(pedido, { gilo: null });
    const semMarcar = await comAvulso('uva', 4, []);
    expect([res.status, codigo(res)]).toEqual([400, codigo(await alterar(semMarcar, { uva: null }))]);
    expect(await sql('select qtd_entregue::float as qtd from pedido_itens where id = $1', [id])).toEqual([{ qtd: 4 }]);
    await certo(cancelar(pedido));
    expect((await linhas())[0]).toBe('gilo Caixa de Loja de A: 0, 4, -4');
  });
});

// Sem ordem combinada: o que importa é o que fica no banco, seja quem for que chegue primeiro.
describe('uso simultâneo', () => {
  const CONFLITOS = ['ok', 'COLETA_MUDOU'];

  test('quatro celulares marcam e desmarcam a mesma linha: sempre um dos dois valores, uma linha, e quem recebe "ok" gravou', async () => {
    await pedir([item('Tomate Caixa', 10)]);
    const avulso = doItem(await comAvulso(), 'gilo').id;
    for (const [linha, total] of [[PRODUTO('Tomate Caixa'), 10], [AVULSO(avulso), 4]]) {
      let atual = 0;
      for (let vez = 0; vez < 15; vez += 1) {
        const novo = atual === 0 ? total : 0;
        // Dois acompanham a tela, um repete o que já vale e o outro tem a tela velha.
        const acoes = [['funcionario', novo, atual], ['caio', novo, atual], ['admin', novo, novo], ['caio', total + 1, total + 2]];
        const res = await Promise.all(embaralhar(acoes).map(async ([quem, coletado, visto]) => [coletado, visto, codigo(await marcar(linha, coletado, visto, quem))]));
        for (const [coletado, visto, veio] of res) {
          if (coletado > total) expect(veio).toBe('COLETA_MUDOU');
          else if (visto === atual) expect(veio).toBe('ok');
          else expect(CONFLITOS).toContain(veio);
        }
        const [{ qtd }] = await sql('select qtd_coletada::float as qtd from coletas where produto_unidade_id = $1 or pedido_item_id = $1', [linha.id]);
        expect(qtd).toBe(novo);
        atual = novo;
      }
    }
    expect(await sql('select count(*)::int as n from coletas')).toEqual([{ n: 2 }]);
    // Quem gravou por último é uma pessoa da equipe, e nunca o cliente.
    expect(await sql("select 1 from coletas k join perfis p on p.id = k.atualizado_por where p.papel = 'cliente'")).toEqual([]);
  });

  test('de telas diferentes para valores diferentes: só um vale', async () => {
    for (let vez = 0; vez < 15; vez += 1) {
      await sql('truncate coletas');
      if (vez % 2) await certo(marcar(PRODUTO('Tomate Caixa'), 5, 0));
      const visto = vez % 2 ? 5 : 0;
      const res = await Promise.all([10, 12, 14].map((n, i) => marcar(PRODUTO('Tomate Caixa'), n, visto, ['funcionario', 'caio', 'admin'][i])));
      expect(res.map(codigo).sort()).toEqual(['COLETA_MUDOU', 'COLETA_MUDOU', 'ok']);
      const ganhou = [10, 12, 14][res.findIndex((r) => codigo(r) === 'ok')];
      expect(await sql('select qtd_coletada::float as qtd from coletas')).toEqual([{ qtd: ganhou }]);
    }
  });

  test('marcar x admin editar e remover, x cliente alterar, x cancelar pedido e nota: ninguém trava, e a soma bate no fim', async () => {
    const OUTROS = {
      editar: ({ pedido }) => editar(doItem(pedido, 'gilo'), 2),
      remover: ({ pedido }) => editar(doItem(pedido, 'gilo'), 0),
      diminuir: ({ pedido }) => alterar(pedido, { gilo: 1, Couve: 1 }),
      tirar: ({ pedido }) => alterar(pedido, { gilo: null }),
      'cancelar pedido': ({ pedido }) => cancelar(pedido),
      'cancelar pelo admin': ({ pedido }) => chamar('admin', 'post', `/notas/pedidos/${pedido.id}/cancelar`, { versao: pedido.versao, motivo: 'Choveu' }),
      'cancelar nota': ({ notaId, marca }) => chamar('admin', 'post', `/notas/${notaId}/cancelar`, { marca, motivo: 'Choveu' }),
    };
    const FICA = { editar: 2, remover: 0, diminuir: 1, tirar: 0, 'cancelar pedido': 0, 'cancelar pelo admin': 0, 'cancelar nota': 0 };
    for (const [qual, fazer] of Object.entries(OUTROS)) {
      for (let vez = 0; vez < 6; vez += 1) {
        await sql('truncate notas, coletas cascade');
        const pedido = await comAvulso();
        const notaId = await notaDe(pedido);
        const { marca } = await abrirNota(notaId);
        const { id } = doItem(pedido, 'gilo');
        const outro = () => fazer({ pedido, notaId, marca });
        const acoes = embaralhar([['item', () => marcar(AVULSO(id), 4, 0)], ['item', () => marcar(AVULSO(id), 4, 0, 'caio')], ['produto', () => marcar(PRODUTO('Couve Molho'), 3, 0)], ['outro', outro]]);
        const res = await Promise.all(acoes.map(async ([tipo, agora]) => [tipo, codigo(await agora())]));
        const de = (tipo) => res.filter(([t]) => t === tipo).map(([, c]) => c);
        expect([qual, de('produto'), de('outro')]).toEqual([qual, ['ok'], ['ok']]);
        // Só quando o cliente tirou antes é que o item não existe mais.
        for (const veio of de('item')) expect(qual === 'tirar' ? ['ok', 'ITEM_NAO_ENCONTRADO'] : ['ok']).toContain(veio);
        const marcou = de('item').includes('ok');
        const naLista = (await ver()).linhas.find((l) => l.id === id);
        expect([qual, naLista && [naLista.total, naLista.coletado]]).toEqual([qual, marcou ? [FICA[qual], 4] : undefined]);
        expect(await sql('select 1 from pedido_itens where id = $1', [id])).toHaveLength(marcou ? 1 : 0);
      }
    }
  });

  test('muitos de uma vez: vários itens do mesmo pedido, em ordens diferentes, com alteração, preço e pedido novo na mesma nota', async () => {
    for (let vez = 0; vez < 4; vez += 1) {
      await sql('truncate notas, coletas, precos cascade');
      const NOMES = ['caju', 'gilo', 'uva', 'figo'];
      let pedido = await pedir([item('Tomate Caixa', 3), item('Couve Molho', 2)], NOMES.map((nome) => escrito(nome)));
      for (const nome of NOMES) await certo(resolver(doItem(pedido, nome).id, 'aceitar'));
      pedido = await verPedido(pedido);
      const acoes = [
        ...NOMES.flatMap((nome) => [marcar.bind(null, AVULSO(doItem(pedido, nome).id), 2, 0), marcar.bind(null, AVULSO(doItem(pedido, nome).id), 2, 0, 'caio')]),
        ...['Tomate Caixa', 'Couve Molho', 'Alface Caixa', 'Tomate Kg'].map((qual) => marcar.bind(null, PRODUTO(qual), 3, 0)),
        () => alterar(pedido, { caju: null, uva: 1 }),
        () => chamar('A', 'post', '/pedidos', { id: randomUUID(), dataEntrega: AMANHA, enderecoId: ruas.A[0], itens: [item('Tomate Caixa', 5)] }),
        () => chamar('admin', 'post', '/precos', { precos: [{ produtoUnidadeId: vinculos['Couve Molho'], valorCentavos: 300 }] }),
        () => chamar('admin', 'get', `/coleta?data=${AMANHA}`), () => chamar('caio', 'get', `/coleta?data=${AMANHA}`),
      ];
      const res = await Promise.all(embaralhar(acoes).map((agora) => agora()));
      // Só o marcar que chega depois de o cliente tirar o caju pode ser recusado.
      expect(res.filter(({ status }) => status >= 400).map(codigo).filter((c) => c !== 'ITEM_NAO_ENCONTRADO')).toEqual([]);
      const vista = await ver();
      expect(vista.linhas.find((l) => l.nome === 'Tomate' && l.unidade === 'Caixa')).toMatchObject({ total: 8, coletado: 3, falta: 5 });
      expect(vista.linhas.find((l) => l.nome === 'uva')).toMatchObject({ total: 1, coletado: 2, falta: -1 });
    }
  });

  test('quem lê enquanto o admin resolve vê o item em um bloco só, e nunca em nenhum', async () => {
    for (let vez = 0; vez < 8; vez += 1) {
      const pedido = await pedir([], [escrito(`gilo ${vez}`)]);
      const { id } = doItem(pedido, `gilo ${vez}`);
      const leituras = Promise.all(Array.from({ length: 8 }, (_, i) => ver(i % 2 ? 'admin' : 'funcionario')));
      const [vistas] = await Promise.all([leituras, certo(resolver(id, 'aceitar'))]);
      for (const { linhas: soma, aguardando } of vistas) expect([...soma, ...aguardando].filter((l) => l.id === id)).toHaveLength(1);
    }
  });
});

describe('o que cada um alcança', () => {
  test('pelo banco, com o papel de leitura: o cliente não vê marcação nenhuma, nem da própria nota; a equipe vê; ninguém escreve', async () => {
    const pedido = await comAvulso();
    await certo(marcar(AVULSO(doItem(pedido, 'gilo').id), 4, 0));
    await certo(marcar(PRODUTO('Couve Molho'), 3, 0));
    const quantas = (quem) => lerComo(banco.pool, ids[quem], async (db) => (await db.query('select 1 from coletas')).rowCount);
    expect([await quantas('A'), await quantas('B'), await quantas('funcionario'), await quantas('admin')]).toEqual([0, 0, 2, 2]);
    // A consulta da lista, rodada como outro cliente, não traz nem o item nem o nome da loja dele.
    expect(await lerComo(banco.pool, ids.B, (db) => coletaModel.listar(db, AMANHA))).toEqual([]);
    for (const quem of ['A', 'funcionario', 'admin']) {
      for (const texto of ['update coletas set qtd_coletada = 9', 'delete from coletas', `insert into coletas (data_entrega, produto_unidade_id, qtd_coletada, atualizado_por) values ('${AMANHA}', '${vinculos['Tomate Kg']}', 1, '${ids[quem]}')`]) {
        const tentar = escrever(banco.pool, async (db) => {
          await db.query('set local role app_leitura');
          await db.query("select set_config('app.usuario_id', $1, true)", [ids[quem]]);
          await db.query(texto);
        });
        // 42501: sem permissão.
        await expect(tentar).rejects.toMatchObject({ code: '42501' });
      }
    }
    await expect(sql('delete from pedido_itens where id = $1', [doItem(pedido, 'gilo').id])).rejects.toMatchObject({ code: '23503' });
    expect(await sql('select qtd_coletada::float as qtd from coletas order by 1')).toEqual([{ qtd: 3 }, { qtd: 4 }]);
  });

  test('os campos da resposta são só os combinados, também com aguardando e com erro; cliente recebe 403 em qualquer data', async () => {
    await sql("update clientes set documento = '12.345.678/0001-90'");
    const pedido = await comAvulso();
    await pedir([item('Tomate Caixa', 2)], [escrito('pitaya')]);
    await certo(editar(doItem(pedido, 'gilo'), 4, { precoCentavos: 98765 }));
    const respostas = [];
    for (const quem of ['admin', 'funcionario']) {
      respostas.push(await chamar(quem, 'get', `/coleta?data=${AMANHA}`), await marcar(AVULSO(doItem(pedido, 'gilo').id), 4, 0, quem), await marcar(PRODUTO('Tomate Caixa'), 9, 7, quem));
    }
    const campos = new Set();
    const andar = (valor) => {
      if (Array.isArray(valor)) valor.forEach(andar);
      else if (valor && typeof valor === 'object') for (const [nome, dentro] of Object.entries(valor)) (campos.add(nome), andar(dentro));
    };
    respostas.forEach(({ body }) => andar(body));
    expect([...campos].sort()).toEqual([
      'aguardando', 'amanha', 'atrasadas', 'cliente', 'code', 'coletado', 'conteudo', 'data', 'error', 'falta', 'hoje', 'id', 'linhas', 'message', 'nome', 'observacao', 'quantidade', 'success', 'tipo', 'total', 'unidade',
    ]);
    for (const { text } of respostas) expect(semIds(text)).not.toMatch(/1090000|12\.345|987|\bTio\b|\bCaio\b|Rua /);
    for (const rota of ['/coleta', `/coleta?data=${HOJE}`, `/coleta?data=${AMANHA}`, `/coleta?data=${DEPOIS}`, '/coleta?data=ruim']) {
      const res = await chamar('A', 'get', rota);
      expect([rota, res.status, res.body]).toEqual([rota, 403, { success: false, error: { code: 'SEM_PERMISSAO', message: expect.any(String) } }]);
    }
  });

  test('funcionário desativado ou que saiu não lê nem marca na chamada seguinte', async () => {
    await pedir([item('Tomate Caixa', 2)]);
    const novo = await sistema.dentro({ nome: 'Davi', telefone: '10900000004', papel: 'funcionario' });
    const tentar = async () => [
      (await novo.chamar('get', '/coleta')).status, (await novo.chamar('put', `/coleta/produtos/${vinculos['Tomate Caixa']}`, { data: AMANHA, coletado: 2, visto: 0 })).status,
    ];
    await sql("update perfis set ativo = false where nome = 'Davi'");
    expect(await tentar()).toEqual([401, 401]);
    expect(await sql('select 1 from coletas')).toEqual([]);
  });
});
