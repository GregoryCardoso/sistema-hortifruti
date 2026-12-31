// Critérios 7, 8 e 14 a 20 da fatia 0.2, e 6 e 26 da 0.4: quem lê o quê, linha a linha, direto no banco.
const { criarBanco } = require('./bancoTemporario');
const { REGRAS, PROIBIDAS, DIAS, STATUS, chaveDe, criarCenario, deveVer } = require('./cenario');
const { escrever, lerComo } = require('../src/config/transacao');
const v003 = require('../src/config/migrations/v003_seguranca');
const v004 = require('../src/config/migrations/v004_cliente_desativado');

let banco;
let pool;
let cenario;
beforeAll(async () => {
  banco = await criarBanco();
  pool = banco.pool;
  cenario = await escrever(pool, criarCenario);
});
afterAll(() => banco?.apagar());

const TABELAS = Object.keys(REGRAS);
// Não têm RLS próprio nem aceitam escrita: valem as regras das tabelas que elas leem.
const VISOES = ['notas_resumo', 'pagamentos_resumo', 'fornecedores_resumo'];
const LER_TUDO = TABELAS.map((t) => `select '${t}' as tabela, ${chaveDe(t)}::text as chave from ${t}`).join(' union all ');

// Como `lerComo`, mas também sem usuário, que `lerComo` recusa.
async function lerSemUsuario(id, fn) {
  const db = await pool.connect();
  try {
    await db.query('begin read only');
    await db.query('set local role app_leitura');
    if (id !== null) await db.query("select set_config('app.usuario_id', $1, true)", [id]);
    return await fn(db);
  } finally {
    await db.query('rollback');
    db.release();
  }
}
const ler = ({ id }, fn) => (id ? lerComo(pool, id, fn) : lerSemUsuario(id, fn));

// Lê dentro da transação de `db`, para testar políticas trocadas que serão desfeitas.
const lerNaTransacao = (db) => async ({ id }, fn) => {
  await db.query('savepoint leitura');
  try {
    await db.query('set local role app_leitura');
    await db.query("select set_config('app.usuario_id', $1, true)", [id ?? '']);
    return await fn(db);
  } finally {
    await db.query('rollback to savepoint leitura');
  }
};

// Compara o que cada pessoa lê com o que deveria ler. Devolve as diferenças, para a falha dizer quem viu o quê.
async function conferirLeituras(leitor, viewers = cenario.viewers) {
  const erros = [];
  for (const viewer of viewers) {
    const { rows } = await leitor(viewer, (db) => db.query(LER_TUDO));
    const lidas = Object.fromEntries(TABELAS.map((t) => [t, []]));
    for (const { tabela, chave } of rows) lidas[tabela].push(chave);
    for (const tabela of TABELAS) {
      const vistas = new Set(lidas[tabela]);
      if (vistas.size !== lidas[tabela].length) erros.push(`${viewer.nome} leu linha repetida em ${tabela}`);
      const conhecidas = new Set();
      for (const linha of cenario.linhas[tabela]) {
        conhecidas.add(linha.chave);
        const deve = deveVer(viewer, tabela, linha);
        if (deve !== vistas.has(linha.chave)) erros.push(`${viewer.nome} ${deve ? 'não leu' : 'LEU'} ${tabela} ${linha.nome}`);
      }
      for (const chave of vistas) if (!conhecidas.has(chave)) erros.push(`${viewer.nome} LEU linha desconhecida em ${tabela}`);
    }
  }
  return erros;
}

