// 1.7b, além de `pedirPara.test.js`: o que cada um alcança pela API e pelo banco, corridas sem ordem combinada, falha no meio e a virada do dia.
const { randomUUID } = require('crypto');
const { lerComo } = require('../src/config/transacao');
const { criarBanco, pararRelogioDoRls } = require('./bancoTemporario');
const { FUNCIONARIO, ligar } = require('./loginApoio');

// Domingo, 27/12/2026. Às 15:00 o cliente ainda pede para amanhã; às 19:00, não.
const NO_PRAZO = Date.parse('2026-12-27T18:00:00Z');
const TARDE = Date.parse('2026-12-27T22:00:00Z');
const [ONTEM, HOJE, AMANHA, DEPOIS] = ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'];
const DOCUMENTO = '12.345.678/0001-90';
const relogio = { agora: TARDE };
let banco, sistema, caixa, precoId;
const pessoas = {}, ids = {}, lojas = {}, ruas = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.ninguem = sistema.navegador();
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  ids.funcionario = await sistema.idDe(FUNCIONARIO.telefone);
  for (const [quem, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
    const dados = await sistema.comoCliente(quem, telefone);
    lojas[quem] = dados.clienteId;
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(telefone);
    ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `Rua de ${quem}`]))[0].id;
  }
  await sql('update clientes set documento = $1', [DOCUMENTO]);
  const [{ id }] = await sql("insert into produtos (nome) values ('Tomate') returning id");
  caixa = (await sql("insert into produto_unidades (produto_id, unidade_id, principal) select $1, id, true from unidades where nome = 'Caixa' returning id", [id]))[0].id;
  precoId = (await sql("insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, 75, '2026-12-01', $2) returning id", [caixa, ids.admin]))[0].id;
  await pararRelogioDoRls(banco.pool, TARDE);
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
let erros;
beforeEach(async () => {
  relogio.agora = TARDE;
  erros = jest.spyOn(console, 'error').mockImplementation(() => {});
  await sql('truncate notas cascade');
});
afterEach(async () => {
  const inesperados = erros.mock.calls.map(String);
  erros.mockRestore();
  expect(inesperados).toEqual([]);
  await conferirNotas();
});

async function conferirNotas() {
  expect(await sql("select 1 from notas where status in ('aberta', 'confirmada') group by cliente_id, endereco_id, data_entrega having count(*) > 1")).toEqual([]);
  expect(await sql("select 1 from notas n where status in ('aberta', 'confirmada') and not exists (select 1 from pedidos p where p.nota_id = n.id and p.status = 'enviado')")).toEqual([]);
  expect(await sql("select 1 from notas_resumo where status = 'confirmada' and pendencias > 0")).toEqual([]);
}
const corpo = (dados, loja = 'A') => ({ id: randomUUID(), dataEntrega: AMANHA, enderecoId: ruas[loja], itens: [{ produtoUnidadeId: caixa, quantidade: 1, precoCentavos: 7500 }], ...dados });
const pedirPara = (dados, { quem = 'funcionario', loja = 'A' } = {}) => pessoas[quem].chamar('post', `/pedir-para/${lojas[loja]}/pedidos`, corpo(dados, loja));
const comoCliente = (dados, loja = 'A') => pessoas[loja].chamar('post', '/pedidos', corpo(dados, loja));
const codigo = ({ body }) => body.error?.code ?? 'ok';
const contar = async () => (await sql('select (select count(*)::int from notas) as notas, (select count(*)::int from pedidos) as pedidos, (select count(*)::int from pedido_itens) as itens'))[0];
const agir = async (id, acao, dados = {}) => {
  const { marca } = (await pessoas.admin.chamar('get', `/notas/${id}`)).body.data.nota;
  return pessoas.admin.chamar('post', `/notas/${id}/${acao}`, { ...(acao !== 'reabrir' && { marca }), ...dados });
};
const sair = (id) => sql("update notas set status = 'em_rota' where id = $1 and status = 'confirmada' returning id", [id]);
async function criado(dados, opcoes) {
  const res = await pedirPara(dados, opcoes);
  expect([res.status, codigo(res)]).toEqual([201, 'ok']);
  return res.body.data;
}

