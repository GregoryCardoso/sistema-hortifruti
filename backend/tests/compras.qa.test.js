// 1.11a, além de `compras.test.js`: o que o funcionário consegue descobrir (a mesma rotina com e sem preço, byte a byte, e direto no banco),
// o admin rebaixado pela rota de verdade, a herança contra uma conta à parte em sorteios, tudo ao mesmo tempo, as contas e os 200 mais novos.
const { randomUUID } = require('crypto');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, SENHA, ligar } = require('./loginApoio');
const { lerComo } = require('../src/config/transacao');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const INICIO = Date.parse('2026-12-28T10:00:00Z');
const HOJE = '2026-12-28';
const relogio = { agora: INICIO };
let banco, sistema;
const pessoas = {}, ids = {}, unidades = {}, vinculos = {}, fornecedores = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  const EQUIPE = [['ana', FUNCIONARIO], ['caio', { nome: 'Caio', telefone: '10900000003', papel: 'funcionario' }], ['tia', { nome: 'Tia', telefone: '10900000004', papel: 'admin' }]];
  for (const [quem, dados] of EQUIPE) {
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(dados.telefone);
  }
  pessoas.cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000011'));
  ids.cliente = await sistema.idDe('10900000011');
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  const [{ id }] = await sql("insert into produtos (nome) values ('Tomate') returning id");
  for (const unidade of ['Caixa', 'Kg']) vinculos[unidade] = (await sql('insert into produto_unidades (produto_id, unidade_id) values ($1, $2) returning id', [id, unidades[unidade]]))[0].id;
  for (const nome of ['João', 'Maria', 'Álvaro']) fornecedores[nome] = (await sql('insert into fornecedores (nome) values ($1) returning id', [nome]))[0].id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql('truncate coletas, encomendas cascade');
});

const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const codigo = ({ body }) => body.error?.code ?? 'ok';
const doLancamento = (quem, dados) => ({ id: randomUUID(), pessoaId: ids[quem], fornecedorId: fornecedores.João, quantidade: 10, haSegundos: 0, produtoUnidadeId: vinculos.Caixa, ...dados });
const enviar = (quem, dados) => chamar(quem, 'post', '/coleta/lancamentos', doLancamento(quem, dados));
async function lancar(dados, quem = 'ana') {
  relogio.agora += 1000;
  return (await certo(enviar(quem, dados), 201)).lancamento.id;
}
async function encomendar(dados) {
  relogio.agora += 1000;
  return (await certo(chamar('admin', 'post', '/encomendas', { id: randomUUID(), fornecedorId: fornecedores.João, quantidade: 10, produtoUnidadeId: vinculos.Caixa, ...dados }), 201)).encomenda.id;
}
const cancelar = (id) => chamar('admin', 'post', `/encomendas/${id}/cancelar`, { motivo: 'Não vai chegar' });
const mudarEncomenda = (id, precoCentavos, vistoCentavos) => chamar('admin', 'post', `/encomendas/${id}/preco`, { precoCentavos, ...(vistoCentavos != null && { vistoCentavos }) });
const anular = (id, quem = 'admin') => chamar(quem, 'post', `/coleta/lancamentos/${id}/anular`, { motivo: 'Quantidade errada' });
const linha = (lancamentoId, precoCentavos, visto) => ({ lancamentoId, precoCentavos, ...(visto != null && { vistoCentavos: visto }) });
const por = (precos, quem = 'admin') => chamar(quem, 'post', '/compras/precos', { precos });
const ver = (data) => certo(chamar('admin', 'get', `/compras${data ? `?data=${data}` : ''}`));
const todosDe = ({ fornecedores: f }) => f.flatMap((um) => um.lancamentos);
const valendo = async () => new Map((await sql('select coleta_id, (preco_unitario * 100)::int as preco, da_encomenda as herdado from coleta_precos where trocado_em is null')).map((l) => [l.coleta_id, [l.preco, l.herdado]]));

// Sorteio que se repete.
function sorteio(semente) {
  let s = semente;
  const n = (max) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return Math.floor((s / 2147483648) * max);
  };
  return { n, um: (lista) => lista[n(lista.length)] };
}