// Falha quando surge tabela, visão, sequência ou função sem proteção, ou que estes testes não cobrem.
async function conferirEstrutura(db) {
  const erros = [];
  const { rows: relacoes } = await db.query(`
    select c.relname as nome, c.relkind as tipo, c.relrowsecurity as rls,
           coalesce('security_invoker=true' = any(c.reloptions), false) as invoker,
           (select count(*)::int from pg_policy p where p.polrelid = c.oid) as politicas,
           has_table_privilege('app_leitura', c.oid, 'select') as le,
           has_any_column_privilege('app_leitura', c.oid, 'select') as le_coluna,
           has_table_privilege('app_leitura', c.oid, 'insert, update, delete, truncate, references, trigger, maintain')
             or has_any_column_privilege('app_leitura', c.oid, 'insert, update, references') as escreve
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
    order by 1`);
  for (const r of relacoes) {
    const proibida = PROIBIDAS.includes(r.nome);
    if (!proibida && !TABELAS.includes(r.nome)) erros.push(`${r.nome} não está coberta em cenario.js`);
    if (r.tipo === 'v' ? !r.invoker : !r.rls) erros.push(`${r.nome} sem RLS`);
    if (r.tipo !== 'v' && !proibida && r.politicas === 0) erros.push(`${r.nome} sem política`);
    if (proibida && (r.le || r.le_coluna || r.politicas > 0)) erros.push(`${r.nome} não pode ser lida`);
    if (!proibida && !r.le) erros.push(`${r.nome} sem grant de leitura`);
    if (r.escreve) erros.push(`app_leitura escreve em ${r.nome}`);
  }
  for (const nome of [...TABELAS, ...PROIBIDAS]) if (!relacoes.some((r) => r.nome === nome)) erros.push(`${nome} não existe`);

  const { rows: sequencias } = await db.query(`
    select c.relname as nome from pg_class c
    where c.relnamespace = 'public'::regnamespace
      and case when c.relkind = 'S' then has_sequence_privilege('app_leitura', c.oid, 'usage, update') else false end`);
  // "Está logado" e "não é cliente" abririam a tabela ao próximo papel: a política nomeia quem lê. A de perfis vem junto do próprio id.
  const { rows: politicas } = await db.query(`
    select tablename as nome from pg_policies
    where schemaname = 'public' and tablename <> 'perfis' and qual ~* 'meu_papel\\(\\)[^)]*\\)*\\s*(is not null|<>|is distinct)' order by 1`);
  for (const { nome } of politicas) erros.push(`${nome} não nomeia os papéis que leem`);

  for (const { nome } of sequencias) erros.push(`app_leitura usa a sequência ${nome}`);

  const { rows: funcoes } = await db.query(`
    select p.proname as nome, p.prosecdef as definer, p.proconfig as config,
           exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   where a.grantee = 0 and a.privilege_type = 'EXECUTE') as publica
    from pg_proc p where p.pronamespace = 'public'::regnamespace order by 1`);
  for (const f of funcoes) {
    if (f.publica) erros.push(`função ${f.nome} executável por public`);
    if (!f.config?.some((c) => c.startsWith('search_path='))) erros.push(`função ${f.nome} sem search_path fixo`);
    if (f.definer && !['e_da_equipe', 'encomendas_a_buscar', 'saldos_a_receber', 'fornecedores_da_coleta', 'meu_cliente', 'meu_fornecedor', 'meu_papel', 'meus_recebimentos', 'minha_conta', 'minhas_entregas'].includes(f.nome)) erros.push(`função ${f.nome} é security definer`);
  }
  return erros;
}

test('7 e 8: toda tabela tem RLS, app_leitura só lê, e nenhuma função é de public', async () => {
  expect(await conferirEstrutura(pool)).toEqual([]);
});

test('o cenário tem dados em todas as tabelas, também nas proibidas', async () => {
  for (const tabela of [...TABELAS, ...PROIBIDAS]) {
    const { rows } = await pool.query(`select count(*)::int as n from ${tabela}`);
    expect([tabela, rows[0].n > 0]).toEqual([tabela, true]);
    if (tabela in REGRAS) expect([tabela, rows[0].n]).toEqual([tabela, cenario.linhas[tabela].length]);
  }
});

test('14 a 20: cada pessoa lê exatamente as linhas que pode, em todas as tabelas', async () => {
  expect(cenario.viewers).toHaveLength(19);
  expect(await conferirLeituras(ler)).toEqual([]);
});

test('14: cliente A não acha dado dos outros clientes nem procurando pelo id', async () => {
  const { clienteA } = cenario.viewer;
  const comDono = TABELAS.filter((t) => cenario.linhas[t].some((l) => l.dono === 'B') && cenario.linhas[t].some((l) => l.dono === 'C'));
  expect(comDono.sort()).toEqual([
    'clientes', 'coletas', 'enderecos', 'nota_edicoes', 'nota_fotos', 'nota_historico', 'notas', 'notas_resumo',
    'pagamento_notas', 'pagamentos', 'pagamentos_resumo', 'pedido_itens', 'pedido_versoes', 'pedidos', 'precos',
  ]);
  for (const tabela of comDono) {
    const ids = cenario.linhas[tabela].filter((l) => l.dono && l.dono !== 'A').map((l) => l.chave);
    const { rowCount } = await ler(clienteA, (db) => db.query(`select 1 from ${tabela} where id = any($1::uuid[])`, [ids]));
    expect([tabela, rowCount]).toEqual([tabela, 0]);
  }
});