describe('o que cada um alcança', () => {
  test('nenhuma resposta de /pedir-para traz telefone, documento, autor ou preço de outro; e o funcionário não abre as rotas do admin', async () => {
    const respostas = [
      await pessoas.funcionario.chamar('get', '/pedir-para'), await pessoas.funcionario.chamar('get', `/pedir-para/${lojas.A}/catalogo`),
      await pessoas.funcionario.chamar('get', `/pedir-para/${lojas.A}/opcoes-de-entrega`), await pedirPara(),
      await pedirPara({ itens: [] }), await pedirPara({ enderecoId: ruas.B }),
    ];
    const campos = new Set();
    const andar = (valor) => {
      if (Array.isArray(valor)) valor.forEach(andar);
      else if (valor && typeof valor === 'object') for (const [nome, dentro] of Object.entries(valor)) (campos.add(nome), andar(dentro));
    };
    respostas.forEach(({ body }) => andar(body));
    expect([...campos].sort()).toEqual([
      'aceitaFracao', 'categoria', 'cliente', 'clientes', 'code', 'conteudo', 'data', 'dataEntrega', 'datas', 'descricao', 'disponivel', 'enderecos', 'error', 'field', 'fotoUrl', 'id', 'message', 'nome',
      'notaId', 'notaNumero', 'pedidoId', 'precoCentavos', 'produtoUnidadeId', 'produtos', 'reabriu', 'referencia', 'repetido', 'success', 'unidades',
    ]);
    for (const { text } of respostas) expect(text).not.toMatch(/1090000|12\.345\.678|Rua de B|\bAna\b|\bTio\b/);

    const { notaId, pedidoId } = respostas[3].body.data;
    for (const [metodo, rota] of [
      ['get', '/notas'], ['get', `/notas/${notaId}`], ['post', `/notas/${notaId}/confirmar`], ['post', `/notas/${notaId}/reabrir`], ['post', `/notas/pedidos/${pedidoId}/cancelar`],
      ['get', '/clientes'], ['get', `/clientes/${lojas.A}`], ['get', '/pedidos'], ['get', `/pedidos/${pedidoId}`], ['put', `/pedidos/${pedidoId}`], ['post', `/pedidos/${pedidoId}/cancelar`],
    ]) {
      const res = await pessoas.funcionario.chamar(metodo, rota, metodo === 'get' ? undefined : {});
      expect([metodo, rota, res.status, codigo(res)]).toEqual([metodo, rota, 403, 'SEM_PERMISSAO']);
    }
  });

  test('cliente em /pedir-para, com o próprio id ou o de outro: 403 em tudo, e nada é gravado', async () => {
    for (const loja of ['A', 'B']) {
      for (const [metodo, rota] of [['get', ''], ['get', `/${lojas[loja]}/catalogo`], ['get', `/${lojas[loja]}/opcoes-de-entrega`], ['post', `/${lojas[loja]}/pedidos`]]) {
        const res = await pessoas.A.chamar(metodo, `/pedir-para${rota}`, metodo === 'post' ? corpo({}, loja) : undefined);
        expect([res.status, res.body]).toEqual([403, { success: false, error: { code: 'SEM_PERMISSAO', message: expect.any(String) } }]);
      }
    }
    expect(await contar()).toEqual({ notas: 0, pedidos: 0, itens: 0 });
  });

  test('pelo banco: o cliente lê o próprio pedido feito pela equipe, mas não quem é o autor; o outro cliente não lê nada; e e_da_equipe só diz sim ou não', async () => {
    const { pedidoId } = await criado({ dataEntrega: DEPOIS });
    const ver = (quem) =>
      lerComo(banco.pool, ids[quem], async (db) => {
        const um = async (texto) => (await db.query(texto, [pedidoId])).rows;
        return {
          pedido: (await um('select id from pedidos where id = $1')).length,
          item: (await um('select 1 from pedido_itens where pedido_id = $1')).length,
          autor: (await um('select a.nome from perfis a join pedidos p on p.criado_por = a.id where p.id = $1')).length,
        };
      });
    expect(await ver('A')).toEqual({ pedido: 1, item: 1, autor: 0 });
    expect(await ver('B')).toEqual({ pedido: 0, item: 0, autor: 0 });
    // Para depois de amanhã, nem quem criou lê: a janela do funcionário é a mesma da 1.7a.
    expect(await ver('funcionario')).toEqual({ pedido: 0, item: 0, autor: 0 });
    expect(await ver('admin')).toEqual({ pedido: 1, item: 1, autor: 1 });

    const TODOS = 'select e_da_equipe($1) as a, e_da_equipe($2) as f, e_da_equipe($3) as c, e_da_equipe($4) as x, e_da_equipe(null) as n';
    const dados = [ids.admin, ids.funcionario, ids.B, randomUUID()];
    const [linha] = await lerComo(banco.pool, ids.A, async (db) => (await db.query(TODOS, dados)).rows);
    expect(linha).toEqual({ a: true, f: true, c: false, x: null, n: null });
  });

  test('e_da_equipe: só app_leitura executa, e uma tabela falsa na sessão não a engana', async () => {
    const podem = await sql(`select r.rolname from pg_roles r where has_function_privilege(r.oid, 'public.e_da_equipe(uuid)', 'execute')
      and not r.rolsuper and r.oid <> (select proowner from pg_proc where oid = 'public.e_da_equipe(uuid)'::regprocedure)`);
    expect(podem.map((r) => r.rolname)).toEqual(['app_leitura']);
    const db = await banco.pool.connect();
    try {
      await db.query('begin');
      await db.query('set local role pg_read_all_data');
      await expect(db.query('select e_da_equipe($1)', [ids.admin])).rejects.toMatchObject({ code: '42501' });
      await db.query('rollback; begin');
      await db.query("create temp table perfis as select id, 'admin'::text as papel from public.perfis");
      await db.query('set local search_path = pg_temp, public');
      expect((await db.query('select e_da_equipe($1) as r', [ids.A])).rows).toEqual([{ r: false }]);
      await db.query('rollback');
    } finally {
      db.release(true);
    }
  });

  test('o painel do funcionário mostra o que ele criou para hoje e amanhã, e a de depois de amanhã só para o admin', async () => {
    const notas = {};
    for (const dia of [HOJE, AMANHA, DEPOIS]) notas[dia] = (await criado({ dataEntrega: dia })).notaId;
    for (const [dia, esperado] of [[HOJE, 200], [AMANHA, 200], [DEPOIS, 404]]) expect([dia, (await pessoas.funcionario.chamar('get', `/painel/notas/${notas[dia]}`)).status]).toEqual([dia, esperado]);
    expect((await pessoas.admin.chamar('get', `/notas/${notas[DEPOIS]}`)).status).toBe(200);
  });

  test('sessão encerrada e funcionário desativado: 401 na chamada seguinte, e nada é gravado', async () => {
    const ze = await sistema.dentro({ nome: 'Zé', telefone: '10900000003', papel: 'funcionario' });
    const id = await sistema.idDe('10900000003');
    const url = `/pedir-para/${lojas.A}/pedidos`;
    await sql('update perfis set ativo = false where id = $1', [id]);
    expect([(await ze.chamar('post', url, corpo())).status, (await ze.chamar('get', '/pedir-para')).status]).toEqual([401, 401]);
    await sql('update perfis set ativo = true where id = $1', [id]);
    await sql('delete from sessoes where perfil_id = $1', [id]);
    const res = await ze.chamar('post', url, corpo());
    expect([res.status, codigo(res)]).toEqual([401, 'SEM_SESSAO']);
    expect(await contar()).toEqual({ notas: 0, pedidos: 0, itens: 0 });
  });
});