describe('12: a mesma rotina, com e sem preço', () => {
  // Os mesmos `id` e as mesmas horas nas duas vezes: o que a equipe recebe tem de ser igual até o último byte, com os cabeçalhos.
  test('ver, opções, lançar, reenviar e anular: funcionários e admin recebem o mesmo, byte a byte', async () => {
    const [e1, e2, a, b, c, d, x] = Array.from({ length: 7 }, () => randomUUID());
    async function rotina(comPreco) {
      await sql('truncate coletas, encomendas cascade');
      relogio.agora = INICIO;
      const recebido = [];
      const guardar = async (passo, quem, ...chamada) => {
        relogio.agora += 1000;
        const { status, headers, text } = await chamar(quem, ...chamada);
        const resto = { ...headers, date: null };
        recebido.push([passo, status, resto, text]);
      };
      const lancarComo = (passo, quem, dados) => guardar(passo, quem, 'post', '/coleta/lancamentos', doLancamento(quem, dados));
      const verTudo = async (passo) => {
        for (const quem of ['ana', 'caio', 'admin']) for (const url of ['/coleta', '/coleta?data=2026-12-27', '/coleta/opcoes']) await guardar(`${passo} ${url}`, quem, 'get', url);
      };
      await encomendar({ id: e1, ...(comPreco && { precoCentavos: 3777 }) });
      await encomendar({ id: e2, produtoUnidadeId: vinculos.Kg, ...(comPreco && { precoCentavos: 0 }) });
      await verTudo('a buscar');
      await lancarComo('herda inteiro', 'ana', { id: a, quantidade: 6 });
      await lancarComo('herda com sobra', 'ana', { id: b, quantidade: 6 });
      await lancarComo('herda zero', 'caio', { id: d, quantidade: 1.5, produtoUnidadeId: vinculos.Kg });
      await lancarComo('do admin', 'admin', { id: c, quantidade: 7, ...(comPreco && { precoCentavos: 3777 }) });
      if (comPreco) {
        await certo(por([linha(b, 4100, 3777)], 'tia'));
        await certo(por([linha(b, 4200, 4100)], 'tia'));
      }
      await verTudo('lançados');
      await lancarComo('reenviar', 'ana', { id: a, quantidade: 6 });
      // Com o preço certo ou errado, reenviar não pode confirmar qual é.
      for (const precoCentavos of [3777, 1, 4200]) for (const id of [a, b]) await lancarComo(`reenviar tentando ${precoCentavos}`, 'ana', { id, quantidade: 6, precoCentavos });
      await lancarComo('id de outra pessoa', 'ana', { id: c });
      await lancarComo('preço em um novo', 'ana', { id: x, precoCentavos: 3777 });
      await guardar('preço em compras', 'ana', 'post', '/compras/precos', { precos: [linha(a, 3777, 3777)] });
      await guardar('ver compras', 'ana', 'get', '/compras');
      for (const [passo, quem, id] of [['anular do admin', 'ana', c], ['anular de outro', 'caio', a], ['anular', 'ana', a], ['anular de novo', 'ana', a], ['anular o trocado', 'ana', b], ['admin anula', 'admin', d]]) {
        await guardar(passo, quem, 'post', `/coleta/lancamentos/${id}/anular`, { motivo: 'Quantidade errada' });
      }
      await lancarComo('reenviar anulado', 'ana', { id: a, quantidade: 6 });
      await verTudo('no fim');
      return recebido;
    }
    const sem = await rotina(false);
    expect(await sql('select 1 from coleta_precos')).toEqual([]);
    const com = await rotina(true);
    expect(await sql('select 1 from coleta_precos')).toHaveLength(6);
    expect(com).toEqual(sem);
    const status = Object.fromEntries(com.map(([passo, s]) => [passo, s]));
    expect(status).toMatchObject({ 'herda inteiro': 201, reenviar: 200, 'reenviar tentando 3777': 200, 'id de outra pessoa': 409, 'preço em um novo': 400, 'preço em compras': 403, 'anular do admin': 404, 'anular de outro': 404, anular: 200, 'anular o trocado': 200 });
    for (const [passo, , , texto] of com) if (passo !== 'preço em um novo') expect([passo, texto]).toEqual([passo, expect.not.stringMatching(/pre[cç]o|centavos/i)]);
  });
});