test('15: funcionário vê cada status só nos dias certos', async () => {
  const { rows } = await ler(cenario.viewer.funcionario1, (db) =>
    db.query('select distinct status, data_entrega - $1::date as dia from notas_resumo order by 1, 2', [cenario.hoje])
  );
  const vistos = Object.fromEntries(STATUS.map((s) => [s, rows.filter((r) => r.status === s).map((r) => r.dia)]));
  expect(vistos).toEqual({
    aberta: [0, 1],
    confirmada: [-2, -1, 0, 1],
    em_rota: [-2, -1, 0, 1],
    entregue: [0, 1],
    cancelada: [0, 1],
  });
});

test('1.13a, 4: a pessoa do fornecedor lê só o próprio perfil, e a do cadastro desativado e a desativada, nada', async () => {
  const lidas = {};
  for (const viewer of cenario.viewers.filter(({ papel }) => papel === 'fornecedor')) {
    lidas[viewer.nome] = (await ler(viewer, (db) => db.query(LER_TUDO))).rows.map(({ tabela, chave }) => [tabela, chave === viewer.id]);
  }
  expect(lidas).toEqual({
    fornecedorA: [['perfis', true]], fornecedorB: [['perfis', true]], 'fornecedorA-segunda-pessoa': [['perfis', true]], 'fornecedor-desativado': [], 'fornecedor-inativo': [],
  });
});

test('1.13a: as funções da equipe não entregam nada ao fornecedor, e ele não conta como equipe', async () => {
  const FUNCOES = ['fornecedores_da_coleta()', 'encomendas_a_buscar()', 'saldos_a_receber()', "resumo_financeiro('2000-01-01', '2100-01-01')"];
  const { rows: existentes } = await pool.query("select proname from pg_proc p where pronamespace = 'public'::regnamespace and has_function_privilege('app_leitura', p.oid, 'execute') order by 1");
  // Função nova precisa entrar aqui.
  expect(existentes.map(({ proname }) => proname)).toEqual([
    'e_da_equipe', 'encomendas_a_buscar', 'fornecedores_da_coleta', 'meu_cliente', 'meu_fornecedor', 'meu_papel', 'meus_recebimentos', 'minha_conta', 'minhas_entregas',
    'resumo_financeiro', 'saldos_a_receber', 'usuario_atual',
  ]);
  const linhas = (viewer) => Promise.all(FUNCOES.map(async (funcao) => (await ler(viewer, (db) => db.query(`select 1 from ${funcao}`))).rowCount));
  for (const n of await linhas(cenario.viewer.admin)) expect(n).toBeGreaterThan(0);
  const doFornecedor = cenario.viewers.filter(({ papel }) => papel === 'fornecedor');
  for (const viewer of doFornecedor) {
    expect([viewer.nome, await linhas(viewer)]).toEqual([viewer.nome, [0, 0, 0, 0]]);
    const { rows } = await ler(viewer, (db) => db.query('select meu_papel()::text as papel, meu_cliente() as cliente'));
    const entra = viewer.ativo && viewer.fornecedor !== 'C';
    expect([viewer.nome, rows]).toEqual([viewer.nome, [{ papel: entra ? 'fornecedor' : null, cliente: null }]]);
  }
  const { rows } = await pool.query('select papel::text, bool_and(e_da_equipe(id)) as todos, bool_or(e_da_equipe(id)) as algum from perfis group by papel order by papel::text');
  expect(rows).toEqual([
    { papel: 'admin', todos: true, algum: true }, { papel: 'cliente', todos: false, algum: false },
    { papel: 'fornecedor', todos: false, algum: false }, { papel: 'funcionario', todos: true, algum: true },
  ]);
});

