const { createHash } = require('crypto');
const { createClient } = require('./database');
const { MIGRATIONS } = require('./migrations');

const AVISO_PENDENTES = 'Há migrações pendentes. Rode "npm run migrar".';
// Qualquer número serve, desde que nunca mude.
const CHAVE_DA_TRAVA = 20261226;
const SEM_PERMISSAO = '42501';
const ESPERA_ESGOTADA = '55P03';

const hashDe = (sql) => createHash('sha256').update(sql).digest('hex');

// Devolve as versões já aplicadas, em ordem, ou `null` se o banco nunca foi migrado.
async function lerAplicadas(db) {
  const { rows } = await db.query("select to_regclass('public.migracoes') is not null as existe");
  if (!rows[0].existe) return null;
  return (await db.query('select versao, hash from public.migracoes order by versao')).rows;
}

async function criarControle(client) {
  try {
    await client.query(`
      create table public.migracoes (
        versao int primary key,
        nome text not null,
        hash text not null,
        aplicada_em timestamptz not null default now()
      );
      alter table public.migracoes enable row level security;
    `);
  } catch (err) {
    if (err.code !== SEM_PERMISSAO) throw err;
    throw new Error('O usuário do banco não pode criar tabelas no esquema public. Use o dono do banco.', { cause: err });
  }
}

function conferirLista(migrations) {
  migrations.forEach(({ version }, i) => {
    if (version !== i + 1) {
      throw new Error(`Lista de migrações com erro: na posição ${i + 1} está a versão ${version}. Elas precisam seguir 1, 2, 3...`);
    }
  });
}

function conferirAplicadas(aplicadas, migrations) {
  const ultima = aplicadas.at(-1)?.versao ?? 0;
  if (ultima > migrations.length) {
    throw new Error(`O banco está na versão ${ultima}, mais nova que a deste código (${migrations.length}). Atualize o sistema.`);
  }
  aplicadas.forEach(({ versao, hash }, i) => {
    if (versao !== i + 1) throw new Error(`Falta o registro da migração ${i + 1} na tabela migracoes.`);
    if (hash !== hashDe(migrations[i].sql)) {
      throw new Error(`A migração ${versao} mudou depois de aplicada. Desfaça a mudança e crie outra migração.`);
    }
  });
}

// Falha de permissão antes de poder usar app_leitura: só o administrador do servidor resolve.
async function ajudaDoPapel(client, err) {
  if (err.code !== SEM_PERMISSAO) return '';
  const { rows } = await client.query(`
    select quote_ident(current_user) as dono,
           exists (select 1 from pg_roles where rolname = 'app_leitura') as existe,
           exists (
             select 1 from pg_auth_members m join pg_roles r on r.oid = m.roleid
             where r.rolname = 'app_leitura' and m.set_option
               and m.member = (select oid from pg_roles where rolname = current_user)
           ) as concedido`);
  const [{ dono, existe, concedido }] = rows;
  if (concedido) return '';
  const criar = existe ? '' : 'create role app_leitura nologin; ';
  return ` Peça ao administrador do banco para rodar uma vez: ${criar}grant app_leitura to ${dono} with inherit false, set true;`;
}

async function aplicar(client, { version, name, sql }) {
  try {
    await client.query('begin');
    await client.query('set local search_path to public');
    await client.query(sql);
    await client.query('insert into public.migracoes (versao, nome, hash) values ($1, $2, $3)', [version, name, hashDe(sql)]);
    await client.query('commit');
  } catch (err) {
    // Se a conexão caiu, o próprio banco desfaz, e o que importa é o erro original.
    await client.query('rollback').catch(() => {});
    const ajuda = await ajudaDoPapel(client, err).catch(() => '');
    throw new Error(`A migração ${version} (${name}) falhou e foi desfeita: ${err.message}.${ajuda}`, { cause: err });
  }
}

// `client` é uma conexão só para isto (createClient), porque a trava vale para a conexão.
async function migrar(client, migrations = MIGRATIONS) {
  conferirLista(migrations);
  try {
    await client.query('select pg_advisory_lock($1)', [CHAVE_DA_TRAVA]);
  } catch (err) {
    if (err.code !== ESPERA_ESGOTADA) throw err;
    throw new Error('Outra migração está em andamento neste banco. Espere terminar e tente de novo.', { cause: err });
  }
  try {
    const aplicadas = await lerAplicadas(client);
    if (!aplicadas) await criarControle(client);
    const de = aplicadas?.length ?? 0;
    conferirAplicadas(aplicadas ?? [], migrations);
    const pendentes = migrations.slice(de);
    for (const migration of pendentes) await aplicar(client, migration);
    return { de, para: migrations.length, aplicadas: pendentes.map((m) => m.version) };
  } finally {
    // Se a conexão caiu, a trava já foi solta.
    await client.query('select pg_advisory_unlock($1)', [CHAVE_DA_TRAVA]).catch(() => {});
  }
}

// Abre a conexão, migra e fecha. `config` é o `db` do env.js.
async function migrarBanco(config) {
  const client = createClient(config);
  try {
    try {
      await client.connect();
    } catch (err) {
      throw new Error(`Não foi possível conectar ao banco (${err.code || err.message}). Para ligar, rode "npm run banco".`, { cause: err });
    }
    return await migrar(client);
  } finally {
    await client.end().catch(() => {});
  }
}

// Só lê. Devolve as versões que faltam aplicar.
async function migracoesPendentes(db, migrations = MIGRATIONS) {
  const aplicadas = new Set((await lerAplicadas(db))?.map((linha) => linha.versao));
  return migrations.map((m) => m.version).filter((versao) => !aplicadas.has(versao));
}

module.exports = { AVISO_PENDENTES, migrar, migrarBanco, migracoesPendentes };