describe('11: direto no banco', () => {
  const comoLeitura = (quem, texto, valores) => lerComo(banco.pool, ids[quem], async (db) => (await db.query(texto, valores)).rows);

  test('app_leitura só lê; e nenhuma função, visão ou outra tabela conta do preço de compra', async () => {
    const direitos = await sql("select d, has_table_privilege('app_leitura', 'coleta_precos', d) as tem from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) d");
    expect(direitos.filter(({ tem }) => tem).map(({ d }) => d)).toEqual(['select']);
    expect(await sql("select grantee::text from information_schema.role_table_grants where table_name = 'coleta_precos' and grantee = 'PUBLIC'")).toEqual([]);
    // O resumo financeiro (4.1a) soma as compras com a permissão de quem pergunta, e só responde ao admin. A do fornecedor (1.13b) passa por cima
    // dela, e por isso só devolve o que é dele (RN65).
    expect(await sql("select proname, prosecdef as definer from pg_proc p join pg_namespace n on n.oid = p.pronamespace where nspname = 'public' and prosrc ilike '%coleta_precos%' order by 1")).toEqual([{ proname: 'minhas_entregas', definer: true }, { proname: 'resumo_financeiro', definer: false }]);
    expect(await sql("select prosrc like '%where k.fornecedor_id = (select public.meu_fornecedor())%' as so_dele from pg_proc where proname = 'minhas_entregas'")).toEqual([{ so_dele: true }]);
    expect(await sql("select viewname from pg_views where schemaname = 'public' and definition ilike '%coleta_precos%' union all select matviewname from pg_matviews where definition ilike '%coleta_precos%'")).toEqual([{ viewname: 'fornecedores_resumo' }]);
    // A conta do fornecedor (1.11b) lê com a permissão de quem pergunta: sem isso, contaria o preço.
    expect(await sql("select reloptions from pg_class where relname = 'fornecedores_resumo'")).toEqual([{ reloptions: ['security_invoker=true'] }]);
    expect(await sql("select column_name from information_schema.columns where table_name = 'coletas' and column_name ~ 'preco|valor|custo'")).toEqual([]);
    expect(await sql("select policyname, permissive, cmd from pg_policies where tablename = 'coleta_precos'")).toEqual([{ policyname: 'ler', permissive: 'PERMISSIVE', cmd: 'SELECT' }]);
  });

  test('nem quem lançou, nem o admin rebaixado que pôs o preço, nem quem foi desativado: zero linhas de qualquer jeito', async () => {
    await encomendar({ precoCentavos: 3777 });
    const daAna = await lancar({ quantidade: 5 });
    const daTia = await lancar({ precoCentavos: 4000 }, 'tia');
    const jeitos = [
      'select * from coleta_precos',
      'select count(*)::int as n from coleta_precos having count(*) > 0',
      'select k.id from coletas k where exists (select 1 from coleta_precos p where p.coleta_id = k.id)',
      'select * from encomenda_precos',
      'select * from fornecedores_resumo',
      `select 1 from coleta_precos where coleta_id = '${daAna}'`,
      `select 1 from coleta_precos where coleta_id = '${daTia}' or definido_por = '${ids.tia}'`,
    ];
    const nada = async (quem) => {
      for (const texto of jeitos) expect([quem, texto, await comoLeitura(quem, texto)]).toEqual([quem, texto, []]);
    };
    expect(await comoLeitura('tia', 'select * from coleta_precos')).toHaveLength(2);
    await nada('ana');
    await nada('caio');
    await nada('cliente');
    // O funcionário vê o lançamento, e as colunas de quem tem preço são as mesmas de quem não tem.
    expect(await comoLeitura('ana', 'select 1 from coletas where id = $1', [daAna])).toHaveLength(1);
    try {
      await sql("update perfis set papel = 'funcionario' where id = $1", [ids.tia]);
      await nada('tia');
      await sql("update perfis set papel = 'admin', ativo = false where id = $1", [ids.tia]);
      await nada('tia');
    } finally {
      await sql("update perfis set papel = 'admin', ativo = true where id = $1", [ids.tia]);
    }
    // Sem dizer quem é.
    const db = await banco.pool.connect();
    try {
      await db.query('begin');
      await db.query('set local role app_leitura');
      expect((await db.query('select 1 from coleta_precos')).rows).toEqual([]);
      await expect(db.query('update coleta_precos set preco_unitario = 1')).rejects.toMatchObject({ code: '42501' });
    } finally {
      await db.query('rollback');
      db.release();
    }
  });

  test('o banco recusa preço negativo, dois valendo e preço de lançamento que não existe', async () => {
    const id = await lancar({ precoCentavos: 100 }, 'admin');
    const gravar = (coleta, preco) => sql('insert into coleta_precos (coleta_id, preco_unitario, definido_por) values ($1, $2, $3)', [coleta, preco, ids.admin]);
    await expect(gravar(id, 2)).rejects.toMatchObject({ code: '23505' });
    await sql('update coleta_precos set trocado_em = now()');
    await expect(gravar(id, -1)).rejects.toMatchObject({ code: '23514' });
    await expect(gravar(randomUUID(), 1)).rejects.toMatchObject({ code: '23503' });
    await expect(sql('delete from coletas where id = $1', [id])).rejects.toMatchObject({ code: '23503' });
  });
});