// Quem deve ler cada linha das funções do fornecedor. As linhas são conferidas pelo id, no banco, com o papel dono.
async function conferirFuncoesDoFornecedor(leitor, db, viewers = cenario.viewers) {
  const erros = [];
  const { rows: donos } = await db.query(`
    select k.id, f.nome from coletas k join fornecedores f on f.id = k.fornecedor_id
    union all select g.id, f.nome from pagamentos_fornecedor g join fornecedores f on f.id = g.fornecedor_id`);
  const donoDe = new Map(donos.map(({ id, nome }) => [id, nome]));
  for (const viewer of viewers) {
    const esperado = viewer.papel === 'fornecedor' && viewer.ativo && viewer.fornecedor !== 'C' ? `Fornecedor ${viewer.fornecedor}` : null;
    const lido = await leitor(viewer, async (c) => ({
      meu: (await c.query('select f as id from meu_fornecedor() f')).rows[0].id,
      conta: (await c.query('select nome from minha_conta()')).rows.map(({ nome }) => nome),
      entregas: (await c.query('select id from minhas_entregas()')).rows.map(({ id }) => id),
      recebimentos: (await c.query('select id from meus_recebimentos()')).rows.map(({ id }) => id),
    }));
    if ((lido.meu !== null) !== (esperado !== null)) erros.push(`${viewer.nome}: meu_fornecedor()`);
    if (lido.conta.join() !== (esperado ?? '')) erros.push(`${viewer.nome} LEU minha_conta() de ${lido.conta.join()}`);
    for (const [funcao, ids, quantas] of [['minhas_entregas', lido.entregas, 9], ['meus_recebimentos', lido.recebimentos, 2]]) {
      if (ids.some((id) => donoDe.get(id) !== esperado)) erros.push(`${viewer.nome} LEU ${funcao}() de outro`);
      if (esperado && ids.length !== quantas) erros.push(`${viewer.nome} não leu tudo de ${funcao}()`);
    }
  }
  return erros;
}

test('1.13b, 5: nas funções dele, cada fornecedor ativo recebe só o próprio, e todos os outros, nada', async () => {
  expect(await conferirFuncoesDoFornecedor(ler, pool)).toEqual([]);
  // Só o que ele pode saber. Coluna nova precisa ser decidida aqui.
  const { rows } = await pool.query(`
    select p.proname as nome, pg_get_function_arguments(p.oid) as entrada, pg_get_function_result(p.oid) as saida from pg_proc p
    where p.proname in ('meu_fornecedor', 'minha_conta', 'minhas_entregas', 'meus_recebimentos') order by 1`);
  expect(rows).toEqual([
    { nome: 'meu_fornecedor', entrada: '', saida: 'uuid' },
    { nome: 'meus_recebimentos', entrada: '', saida: 'TABLE(id uuid, pago_em date, valor numeric, metodo metodo_ao_fornecedor, estornado boolean)' },
    { nome: 'minha_conta', entrada: '', saida: 'TABLE(nome text, comprado numeric, pago numeric, falta_pagar numeric, sem_preco bigint)' },
    { nome: 'minhas_entregas', entrada: '', saida: 'TABLE(id uuid, lancado_em timestamp with time zone, nome text, unidade text, conteudo text, quantidade numeric, preco numeric, total numeric, anulada boolean)' },
  ]);
});

test('RN65: desativar o fornecedor corta só as pessoas dele na consulta seguinte, e reativar devolve', async () => {
  const quantas = () => Promise.all(['fornecedorA', 'fornecedorA-segunda-pessoa', 'fornecedorB', 'fornecedor-desativado', 'clienteA', 'funcionario1'].map(async (quem) =>
    (await ler(cenario.viewer[quem], (db) => db.query(LER_TUDO))).rowCount));
  const antes = await quantas();
  expect(antes.slice(0, 4)).toEqual([1, 1, 1, 0]);
  const ligar = (nome, ativo) => pool.query('update fornecedores set ativo = $2 where nome = $1', [`Fornecedor ${nome}`, ativo]);
  try {
    await ligar('A', false);
    await ligar('C', true);
    expect(await quantas()).toEqual([0, 0, 1, 1, ...antes.slice(4)]);
  } finally {
    await ligar('A', true);
    await ligar('C', false);
  }
  expect(await quantas()).toEqual(antes);
});