describe('ao mesmo tempo, sem ordem combinada', () => {
  test('dois da equipe e um do cliente, com a nota ainda por nascer: 25 rodadas, sempre uma nota com os três', async () => {
    relogio.agora = NO_PRAZO;
    for (let vez = 0; vez < 25; vez += 1) {
      const res = await Promise.all([pedirPara({}, { quem: 'admin' }), comoCliente(), pedirPara()]);
      expect(res.map(codigo)).toEqual(['ok', 'ok', 'ok']);
      expect(await contar()).toEqual({ notas: 1, pedidos: 3, itens: 3 });
      expect((await sql('select total::text from notas_resumo'))[0].total).toBe('225.00');
      await sql('truncate notas cascade');
    }
  });

  test.each([
    ['confirmar', 'aberta', (id) => agir(id, 'confirmar')],
    ['reabrir', 'confirmada', (id) => agir(id, 'reabrir')],
    ['cancelar', 'confirmada', (id) => agir(id, 'cancelar', { motivo: 'Faltou' })],
    ['iniciar a rota', 'confirmada', (id) => sair(id).then(() => ({ body: {} }))],
  ])('dois da equipe x %s: 20 rodadas, o pedido nunca some nem entra em nota que saiu ou foi cancelada', async (_nome, antes, outro) => {
    for (let vez = 0; vez < 20; vez += 1) {
      await sql('truncate notas cascade');
      const { notaId } = await criado();
      if (antes === 'confirmada') expect(codigo(await agir(notaId, 'confirmar'))).toBe('ok');
      const [um, doOutro, dois] = await Promise.all([pedirPara(), outro(notaId), pedirPara({}, { quem: 'admin' })]);
      expect([codigo(um), codigo(dois)]).toEqual(['ok', 'ok']);
      expect(['ok', 'NOTA_MUDOU']).toContain(codigo(doOutro));
      const novos = await sql('select p.status, n.id, n.status as nota from pedidos p join notas n on n.id = p.nota_id where p.id = any($1::uuid[])', [[um, dois].map((r) => r.body.data.pedidoId)]);
      expect(novos).toHaveLength(2);
      for (const { status, nota } of novos) expect([status, ['aberta', 'confirmada'].includes(nota)]).toEqual(['enviado', true]);
      expect(new Set(novos.map((n) => n.id)).size).toBe(1);
      // Uma linha automática para cada vez que alguém soube que reabriu.
      const reabriram = [um, dois].filter((r) => r.body.data.reabriu).length;
      expect(await sql("select 1 from nota_historico where automatico and status_antes = 'confirmada'")).toHaveLength(reabriram);
      await conferirNotas();
    }
  });

  test('o mesmo id, da mesma pessoa para dois clientes e de duas pessoas para o mesmo: 15 rodadas, só um grava', async () => {
    for (let vez = 0; vez < 15; vez += 1) {
      await sql('truncate notas cascade');
      const id = randomUUID();
      const res = await Promise.all([pedirPara({ id }), pedirPara({ id }, { loja: 'B' }), pedirPara({ id }, { quem: 'admin' }), pedirPara({ id })]);
      expect(await contar()).toEqual({ notas: 1, pedidos: 1, itens: 1 });
      expect(res.filter((r) => r.status === 201)).toHaveLength(1);
      for (const r of res) expect(['ok', 'ID_JA_USADO']).toContain(codigo(r));
      const [{ criado_por: autor, cliente_id: loja }] = await sql('select p.criado_por, n.cliente_id from pedidos p join notas n on n.id = p.nota_id');
      const donos = [[ids.funcionario, lojas.A], [ids.funcionario, lojas.B], [ids.admin, lojas.A], [ids.funcionario, lojas.A]];
      expect(res.map(codigo)).toEqual(donos.map(([a, l]) => (a === autor && l === loja ? 'ok' : 'ID_JA_USADO')));
    }
  });
});