test('13: a admin que virou funcionária pela tela de Pessoas: a fila dela para só no que tem preço, e nada do que ela pôs aparece', async () => {
  const { pessoa } = await certo(chamar('admin', 'get', `/perfis/${ids.tia}`));
  const mudarPapel = async (papel) => {
    const { pessoa: atual } = await certo(chamar('admin', 'get', `/perfis/${ids.tia}`));
    await certo(chamar('admin', 'put', `/perfis/${ids.tia}`, { nome: atual.nome, telefone: atual.telefone, versao: atual.versao, papel }));
  };
  const entrou = await lancar({ precoCentavos: 4000 }, 'tia');
  const fila = [doLancamento('tia', { precoCentavos: 3777 }), doLancamento('tia', { quantidade: 2 }), doLancamento('tia', { precoCentavos: 0 }), doLancamento('tia', { quantidade: 3 })];
  const mandar = (corpo) => chamar('tia', 'post', '/coleta/lancamentos', corpo);
  try {
    await mudarPapel('funcionario');
    expect(codigo(await mandar(fila[0]))).toBe('SEM_SESSAO');
    await pessoas.tia.entrar(pessoa.telefone, SENHA);
    const respostas = [];
    for (const corpo of fila) respostas.push(await mandar(corpo));
    expect(respostas.map((r) => [r.status, codigo(r)])).toEqual([[400, 'PRECO_SO_DO_DONO'], [201, 'ok'], [400, 'PRECO_SO_DO_DONO'], [201, 'ok']]);
    expect((await sql('select id from coletas')).map(({ id }) => id).sort()).toEqual([entrou, fila[1].id, fila[3].id].sort());
    expect([...(await valendo()).keys()]).toEqual([entrou]);
    expect((await chamar('tia', 'get', '/compras')).status).toBe(403);
    expect((await por([linha(entrou, 1, 4000)], 'tia')).status).toBe(403);
    const { status, text } = await chamar('tia', 'get', '/coleta');
    expect([status, text]).toEqual([200, expect.not.stringMatching(/pre[cç]o|centavos/i)]);
    // Desfazer no aparelho o que foi recusado também não grava nada.
    expect(codigo(await chamar('tia', 'post', `/coleta/lancamentos/${fila[0].id}/anular`, { motivo: 'Desfeito', pessoaId: ids.tia }))).not.toBe('ok');
    await mudarPapel('admin');
    await pessoas.tia.entrar(pessoa.telefone, SENHA);
    await certo(mandar(fila[0]), 201);
    expect((await valendo()).get(fila[0].id)).toEqual([3777, false]);
  } finally {
    await sql("update perfis set papel = 'admin' where id = $1", [ids.tia]);
    if ((await chamar('tia', 'get', '/compras')).status !== 200) await pessoas.tia.entrar(pessoa.telefone, SENHA);
  }
});