test('16: todos que veem a nota veem o mesmo total, pago e saldo, e o funcionário não lê o pagamento do outro', async () => {
  for (const nome of ['admin', 'funcionario1', 'funcionario2', 'clienteA', 'clienteB']) {
    const { rows } = await ler(cenario.viewer[nome], (db) => db.query('select status, total, pago, saldo, pendencias, situacao_pagamento as s from notas_resumo'));
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect({ nome, ...r }).toEqual({
        nome, status: r.status, total: '100.00', pago: '50.00', saldo: '50.00', pendencias: '0', s: r.status === 'cancelada' ? null : 'parcial',
      });
    }
  }
  const { rows } = await ler(cenario.viewer.funcionario1, (db) => db.query('select distinct recebido_por from pagamentos'));
  expect(rows).toEqual([{ recebido_por: cenario.viewer.funcionario1.id }]);
});

test('17 e 19: resumo_financeiro só devolve linha para admin ativo', async () => {
  const linhas = {};
  for (const viewer of cenario.viewers) {
    linhas[viewer.nome] = (await ler(viewer, (db) => db.query("select * from resumo_financeiro('2000-01-01', '2100-01-01')"))).rowCount;
  }
  const comLinha = Object.keys(linhas).filter((nome) => linhas[nome] !== 0);
  expect(comLinha).toEqual(['admin', 'socio']);
});

test('7: ninguém lê as tabelas proibidas por app_leitura, nem o admin', async () => {
  for (const viewer of cenario.viewers) {
    for (const tabela of PROIBIDAS) {
      await expect(ler(viewer, (db) => db.query(`select 1 from ${tabela}`))).rejects.toMatchObject({ code: '42501' });
    }
  }
});

test('7: app_leitura não escreve nem fora do modo somente leitura', async () => {
  const db = await pool.connect();
  try {
    for (const tabela of [...TABELAS.filter((t) => !VISOES.includes(t)), ...PROIBIDAS]) {
      const chave = chaveDe(tabela);
      for (const sql of [`insert into ${tabela} default values`, `update ${tabela} set ${chave} = ${chave}`, `delete from ${tabela}`, `truncate ${tabela}`]) {
        await db.query('begin');
        await db.query('set local role app_leitura');
        await db.query("select set_config('app.usuario_id', $1, true)", [cenario.viewer.admin.id]);
        await expect(db.query(sql)).rejects.toMatchObject({ code: '42501' });
        await db.query('rollback');
      }
    }
  } finally {
    await db.query('rollback');
    db.release();
  }
});

test('19: ao ser desativada, a pessoa para de ler na consulta seguinte', async () => {
  const { funcionario2 } = cenario.viewer;
  const contar = async () => (await lerComo(pool, funcionario2.id, (db) => db.query(LER_TUDO))).rowCount;
  expect(await contar()).toBeGreaterThan(0);
  await pool.query('update perfis set ativo = false where id = $1', [funcionario2.id]);
  try {
    expect(await contar()).toBe(0);
  } finally {
    await pool.query('update perfis set ativo = true where id = $1', [funcionario2.id]);
  }
});

// RN52, sobre todas as tabelas. O caminho pela API está em convites.qa.test.js.
describe('0.4, 6: cliente desativado com pessoa ativa', () => {
  const nome = 'cliente-desativado';
  const lidas = async (tabela) => (await ler(cenario.viewer[nome], (db) => db.query(`select 1 from ${tabela}`))).rowCount;

  test('não lê nenhuma linha de nenhuma tabela, nem o próprio perfil, e o admin continua vendo tudo dele', async () => {
    for (const tabela of TABELAS) expect([tabela, await lidas(tabela)]).toEqual([tabela, 0]);
    const doC = (tabela) => cenario.linhas[tabela].filter((l) => l.dono === 'C').map((l) => l.chave);
    for (const tabela of ['clientes', 'notas', 'pedidos', 'pagamentos', 'pagamento_notas']) {
      expect(doC(tabela).length).toBeGreaterThan(0);
      const { rowCount } = await ler(cenario.viewer.admin, (db) => db.query(`select 1 from ${tabela} where id = any($1::uuid[])`, [doC(tabela)]));
      expect([tabela, rowCount]).toEqual([tabela, doC(tabela).length]);
    }
    const { rows } = await ler(cenario.viewer.admin, (db) => db.query('select distinct saldo from notas_resumo where id = any($1::uuid[])', [doC('notas')]));
    expect(rows).toEqual([{ saldo: '50.00' }]);
  });

  test('desativar para a leitura na consulta seguinte, só desse cliente, e reativar devolve', async () => {
    const quantas = () => Promise.all(['clienteA', 'clienteA-segundo-usuario', 'clienteB', nome, 'funcionario1'].map(async (quem) =>
      (await ler(cenario.viewer[quem], (db) => db.query(LER_TUDO))).rowCount));
    const antes = await quantas();
    const ligar = (cliente, ativo) => pool.query('update clientes set ativo = $2 where nome = $1', [cliente, ativo]);
    try {
      await ligar('A', false);
      await ligar('C', true);
      // A e C têm os mesmos dados, menos a segunda e a terceira pessoa de A, que ninguém dele lê.
      expect(await quantas()).toEqual([0, 0, antes[2], antes[0], antes[4]]);
    } finally {
      await ligar('A', true);
      await ligar('C', false);
    }
    expect(await quantas()).toEqual(antes);
  });
});