describe('RN05 e falha', () => {
  test('falha ao gravar os itens: a nota confirmada continua confirmada, sem pedido nem histórico; e o mesmo envio depois dá certo', async () => {
    const { notaId } = await criado();
    await agir(notaId, 'confirmar');
    const antes = [await contar(), await sql('select * from nota_historico order by feito_em, id'), await sql('select * from notas')];
    await sql("create function falhar() returns trigger language plpgsql as $$ begin raise exception 'de propósito'; end $$");
    await sql('create trigger falhar before insert on pedido_itens for each row execute function falhar()');
    const envio = { id: randomUUID() };
    try {
      expect((await pedirPara(envio)).status).toBe(500);
    } finally {
      await sql('drop function falhar() cascade');
    }
    expect(erros.mock.calls.map(String).join()).toContain('de propósito');
    erros.mockClear();
    expect([await contar(), await sql('select * from nota_historico order by feito_em, id'), await sql('select * from notas')]).toEqual(antes);
    expect(await criado(envio)).toMatchObject({ notaId, reabriu: true, repetido: false });
  });

  test('com uma nota em rota: a equipe abre outra, e o cliente, no prazo, entra nela; confirmada a segunda, ele é recusado e a equipe a reabre', async () => {
    relogio.agora = NO_PRAZO;
    const um = await criado();
    await agir(um.notaId, 'confirmar');
    expect(await sair(um.notaId)).toHaveLength(1);
    expect(codigo(await comoCliente())).toBe('NOTA_FECHADA');
    const dois = await criado();
    expect(dois.notaId).not.toBe(um.notaId);
    const doCliente = await comoCliente();
    expect(doCliente.body.data.pedido.notaNumero).toBe(dois.notaNumero);
    await agir(dois.notaId, 'confirmar');
    expect(codigo(await comoCliente())).toBe('NOTA_FECHADA');
    expect(await criado()).toMatchObject({ notaId: dois.notaId, reabriu: true });
    expect(await sql('select status from notas order by numero')).toEqual([{ status: 'em_rota' }, { status: 'aberta' }]);
  });

  test('cancelar o único pedido da equipe cancela a nota; o próximo da equipe abre outra, e o cliente vê os dois', async () => {
    relogio.agora = NO_PRAZO;
    const um = await criado();
    expect(codigo(await pessoas.A.chamar('post', `/pedidos/${um.pedidoId}/cancelar`, {}))).toBe('ok');
    const dois = await criado();
    expect(dois.notaId).not.toBe(um.notaId);
    const { pedidos } = (await pessoas.A.chamar('get', '/pedidos')).body.data;
    expect(pedidos.map((p) => [p.id, p.pelaEquipe]).sort()).toEqual([[um.pedidoId, true], [dois.pedidoId, true]].sort());
  });

  test('preço que passou a existir, sumiu do aparelho ou subiu com a tela aberta: recusa sem reabrir, e aceita com o novo', async () => {
    const { notaId } = await criado();
    await agir(notaId, 'confirmar');
    await sql("insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por) values ($1, $2, 80, '2026-12-02', $3)", [caixa, lojas.A, ids.admin]);
    try {
      const com = (precoCentavos) => ({ itens: [{ produtoUnidadeId: caixa, quantidade: 1, ...(precoCentavos && { precoCentavos }) }] });
      for (const visto of [7500, undefined]) expect(codigo(await pedirPara(com(visto)))).toBe('PRECO_MUDOU');
      expect(await sql('select status from notas')).toEqual([{ status: 'confirmada' }]);
      expect(await criado(com(8000))).toMatchObject({ notaId, reabriu: true });
    } finally {
      await sql('delete from precos where id <> $1', [precoId]);
    }
  });
});