describe('6 a 8: a herança', () => {
  const abatidas = async () => {
    const porColeta = new Map();
    for (const l of await sql('select coleta_id, encomenda_id, quantidade::text as q from encomenda_coletas order by encomenda_id')) porColeta.set(l.coleta_id, [...(porColeta.get(l.coleta_id) ?? []), l]);
    return porColeta;
  };

  // A regra escrita de novo aqui: um preço só, de todas as que abateu. O preço de cada encomenda é o que o teste pôs.
  test.each([1, 2, 3, 4, 5, 6])('sorteio %i: 60 passos, e a cada um todos os preços conferem com a regra', async (semente) => {
    const { n, um } = sorteio(semente * 7919);
    const daEncomenda = new Map();
    const abertas = new Set();
    const vivos = new Map();
    const esperado = new Map();
    const quantos = { herdou: 0, naAnulacao: 0, semPorDiferenca: 0, atrasado: 0 };
    const regra = (partes) => {
      const precos = new Set(partes.map((p) => daEncomenda.get(p.encomenda_id) ?? null));
      return precos.size === 1 && !precos.has(null) ? [...precos][0] : null;
    };
    for (let passo = 0; passo < 60; passo += 1) {
      relogio.agora += 60_000;
      const deQuem = um(['João', 'João', 'Maria']);
      const produto = um([{ produtoUnidadeId: vinculos.Caixa }, { produtoUnidadeId: vinculos.Kg }]);
      const quantidade = 1 + n(12);
      const antes = await abatidas();
      const acao = um(['encomendar', 'encomendar', 'lançar', 'lançar', 'lançar', 'lançar', 'anular', 'anular', 'preço da encomenda', 'preço', 'cancelar']);
      let novo = null;
      if (acao === 'encomendar') {
        const preco = um([undefined, 0, 3800, 3800, 4000]);
        const id = await encomendar({ fornecedorId: fornecedores[deQuem], ...produto, quantidade, ...(preco !== undefined && { precoCentavos: preco }) });
        daEncomenda.set(id, preco ?? null);
        abertas.add(id);
      } else if (acao === 'lançar') {
        const doAdmin = n(5) === 0 ? um([0, 4500]) : undefined;
        const haSegundos = n(3) === 0 ? 60 * n(20) : 0;
        novo = await lancar({ fornecedorId: fornecedores[deQuem], ...produto, quantidade, haSegundos, ...(doAdmin !== undefined && { precoCentavos: doAdmin }) }, doAdmin === undefined ? 'ana' : 'admin');
        vivos.set(novo, true);
        if (doAdmin !== undefined) esperado.set(novo, [doAdmin, false]);
        quantos.atrasado += Number(haSegundos > 0);
      } else if (acao === 'anular' && vivos.size > 0) {
        const id = um([...vivos.keys()]);
        vivos.delete(id);
        await certo(anular(id));
      } else if (acao === 'preço da encomenda' && abertas.size > 0) {
        const id = um([...abertas]);
        const preco = um([3800, 4000, 4200]);
        if (codigo(await mudarEncomenda(id, preco, daEncomenda.get(id))) === 'ok') daEncomenda.set(id, preco);
      } else if (acao === 'preço' && vivos.size > 0) {
        const id = um([...vivos.keys()]);
        const [atual] = esperado.get(id) ?? [null];
        const preco = um([3800, 5000]);
        await certo(por([linha(id, preco, atual)]));
        if (atual !== preco) esperado.set(id, [preco, false]);
      } else if (acao === 'cancelar' && abertas.size > 0) {
        const id = um([...abertas]);
        abertas.delete(id);
        await cancelar(id);
      }
      const depois = await abatidas();
      for (const [coleta, partes] of depois) {
        if (JSON.stringify(partes) === JSON.stringify(antes.get(coleta)) || esperado.has(coleta)) continue;
        const preco = regra(partes);
        if (preco === null) quantos.semPorDiferenca += Number(partes.length > 1);
        else {
          esperado.set(coleta, [preco, true]);
          quantos[coleta === novo ? 'herdou' : 'naAnulacao'] += 1;
        }
      }
      expect([passo, acao, [...(await valendo())].sort()]).toEqual([passo, acao, [...esperado].sort()]);
    }
    const { semPreco } = await ver();
    expect(semPreco).toBe([...vivos.keys()].filter((id) => !esperado.has(id)).length);
    expect(quantos.herdou).toBeGreaterThan(0);
  }, 60_000);

  test('uma anulação só passa a sobra a dois lançamentos: cada um herda, de quem pôs o preço na encomenda', async () => {
    const id = await encomendar({ quantidade: 10 });
    await certo(chamar('tia', 'post', `/encomendas/${id}/preco`, { precoCentavos: 3800 }));
    const primeiro = await lancar({ quantidade: 10 });
    const [umaSobra, outra, longe] = [await lancar({ quantidade: 4 }), await lancar({ quantidade: 6 }), await lancar({ quantidade: 9 })];
    await certo(anular(primeiro, 'ana'));
    expect(Object.fromEntries(await valendo())).toEqual({ [primeiro]: [3800, true], [umaSobra]: [3800, true], [outra]: [3800, true] });
    expect(new Set((await sql('select definido_por from coleta_precos')).map((l) => l.definido_por))).toEqual(new Set([ids.tia]));
    expect(todosDe(await ver()).map((l) => l.id)).toEqual([longe]);
  });

  test('atrasado que cabe na cancelada e em uma aberta de outro preço fica sem preço; escrito à mão também herda', async () => {
    const cancelada = await encomendar({ quantidade: 4, precoCentavos: 3800 });
    await encomendar({ quantidade: 10, precoCentavos: 4000 });
    const naquelaHora = relogio.agora;
    relogio.agora += 3_600_000;
    await certo(cancelar(cancelada));
    relogio.agora += 3_600_000;
    const atrasado = doLancamento('ana', { quantidade: 6, haSegundos: (relogio.agora - naquelaHora) / 1000 });
    await certo(chamar('ana', 'post', '/coleta/lancamentos', atrasado), 201);
    expect((await sql('select 1 from encomenda_coletas'))).toHaveLength(2);
    expect((await valendo()).size).toBe(0);

    const mao = { produtoUnidadeId: undefined, unidadeId: unidades.Kg };
    await encomendar({ ...mao, nome: 'Jiló da serra', quantidade: 2, precoCentavos: 250 });
    const escrito = await lancar({ ...mao, nome: ' jilo DA serra ', quantidade: 2.5 });
    expect((await valendo()).get(escrito)).toEqual([250, true]);
    expect(todosDe(await ver(HOJE)).find((l) => l.id === escrito)).toMatchObject({ totalCentavos: 625, daEncomenda: true });
  });
});