// Prova de que as conferências acima pegam erro: estraga o banco em uma transação, confere e desfaz.
describe('as conferências falham quando a proteção é estragada', () => {
  async function estragando(sql, fn) {
    const db = await pool.connect();
    try {
      await db.query('begin');
      await db.query(sql);
      return await fn(db);
    } finally {
      await db.query('rollback');
      db.release();
    }
  }
  const trocar = (tabela, using) => `drop policy ler on ${tabela}; create policy ler on ${tabela} for select using (${using})`;
  const papel = '(select meu_papel())';
  const HOJE = "(now() at time zone 'America/Sao_Paulo')::date";

  test('sem estragar, a leitura na transação também não tem diferença', async () => {
    expect(await estragando('select 1', (db) => conferirLeituras(lerNaTransacao(db)))).toEqual([]);
  });

  test.each(TABELAS.filter((t) => !VISOES.includes(t)))('RLS desligado em %s', async (tabela) => {
    await estragando(`alter table ${tabela} disable row level security`, async (db) => {
      expect(await conferirEstrutura(db)).toEqual([`${tabela} sem RLS`]);
      expect(await conferirLeituras(lerNaTransacao(db), [cenario.viewer['nao-definido']])).toContainEqual(expect.stringMatching(`nao-definido LEU ${tabela} `));
    });
  });

  // Cada parte da v004 volta sozinha ao que era na v003.
  const funcaoAntiga = (nome) => new RegExp(`create function ${nome}\\(\\)[\\s\\S]*?\\$\\$[\\s\\S]*?\\$\\$;`).exec(v003.sql)[0].replace('create', 'create or replace');
  test.each([
    ['meu_papel()', () => funcaoAntiga('meu_papel'), ['configuracoes', 'perfis', 'precos', 'produto_unidades', 'produtos', 'unidades']],
    ['meu_cliente()', () => funcaoAntiga('meu_cliente'), [
      'clientes', 'enderecos', 'nota_edicoes', 'nota_fotos', 'nota_historico', 'notas', 'notas_resumo', 'pagamento_notas', 'pagamentos', 'pagamentos_resumo',
      'pedido_itens', 'pedido_versoes', 'pedidos',
    ]],
    ['a política de perfis', () => trocar('perfis', "(id = (select usuario_atual()) and ativo) or (select meu_papel()) = 'admin'"), ['perfis']],
  ])('sem a v004 em %s, o cliente desativado lê', async (_nome, sql, esperadas) => {
    const erros = await estragando(sql(), (db) => conferirLeituras(lerNaTransacao(db), cenario.viewers.filter(({ papel }) => papel !== 'fornecedor')));
    const tabelas = new Set(erros.map((erro) => /^cliente-desativado LEU (\w+) /.exec(erro)?.[1] ?? erro));
    expect([...tabelas].sort()).toEqual(esperadas);
  });

  test('sem a v023 em meu_papel(), a pessoa do fornecedor desativado volta a ler o próprio perfil', async () => {
    const [antiga] = /create or replace function meu_papel[\s\S]*?\$\$[\s\S]*?\$\$;/.exec(v004.sql);
    const erros = await estragando(antiga, (db) => conferirLeituras(lerNaTransacao(db)));
    expect(erros).toEqual([expect.stringMatching(/^fornecedor-desativado LEU perfis /)]);
  });

  test.each(['unidades', 'produtos', 'produto_unidades', 'configuracoes'])('%s de volta a "qualquer um logado"', async (tabela) => {
    await estragando(trocar(tabela, `${papel} is not null`), async (db) => {
      expect(await conferirEstrutura(db)).toEqual([`${tabela} não nomeia os papéis que leem`]);
      expect(await conferirLeituras(lerNaTransacao(db), [cenario.viewer.fornecedorA])).toContainEqual(expect.stringMatching(`^fornecedorA LEU ${tabela} `));
    });
  });

  test.each([`${papel} <> 'cliente'`, `${papel} not in ('cliente', 'funcionario')`, `${papel} is distinct from 'cliente'`])('política pela negativa: %s', async (using) => {
    expect(await estragando(trocar('coletas', using), conferirEstrutura)).toEqual(['coletas não nomeia os papéis que leem']);
  });

  test.each(['minha_conta', 'minhas_entregas', 'meus_recebimentos'])('%s() sem o filtro do próprio fornecedor', async (funcao) => {
    const { rows } = await pool.query('select pg_get_functiondef(oid) as sql from pg_proc where proname = $1', [funcao]);
    const estragada = rows[0].sql.replace(/= \(select public\.meu_fornecedor\(\)\)/, 'is not null');
    expect(estragada).not.toBe(rows[0].sql);
    const erros = await estragando(estragada, (db) => conferirFuncoesDoFornecedor(lerNaTransacao(db), db));
    for (const quem of ['fornecedorA', 'clienteA', 'funcionario1', 'nao-definido']) expect(erros).toContainEqual(expect.stringMatching(`^${quem} LEU ${funcao}`));
  });

  test.each([['a pessoa', 'p.ativo'], ['o cadastro', 'f.ativo']])('meu_fornecedor() sem conferir %s', async (_nome, condicao) => {
    const { rows } = await pool.query("select pg_get_functiondef(oid) as sql from pg_proc where proname = 'meu_fornecedor'");
    const erros = await estragando(rows[0].sql.replace(` and ${condicao}`, ''), (db) => conferirFuncoesDoFornecedor(lerNaTransacao(db), db));
    expect(erros).toContainEqual(expect.stringMatching(condicao === 'p.ativo' ? /^fornecedor-inativo LEU/ : /^fornecedor-desativado LEU/));
  });

  // Uma por tabela: abrir qualquer uma ao fornecedor precisa acusar, também as que chegarem depois.
  test.each(TABELAS.filter((t) => !VISOES.includes(t)))('fornecedor lê %s', async (tabela) => {
    const erros = await estragando(`create policy outra on ${tabela} for select using (${papel} = 'fornecedor')`, (db) => conferirLeituras(lerNaTransacao(db), [cenario.viewer.fornecedorA]));
    expect(erros).toContainEqual(expect.stringMatching(`^fornecedorA LEU ${tabela} `));
  });

  test.each(VISOES)('fornecedor lê %s com a permissão do dono', async (visao) => {
    const erros = await estragando(`alter view ${visao} set (security_invoker = false)`, (db) => conferirLeituras(lerNaTransacao(db), [cenario.viewer.fornecedorA]));
    expect(erros).toContainEqual(expect.stringMatching(`^fornecedorA LEU ${visao} `));
  });

  test.each([
    ['cliente vê nota de todos', trocar('notas', `${papel} is not null`), /^clienteA LEU notas .*"dono":"B"/],
    ['funcionário vê todas as notas', trocar('notas', `cliente_id = (select meu_cliente()) or ${papel} in ('admin', 'funcionario')`), /^funcionario1 LEU notas .*"entregue","dia":-1/],
    ['funcionário vê depois de amanhã', trocar('notas', `cliente_id = (select meu_cliente()) or ${papel} = 'admin' or (${papel} = 'funcionario' and (data_entrega between ${HOJE} and ${HOJE} + 2 or (data_entrega < ${HOJE} and status in ('confirmada', 'em_rota'))))`), /^funcionario1 LEU notas .*"dia":2/],
    ['funcionário não vê atrasada', trocar('notas', `cliente_id = (select meu_cliente()) or ${papel} = 'admin' or (${papel} = 'funcionario' and data_entrega between ${HOJE} and ${HOJE} + 1)`), /^funcionario1 não leu notas .*"em_rota","dia":-1/],
    ['funcionário vê pagamento do outro', trocar('pagamentos', `cliente_id = (select meu_cliente()) or ${papel} in ('admin', 'funcionario')`), /^funcionario1 LEU pagamentos/],
    ['cliente vê preço do outro', trocar('precos', `${papel} is not null`), /^clienteA LEU precos .*"dono":"B"/],
    ['cliente vê foto do outro', trocar('nota_fotos', `${papel} is not null`), /^clienteA LEU nota_fotos .*"dono":"B"/],
    ['inativo vê o próprio perfil', trocar('perfis', `id = (select usuario_atual()) or ${papel} = 'admin'`), /^funcionario-inativo LEU perfis/],
    ['funcionário vê venda de outro dia', trocar('vendas_pedra', `${papel} = 'admin' or (${papel} = 'funcionario' and vendido_por = (select usuario_atual()))`), /^funcionario1 LEU vendas_pedra .*"dia":-1/],
    ['funcionário vê venda do outro', trocar('vendas_pedra', `${papel} = 'admin' or (${papel} = 'funcionario' and data = ${HOJE})`), /^funcionario1 LEU vendas_pedra/],
    ['funcionário vê lançamento', trocar('lancamentos', `${papel} in ('admin', 'funcionario')`), /^funcionario1 LEU lancamentos/],
    ['funcionário vê fornecedor', trocar('fornecedores', `${papel} in ('admin', 'funcionario')`), /^funcionario1 LEU fornecedores/],
    ['funcionário vê encomenda', trocar('encomendas', `${papel} in ('admin', 'funcionario')`), /^funcionario1 LEU encomendas/],
    ['funcionário vê o preço da encomenda', trocar('encomenda_precos', `${papel} in ('admin', 'funcionario')`), /^funcionario1 LEU encomenda_precos/],
    ['funcionário vê a contagem do estoque', trocar('contagens', `${papel} in ('admin', 'funcionario')`), /^funcionario1 LEU contagens/],
    ['funcionário vê o que abateu', trocar('encomenda_coletas', `${papel} in ('admin', 'funcionario')`), /^funcionario1 LEU encomenda_coletas/],
    ['funcionário vê o pagamento ao fornecedor', trocar('pagamentos_fornecedor', `${papel} in ('admin', 'funcionario')`), /^funcionario1 LEU pagamentos_fornecedor/],
    ['segunda política que libera tudo', 'create policy outra on pedidos for select using (true)', /^clienteA LEU pedidos .*"dono":"B"/],
    ['visão com a permissão do dono', 'alter view notas_resumo set (security_invoker = false)', /^clienteA LEU notas_resumo .*"dono":"B"/],
    ['visão do que falta pagar com a permissão do dono', 'alter view fornecedores_resumo set (security_invoker = false)', /^funcionario1 LEU fornecedores_resumo/],
  ])('%s', async (_nome, sql, esperado) => {
    const erros = await estragando(sql, (db) => conferirLeituras(lerNaTransacao(db)));
    expect(erros).toContainEqual(expect.stringMatching(esperado));
  });

  test.each([
    ['tabela nova sem nada', 'create table nova (id int)', ['nova não está coberta em cenario.js', 'nova sem RLS', 'nova sem política', 'nova sem grant de leitura']],
    ['tabela nova protegida, mas sem cobertura', 'create table nova (id int); alter table nova enable row level security; create policy ler on nova for select using (false); grant select on nova to app_leitura', ['nova não está coberta em cenario.js']],
    ['visão nova sem security_invoker', 'create view nova as select * from notas; grant select on nova to app_leitura', ['nova não está coberta em cenario.js', 'nova sem RLS']],
    ['escrita liberada', 'grant insert on notas to app_leitura', ['app_leitura escreve em notas']],
    ['escrita em uma coluna', 'grant update (status) on notas to app_leitura', ['app_leitura escreve em notas']],
    ['senha legível', 'grant select (senha_hash) on credenciais to app_leitura', ['credenciais não pode ser lida']],
    ['função nova', "create function nova() returns int language sql set search_path = '' as 'select 1'", ['função nova executável por public']],
  ])('%s', async (_nome, sql, esperado) => {
    expect(await estragando(sql, conferirEstrutura)).toEqual(esperado);
  });

  test('os dias do cenário cobrem os limites', () => {
    expect(DIAS).toEqual([-2, -1, 0, 1, 2]);
  });
});