test('datas: ontem e 15 dias não, hoje e 14 dias sim, e no segundo da meia-noite de São Paulo tudo anda um dia', async () => {
  const opcoes = async () => {
    const { datas } = (await pessoas.funcionario.chamar('get', `/pedir-para/${lojas.A}/opcoes-de-entrega`)).body.data;
    return [datas.length, datas[0].data, datas.at(-1).data];
  };
  const tentar = async (dataEntrega) => codigo(await pedirPara({ dataEntrega }));
  // 23:59:59 do dia 27, com o relógio de Londres já no dia 28.
  relogio.agora = Date.parse('2026-12-28T02:59:59.999Z');
  expect(await opcoes()).toEqual([15, HOJE, '2027-01-10']);
  expect([await tentar(ONTEM), await tentar(HOJE), await tentar('2027-01-10'), await tentar('2027-01-11')]).toEqual(['DATA_INVALIDA', 'ok', 'ok', 'DATA_INVALIDA']);
  relogio.agora += 1;
  expect(await opcoes()).toEqual([15, AMANHA, '2027-01-11']);
  expect([await tentar(HOJE), await tentar(AMANHA), await tentar('2027-01-11'), await tentar('2027-01-12')]).toEqual(['DATA_INVALIDA', 'ok', 'ok', 'DATA_INVALIDA']);
  for (const errada of ['2026-12-32', '28/12/2026', '', null, 20261228]) expect([errada, (await pedirPara({ dataEntrega: errada })).status]).toEqual([errada, 400]);
});