describe('2, 4, 5 e 7: ao mesmo tempo', () => {
  test('trocar o preço da encomenda enquanto o lançamento chega: herda o de antes ou o de depois, e os dois valem', async () => {
    const vistos = new Set();
    for (let i = 0; i < 40; i += 1) {
      const id = await encomendar({ quantidade: 10, ...(i % 2 && { precoCentavos: 3800 }), fornecedorId: fornecedores.Maria });
      relogio.agora += 1000;
      const corpo = doLancamento('ana', { fornecedorId: fornecedores.Maria });
      // Um pouco antes, um pouco depois: as duas ordens precisam acontecer.
      const trocar = async () => {
        await new Promise((resolve) => setTimeout(resolve, i % 10));
        return mudarEncomenda(id, 4200, i % 2 ? 3800 : undefined);
      };
      const [troca, chegada] = await Promise.all([trocar(), chamar('ana', 'post', '/coleta/lancamentos', corpo)]);
      // Se ele chegou antes, a encomenda está completa, e trocar pode ser recusado.
      expect([troca.status < 500, chegada.status]).toEqual([true, 201]);
      const [preco, herdado] = (await valendo()).get(corpo.id) ?? [null, null];
      expect([[4200, true], i % 2 ? [3800, true] : [null, null]]).toContainEqual([preco, herdado]);
      vistos.add(preco);
    }
    expect(vistos.size).toBeGreaterThan(1);
  }, 60_000);

  test('cancelar a encomenda enquanto o lançamento chega: abateu e herdou, ou nenhum dos dois', async () => {
    for (let i = 0; i < 40; i += 1) {
      const id = await encomendar({ precoCentavos: 3800 });
      relogio.agora += 1000;
      const corpo = doLancamento('ana', { quantidade: 4 });
      const [cancelou, chegada] = await Promise.all([cancelar(id), chamar('ana', 'post', '/coleta/lancamentos', corpo)]);
      expect([cancelou.status, chegada.status]).toEqual([200, 201]);
      const abateu = (await sql('select 1 from encomenda_coletas where coleta_id = $1', [corpo.id])).length;
      expect((await valendo()).get(corpo.id)).toEqual(abateu ? [3800, true] : undefined);
    }
  }, 60_000);

  test('o mesmo lançamento de dois envios com preços diferentes: um só, e nunca muda depois', async () => {
    for (let i = 0; i < 20; i += 1) {
      const corpo = doLancamento('admin');
      const respostas = await Promise.all([4000, 4500, 4000, 4500].map((precoCentavos) => chamar('admin', 'post', '/coleta/lancamentos', { ...corpo, precoCentavos })));
      expect(respostas.map((r) => r.status).sort()).toEqual([200, 200, 200, 201]);
      const gravou = [4000, 4500, 4000, 4500][respostas.findIndex((r) => r.status === 201)];
      expect(await sql('select (preco_unitario * 100)::int as p from coleta_precos where coleta_id = $1', [corpo.id])).toEqual([{ p: gravou }]);
    }
  });

  test('anular dez vezes juntas, e dois anulados juntos: a sobra herda uma vez só', async () => {
    for (let i = 0; i < 15; i += 1) {
      await sql('truncate coletas, encomendas cascade');
      await encomendar({ quantidade: 10, precoCentavos: 3800 });
      const [a, b, sobra] = [await lancar({ quantidade: 5 }), await lancar({ quantidade: 5 }), await lancar({ quantidade: 10 })];
      const respostas = await Promise.all([a, b, a, b, a, b, a, b].map((id) => anular(id)));
      expect(respostas.map((r) => r.status)).toEqual(Array(8).fill(200));
      expect(await sql('select (preco_unitario * 100)::int as p, da_encomenda as h from coleta_precos where coleta_id = $1', [sobra])).toEqual([{ p: 3800, h: true }]);
      expect((await sql('select sum(quantidade)::int as q from encomenda_coletas where coleta_id = $1', [sobra]))[0].q).toBe(10);
    }
  }, 60_000);

  test('tudo junto, 40 rodadas: sem impasse nem erro do servidor, um preço valendo em cada, e o guardado em sequência', async () => {
    const { n, um } = sorteio(20261230);
    const ESPERADOS = new Set(['ok', 'PRECO_JA_MUDOU', 'LANCAMENTO_ANULADO', 'ENCOMENDA_COMPLETA', 'ENCOMENDA_CANCELADA']);
    const lancados = [];
    const codigos = {};
    for (let rodada = 0; rodada < 40; rodada += 1) {
      const encomenda = await encomendar({ quantidade: 5 + n(20), ...(n(4) > 0 && { precoCentavos: um([3800, 4000]) }) });
      lancados.push(await lancar({ quantidade: 1 + n(12) }));
      relogio.agora += 1000;
      const lote = [...new Set(Array.from({ length: 6 }, () => um(lancados)))];
      const atuais = await valendo();
      const precos = (valor) => lote.map((id) => linha(id, valor, atuais.get(id)?.[0]));
      const respostas = await Promise.all([
        por(precos(1000 + rodada)), por(precos(5000 + rodada).reverse(), 'tia'), anular(um(lote)), anular(um(lancados), 'tia'),
        enviar('ana', { quantidade: 1 + n(9) }), enviar('caio', { quantidade: 1 + n(9) }), enviar('admin', { precoCentavos: 4100 }), mudarEncomenda(encomenda, 4300), n(3) ? ver(HOJE).then(() => ({ body: {} })) : cancelar(encomenda),
      ]);
      for (const r of respostas) codigos[codigo(r)] = (codigos[codigo(r)] ?? 0) + 1;
    }
    expect(Object.keys(codigos).filter((c) => !ESPERADOS.has(c))).toEqual([]);
    expect(codigos.PRECO_JA_MUDOU).toBeGreaterThan(0);
    expect(await sql('select coleta_id from coleta_precos group by 1 having count(*) filter (where trocado_em is null) <> 1')).toEqual([]);
    // Cada preço começa quando o anterior foi trocado, e o herdado só pode ser o primeiro.
    const fora = await sql(
      `select * from (select da_encomenda, definido_em, lag(id) over w as antes, lag(trocado_em) over w as trocado from coleta_precos window w as (partition by coleta_id order by definido_em, trocado_em nulls last)) x
       where antes is not null and (da_encomenda or trocado is distinct from definido_em)`
    );
    expect(fora).toEqual([]);
    expect(await sql('select 1 from coleta_precos p where da_encomenda and not exists (select 1 from encomenda_coletas x join encomenda_precos y on y.encomenda_id = x.encomenda_id where x.coleta_id = p.coleta_id and y.preco_unitario = p.preco_unitario)')).toEqual([]);
    // Nenhuma troca depois da anulação.
    expect(await sql('select 1 from coleta_precos p join coletas k on k.id = p.coleta_id where not p.da_encomenda and p.definido_em > k.anulado_em')).toEqual([]);
  }, 90_000);
});

