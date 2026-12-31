// A v022 e a v023 sobre a v021 com dados: nenhuma linha muda, cada um lê o mesmo, e o banco recusa vínculo trocado (critérios 1, 2, 3 e 5 da 1.13a).
const env = require('../env');
const { createClient } = require('../database');
const { criarExemplo } = require('../exemplo');
const { migrar } = require('../migrar');
const { lerComo } = require('../transacao');
const { MIGRATIONS } = require('.');
const { DESFAZER_V022, criarBanco } = require('../../../tests/bancoTemporario');

const V021 = MIGRATIONS.slice(0, 21);
const ATE_V023 = MIGRATIONS.slice(0, 23);

let banco;
let client;
afterEach(async () => {
  await client?.end();
  await banco?.apagar();
  banco = client = undefined;
});
async function abrir(opcoes) {
  banco = await criarBanco(opcoes);
  client = createClient({ ...env.db, database: banco.nome });
  await client.connect();
}
const sql = async (texto, valores) => (await client.query(texto, valores)).rows;
const acesso = () => sql(`
  select p.proname as nome, p.prosecdef as definer, has_function_privilege('app_leitura', p.oid, 'execute') as leitura,
         (select bool_or(a.grantee = 0) from aclexplode(p.proacl) a) as todos
  from pg_proc p where p.proname in ('meu_papel', 'e_da_equipe') order by 1`);
const papeis = async () => (await sql("select enumlabel as nome from pg_enum where enumtypid = 'papel'::regtype order by enumsortorder")).map(({ nome }) => nome);

test('sobre a v021 com os dados de exemplo: nada muda, cada um lê o mesmo, e rodar de novo não faz nada', async () => {
  await abrir();
  await criarExemplo({ ...env.db, database: banco.nome });
  await sql(`${DESFAZER_V022} delete from migracoes where versao >= 22`);
  const tabelas = (await sql("select relname as nome from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname <> 'migracoes' order by 1")).map(({ nome }) => nome);
  const leitura = (await sql("select relname as nome from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v') and has_table_privilege('app_leitura', oid, 'select') order by 1")).map(({ nome }) => nome);
  const semNovas = (t) => (['perfis', 'convites'].includes(t) ? "to_jsonb(t) - 'fornecedor_id'" : 'to_jsonb(t)');
  const retrato = async () => {
    const linhas = {};
    for (const t of tabelas) linhas[t] = await sql(`select ${semNovas(t)} as l from ${t} t order by 1`);
    return linhas;
  };
  const pessoas = await sql('select id, papel from perfis order by telefone');
  expect(pessoas.map(({ papel }) => papel)).toEqual(['admin', 'funcionario', 'funcionario', 'cliente', 'cliente']);
  const lidas = async () => {
    const porPessoa = {};
    for (const { id } of pessoas) {
      porPessoa[id] = await lerComo(banco.pool, id, async (db) => {
        const dela = {};
        for (const t of leitura) dela[t] = (await db.query(`select ${semNovas(t)} as l from ${t} t order by 1`)).rows;
        return dela;
      });
    }
    return porPessoa;
  };
  const [antes, lidasAntes, acessoAntes] = [await retrato(), await lidas(), await acesso()];
  for (const { id } of pessoas) expect(lidasAntes[id].unidades.length).toBeGreaterThan(0);

  expect((await migrar(client, ATE_V023)).aplicadas).toEqual([22, 23]);
  expect((await migrar(client, ATE_V023)).aplicadas).toEqual([]);
  expect(await retrato()).toEqual(antes);
  expect(await lidas()).toEqual(lidasAntes);
  expect(await sql('select 1 from perfis where fornecedor_id is not null union all select 1 from convites where fornecedor_id is not null')).toEqual([]);
  // `create or replace` não pode devolver a permissão a todos.
  expect(await acesso()).toEqual(acessoAntes);
  expect(acessoAntes).toEqual(['e_da_equipe', 'meu_papel'].map((nome) => ({ nome, definer: true, leitura: true, todos: false })));
});

test('em banco de verdade na v021: se a v023 falha, a v022 fica, e rodar de novo termina', async () => {
  await abrir({ migrar: false });
  await migrar(client, V021);
  expect(await papeis()).toEqual(['cliente', 'funcionario', 'admin']);
  const comErro = [...MIGRATIONS.slice(0, 22), { ...MIGRATIONS[22], sql: `${MIGRATIONS[22].sql} select 1/0;` }];
  await expect(migrar(client, comErro)).rejects.toThrow('A migração 23 (acesso_do_fornecedor) falhou e foi desfeita');
  expect(await sql('select max(versao) as versao from migracoes')).toEqual([{ versao: 22 }]);
  expect(await papeis()).toEqual(['cliente', 'funcionario', 'admin', 'fornecedor']);
  expect(await sql("select 1 from information_schema.columns where table_schema = 'public' and table_name = 'perfis' and column_name = 'fornecedor_id'")).toEqual([]);
  expect((await migrar(client, ATE_V023)).aplicadas).toEqual([23]);
});

test('cada pessoa é de um cliente, de um fornecedor ou da equipe, nunca de dois; o convite, idem para o fornecedor', async () => {
  await abrir();
  const [{ id: cliente }] = await sql("insert into clientes (nome, telefone) values ('Loja', '1') returning id");
  const [{ id: fornecedor }] = await sql("insert into fornecedores (nome) values ('João') returning id");
  let n = 0;
  const pessoa = (papel, clienteId, fornecedorId) =>
    sql('insert into perfis (nome, telefone, papel, cliente_id, fornecedor_id) values ($1, $1, $2, $3, $4) returning id', [`p${(n += 1)}`, papel, clienteId, fornecedorId]);
  const [{ id: admin }] = await pessoa('admin', null, null);
  await pessoa('funcionario', null, null);
  await pessoa('cliente', cliente, null);
  await pessoa('fornecedor', null, fornecedor);
  const doFornecedor = { code: '23514', constraint: 'perfis_do_fornecedor' };
  await expect(pessoa('fornecedor', null, null)).rejects.toMatchObject(doFornecedor);
  await expect(pessoa('admin', null, fornecedor)).rejects.toMatchObject(doFornecedor);
  await expect(pessoa('funcionario', null, fornecedor)).rejects.toMatchObject(doFornecedor);
  await expect(pessoa('cliente', cliente, fornecedor)).rejects.toMatchObject(doFornecedor);
  await expect(pessoa('fornecedor', cliente, fornecedor)).rejects.toMatchObject({ code: '23514' });
  await expect(sql("update perfis set papel = 'funcionario' where fornecedor_id is not null")).rejects.toMatchObject(doFornecedor);

  const convite = (papel, clienteId, fornecedorId) =>
    sql("insert into convites (token_hash, nome, telefone, papel, cliente_id, fornecedor_id, criado_por, expira_em) values ($1, 'x', 'x', $2, $3, $4, $5, now())", [`t${(n += 1)}`, papel, clienteId, fornecedorId, admin]);
  await convite('fornecedor', null, fornecedor);
  await convite('cliente', cliente, null);
  for (const [papel, clienteId, fornecedorId] of [['fornecedor', null, null], ['funcionario', null, fornecedor], ['cliente', cliente, fornecedor]]) {
    await expect(convite(papel, clienteId, fornecedorId)).rejects.toMatchObject({ code: '23514', constraint: 'convites_do_fornecedor' });
  }
});