describe('9 e 10: as contas', () => {
  const inserir = (linhas) =>
    sql(
      `insert into coletas (id, produto_unidade_id, nome, unidade, quantidade, fornecedor_id, lancado_por, lancado_em, anulado_em, anulado_por, motivo_anulacao)
       select x.id, $1, 'Tomate', 'Kg', x.quantidade, x.fornecedor, $2, x.em, case when x.anulado then x.em end, case when x.anulado then $2::uuid end, case when x.anulado then 'Errado' end
       from jsonb_to_recordset($3) as x(id uuid, quantidade numeric, fornecedor uuid, em timestamptz, anulado boolean)`,
      [vinculos.Kg, ids.ana, JSON.stringify(linhas)]
    );

  test('300 lançamentos sorteados: total de cada um, do fornecedor e do banco iguais a uma conta em inteiros', async () => {
    const { n, um } = sorteio(42);
    const linhas = Array.from({ length: 300 }, (_, i) => {
      const milesimos = um([335, 1005, 1 + n(99_999_999), 5 * (1 + 2 * n(999)), 1 + n(5000)]);
      return { id: randomUUID(), milesimos, quantidade: (milesimos / 1000).toFixed(3), de: um(['João', 'Maria', 'Álvaro']), em: new Date(INICIO - n(3600) * 1000).toISOString(), anulado: i % 11 === 0, preco: i % 7 === 0 ? null : um([0, 1, 50, 100, 150, 9_999_999, n(10_000_000)]) };
    });
    await inserir(linhas.map((l) => ({ ...l, fornecedor: fornecedores[l.de] })));
    const comPreco = linhas.filter((l) => l.preco !== null && !l.anulado);
    for (let i = 0; i < comPreco.length; i += 200) await certo(por(comPreco.slice(i, i + 200).map((l) => linha(l.id, l.preco))));
    // Meio centavo sobe, em inteiros: nada de número quebrado.
    const conta = (l) => (BigInt(l.milesimos) * BigInt(l.preco) + 500n) / 1000n;
    const { fornecedores: vistos, semPreco } = await ver(HOJE);
    const porId = new Map(todosDe({ fornecedores: vistos }).map((l) => [l.id, l]));
    expect(porId.size).toBe(linhas.filter((l) => !l.anulado).length);
    for (const l of linhas.filter((um) => !um.anulado)) expect([l.quantidade, l.preco, porId.get(l.id).totalCentavos]).toEqual([l.quantidade, l.preco, l.preco === null ? null : Number(conta(l))]);
    const somas = Object.fromEntries(['Álvaro', 'João', 'Maria'].map((nome) => [nome, String(comPreco.filter((l) => l.de === nome).reduce((s, l) => s + conta(l), 0n))]));
    expect(Object.fromEntries(vistos.map((f) => [f.nome, String(f.totalCentavos)]))).toEqual(somas);
    expect(vistos.map((f) => f.nome)).toEqual(['Álvaro', 'João', 'Maria']);
    const doBanco = await sql(
      `select f.nome, sum(div(k.quantidade * 1000 * p.preco_unitario * 100 + 500, 1000))::text as total
       from coletas k join fornecedores f on f.id = k.fornecedor_id join coleta_precos p on p.coleta_id = k.id and p.trocado_em is null where k.anulado_em is null group by 1`
    );
    expect(Object.fromEntries(doBanco.map((l) => [l.nome, l.total.split('.')[0]]))).toEqual(somas);
    expect(semPreco).toBe(linhas.filter((l) => l.preco === null && !l.anulado).length);
  }, 30_000);

  test('os 200 mais novos, com empate de hora: 200 cabem, 201 não, sempre os mesmos, em ordem, e o resto entra depois de salvar', async () => {
    const empatados = Array.from({ length: 199 }, () => randomUUID()).sort();
    const [novo, velho] = [randomUUID(), randomUUID()];
    const em = new Date(INICIO - 60_000).toISOString();
    const um = (id, quando = em, dados = {}) => ({ id, quantidade: 1, fornecedor: fornecedores.João, em: quando, anulado: false, ...dados });
    await inserir([...empatados.map((id) => um(id)), um(novo, new Date(INICIO).toISOString()), um(randomUUID(), em, { anulado: true })]);
    const vistos = async () => {
      const r = await ver();
      return [r.semPreco, r.temMais, todosDe(r).map((l) => l.id)];
    };
    expect(await vistos()).toEqual([200, false, [...empatados, novo]]);
    // Um a mais, de outro dia: é ele que fica de fora, e a conta fala de todos.
    await inserir([um(velho, '2026-12-20T12:00:00Z')]);
    expect(await vistos()).toEqual([201, true, [...empatados, novo]]);
    expect(await ver(HOJE)).toMatchObject({ semPreco: 201, temMais: false });
    expect(todosDe(await ver('2026-12-20')).map((l) => l.id)).toEqual([velho]);
    expect(await ver('2026-12-01')).toMatchObject({ semPreco: 201, temMais: false, fornecedores: [] });
    // Mais três na mesma hora: dos empatados, os de menor `id`. Chamar de novo traz os mesmos.
    const mais = [...empatados, ...Array.from({ length: 3 }, () => randomUUID())].sort();
    await inserir(mais.filter((id) => !empatados.includes(id)).map((id) => um(id)));
    const esperado = [204, true, [...mais.slice(0, 199), novo]];
    for (let i = 0; i < 3; i += 1) expect(await vistos()).toEqual(esperado);
    // Todos os que apareceram, em um envio só.
    expect(await certo(por(esperado[2].map((id) => linha(id, 100))))).toEqual({ precosSalvos: 200 });
    expect(await vistos()).toEqual([4, false, [velho, ...mais.slice(199)]]);
    expect(await ver(HOJE)).toMatchObject({ semPreco: 4, temMais: false, fornecedores: [{ totalCentavos: 20_000, semPreco: 3 }] });
  }, 30_000);
});
