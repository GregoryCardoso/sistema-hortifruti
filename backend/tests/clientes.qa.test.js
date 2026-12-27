// Fatia 1.2a, critérios 3 a 11 e 33: clientes e endereços pela API e direto no banco, com permissões, corridas e nada apagado.
const { spawnSync } = require('child_process');
const { randomUUID } = require('crypto');
const path = require('path');
const request = require('supertest');
const { lerComo } = require('../src/config/transacao');
const { ROTAS } = require('../src/routes');
const { gerarNovoLink } = require('../src/services/conviteService');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, SENHA, ligar } = require('./loginApoio');

let banco;
let sistema;
const pessoas = {};
const ids = {};
const lojas = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

// Nome e telefone que nenhum outro teste deste arquivo usa.
let ultimo = 0;
const novo = (nome) => `${nome} ${(ultimo += 1)}`;
const novoTelefone = () => `1091000${String((ultimo += 1)).padStart(4, '0')}`;
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
async function criarCliente(dados) {
  const res = await pessoas.admin.chamar('post', '/clientes', { nome: novo('Mercado'), telefone: novoTelefone(), ...dados });
  expect(res.status).toBe(201);
  return res.body.data.cliente;
}
async function criarEndereco({ id }, dados) {
  const res = await pessoas.admin.chamar('post', `/clientes/${id}/enderecos`, { descricao: novo('Rua A,'), ...dados });
  expect(res.status).toBe(201);
  return res.body.data.endereco;
}
const buscar = async ({ id }) => (await pessoas.admin.chamar('get', `/clientes/${id}`)).body.data.cliente;
const TABELAS = ['clientes', 'enderecos', 'perfis', 'sessoes', 'convites', 'credenciais', 'notas'];
const fotografia = async () => JSON.stringify(await Promise.all(TABELAS.map((t) => sql(`select to_jsonb(t) as l from ${t} t order by to_jsonb(t)::text`))));

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco);
  pessoas.admin = await sistema.admin();
  pessoas.ninguem = sistema.navegador();
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  ids.admin = (await sql("select id from perfis where papel = 'admin'"))[0].id;
  ids.funcionario = await sistema.idDe(FUNCIONARIO.telefone);
  for (const dono of ['A', 'B']) {
    lojas[dono] = await criarCliente({ nome: `Loja ${dono}`, documento: `SEGREDO-${dono}` });
    lojas[dono].endereco = await criarEndereco(lojas[dono], { descricao: 'Rua das Flores, 120', referencia: `Portão ${dono}` });
    const telefone = novoTelefone();
    pessoas[dono] = await sistema.dentro({ nome: `Pessoa ${dono}`, telefone, papel: 'cliente', clienteId: lojas[dono].id });
    ids[dono] = await sistema.idDe(telefone);
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});

// Tudo que existe nas rotas novas, com um corpo que o admin conseguiria usar.
function todasAsChamadas({ id, endereco }) {
  const dados = { nome: 'Invasor', telefone: '10900000077' };
  const rua = { descricao: 'Rua Invadida, 1' };
  return [
    ['get', '/clientes'], ['get', `/clientes/${id}`], ['get', `/clientes/${id}/pessoas`], ['post', '/clientes', dados], ['put', `/clientes/${id}`, { ...dados, versao: 1 }],
    ['patch', `/clientes/${id}`, { ativo: false }], ['post', `/clientes/${id}/enderecos`, rua],
    ['put', `/clientes/${id}/enderecos/${endereco.id}`, { ...rua, versao: 1 }], ['patch', `/clientes/${id}/enderecos/${endereco.id}`, { ativo: false }],
  ];
}

describe('permissões', () => {
  test.each([['ninguem', 401, 'SEM_SESSAO'], ['A', 403, 'SEM_PERMISSAO'], ['funcionario', 403, 'SEM_PERMISSAO']])(
    '%s não lê nem grava nada, nem do próprio cadastro nem do alheio',
    async (quem, status, code) => {
      const antes = await fotografia();
      for (const loja of [lojas.A, lojas.B]) {
        for (const [metodo, url, dados] of todasAsChamadas(loja)) {
          const res = await pessoas[quem].chamar(metodo, url, dados);
          expect([metodo, url, ...erroDe(res)]).toEqual([metodo, url, status, code, undefined]);
          expect(JSON.stringify(res.body)).not.toMatch(/Loja|SEGREDO|Flores/);
        }
      }
      expect(await fotografia()).toBe(antes);
    }
  );

  test('a lista de chamadas cobre todas as rotas de clientes, e nenhuma apaga', async () => {
    const [, router] = ROTAS.find(([caminho]) => caminho === '/clientes');
    const rotas = router.stack.flatMap(({ route }) => [...new Set(route.stack.map(({ method }) => method))].map((m) => `${m} ${route.path}`));
    expect(rotas.sort()).toEqual([
      'get /', 'get /:id', 'get /:id/pessoas', 'patch /:id', 'patch /:id/enderecos/:enderecoId', 'post /', 'post /:id/enderecos', 'put /:id', 'put /:id/enderecos/:enderecoId',
    ]);
    const antes = await fotografia();
    const { id, endereco } = lojas.A;
    for (const url of ['/clientes', `/clientes/${id}`, `/clientes/${id}/enderecos`, `/clientes/${id}/enderecos/${endereco.id}`]) {
      expect([url, ...erroDe(await pessoas.admin.chamar('delete', url))]).toEqual([url, 404, 'ROTA_NAO_ENCONTRADA', undefined]);
    }
    expect(await fotografia()).toBe(antes);
  });

  test('nenhuma escrita vale sem Origin ou vinda de outro site', async () => {
    const antes = await fotografia();
    for (const Origin of [undefined, 'https://site.exemplo', 'null']) {
      const headers = { Host: 'localhost', Cookie: `sessao=${pessoas.admin.cookies.sessao}`, ...(Origin && { Origin }) };
      for (const [metodo, url, dados] of todasAsChamadas(lojas.A).filter(([m]) => m !== 'get')) {
        const res = await request(sistema.servidor)[metodo](`/api${url}`).set(headers).send(dados);
        expect([metodo, url, ...erroDe(res)]).toEqual([metodo, url, 403, 'ORIGEM_RECUSADA', undefined]);
      }
    }
    expect(await fotografia()).toBe(antes);
  });

  test('admin desativado ou rebaixado perde o acesso na chamada seguinte', async () => {
    const telefone = novoTelefone();
    const socio = await sistema.dentro({ nome: 'Sócio', telefone, papel: 'admin' });
    expect((await socio.chamar('get', '/clientes')).status).toBe(200);
    for (const [mudar, status] of [["papel = 'funcionario'", 403], ['ativo = false', 401]]) {
      await sql(`update perfis set ${mudar} where telefone = $1`, [telefone]);
      for (const [metodo, url, dados] of todasAsChamadas(lojas.A)) {
        expect([mudar, metodo, url, (await socio.chamar(metodo, url, dados)).status]).toEqual([mudar, metodo, url, status]);
      }
    }
  });
});

describe('direto no banco', () => {
  const TUDO = "select 'c' as t, id from clientes union all select 'e', id from enderecos";
  const lidos = async (usuario, texto = TUDO, valores = []) => (await lerComo(banco.pool, usuario, (db) => db.query(texto, valores))).rows;

  test('A e B só leem o próprio cadastro, também quando pedem o do outro; a equipe lê todos', async () => {
    for (const [eu, outro] of [['A', 'B'], ['B', 'A']]) {
      expect(await lidos(ids[eu])).toEqual([{ t: 'c', id: lojas[eu].id }, { t: 'e', id: lojas[eu].endereco.id }]);
      expect(await lidos(ids[eu], 'select * from clientes where id = $1', [lojas[outro].id])).toEqual([]);
      expect(await lidos(ids[eu], 'select * from enderecos where id = $1 or cliente_id = $2', [lojas[outro].endereco.id, lojas[outro].id])).toEqual([]);
      expect(await lidos(ids[eu], "select count(*)::int as n from clientes where documento like 'SEGREDO%'")).toEqual([{ n: 1 }]);
    }
    const todos = (await sql(TUDO)).length;
    for (const equipe of ['admin', 'funcionario']) expect(await lidos(ids[equipe])).toHaveLength(todos);
    expect(await lidos(randomUUID())).toEqual([]);
  });

  test('app_leitura não grava, não apaga e não executa chave_do_nome, com nenhum dos papéis', async () => {
    const antes = await fotografia();
    for (const quem of ['admin', 'funcionario', 'A']) {
      for (const texto of [
        "insert into clientes (nome, telefone) values ('X', '1')", `insert into enderecos (cliente_id, descricao) values ('${lojas.A.id}', 'X')`,
        'update clientes set ativo = false', 'update enderecos set versao = 9', 'delete from enderecos', 'delete from clientes', 'truncate clientes cascade',
        "select chave_do_nome('x')",
      ]) {
        // Transação que aceita escrita, para sobrar só a permissão.
        const db = await banco.pool.connect();
        try {
          await db.query('begin');
          await db.query('set local role app_leitura');
          await db.query("select set_config('app.usuario_id', $1, true)", [ids[quem]]);
          await expect(db.query(texto)).rejects.toMatchObject({ code: '42501' });
        } finally {
          await db.query('rollback');
          db.release();
        }
      }
    }
    expect(await fotografia()).toBe(antes);
  });

  test('o banco não aceita nota de um cliente com o endereço de outro', async () => {
    await expect(sql("insert into notas (cliente_id, endereco_id, data_entrega) values ($1, $2, '2026-12-30')", [lojas.A.id, lojas.B.endereco.id])).rejects.toMatchObject({
      code: '23503',
    });
  });
});

test('10: as duas leituras rodam como app_leitura, só leitura, com o usuário da sessão', async () => {
  const consultas = [];
  const { pool } = banco;
  sistema.app.locals.pool = {
    query: (...args) => pool.query(...args),
    connect: async () => {
      const db = await pool.connect();
      return new Proxy(db, {
        get: (alvo, nome) => {
          if (nome !== 'query') return typeof alvo[nome] === 'function' ? alvo[nome].bind(alvo) : alvo[nome];
          return (texto, valores) => {
            consultas.push([texto.trim(), valores]);
            return alvo.query(texto, valores);
          };
        },
      });
    },
  };
  try {
    for (const url of ['/clientes', `/clientes/${lojas.A.id}`]) {
      consultas.length = 0;
      expect((await pessoas.admin.chamar('get', url)).status).toBe(200);
      expect(consultas.slice(0, 3)).toEqual([
        ['begin read only', undefined], ['set local role app_leitura', undefined], ["select set_config('app.usuario_id', $1, true)", [ids.admin]],
      ]);
      expect(consultas).toHaveLength(5);
      expect(consultas.at(-1)).toEqual(['commit', undefined]);
    }
  } finally {
    sistema.app.locals.pool = pool;
  }
});

test('11: a lista não traz documento, versão nem os endereços; só a tela do cliente traz', async () => {
  const lista = await pessoas.admin.chamar('get', '/clientes');
  expect(lista.text).not.toMatch(/documento|SEGREDO|Flores|versao/);
  expect(lista.body.data.clientes.find(({ id }) => id === lojas.A.id)).toEqual({
    id: lojas.A.id, nome: 'Loja A', telefone: lojas.A.telefone, ativo: true, enderecosAtivos: 1,
  });
  expect((await buscar(lojas.A)).documento).toBe('SEGREDO-A');
});

describe('8 e RN52: desativar o cliente', () => {
  test('derruba todas as pessoas dele e só elas, segura o convite e guarda tudo; reativar devolve', async () => {
    const loja = await criarCliente();
    const { id: enderecoId } = await criarEndereco(loja);
    await sql("insert into notas (cliente_id, endereco_id, data_entrega) values ($1, $2, '2026-12-30')", [loja.id, enderecoId]);
    const dados = [1, 2].map((n) => ({ nome: `Pessoa ${n}`, telefone: novoTelefone(), papel: 'cliente', clienteId: loja.id }));
    const aparelhos = [await sistema.dentro(dados[0]), await sistema.dentro(dados[1])];
    const convite = await sistema.convidar({ nome: 'Pendente', telefone: novoTelefone(), papel: 'cliente', clienteId: loja.id });
    // Rota só da equipe: 403 é "entrou, mas não pode"; 401 é "não entrou". Não mexe no cookie do aparelho.
    const situacao = async ({ cookies: { sessao } }) => (await request(sistema.servidor).get('/api/clientes').set({ Host: 'localhost', Cookie: `sessao=${sessao}` })).status;
    const guardadas = aparelhos.map(({ cookies }) => ({ cookies: { ...cookies } }));
    const semCliente = async () => JSON.parse(await fotografia()).slice(1);
    const antes = await semCliente();
    const mudar = (ativo) => pessoas.admin.chamar('patch', `/clientes/${loja.id}`, { ativo });

    expect((await mudar(false)).status).toBe(200);
    expect(await Promise.all(guardadas.map(situacao))).toEqual([401, 401]);
    expect([await situacao(pessoas.A), await situacao(pessoas.funcionario), await situacao(pessoas.admin)]).toEqual([403, 403, 200]);
    expect((await lerComo(banco.pool, await sistema.idDe(dados[0].telefone), (db) => db.query('select id from clientes union all select id from enderecos union all select id from notas'))).rows).toEqual([]);
    expect((await sistema.navegador().usar(convite)).status).toBeGreaterThanOrEqual(400);
    expect(await semCliente()).toEqual(antes);
    // O admin continua vendo o cadastro, e ainda pode corrigir.
    expect(await buscar(loja)).toMatchObject({ ativo: false, enderecos: [{ id: enderecoId }] });

    expect((await mudar(true)).status).toBe(200);
    expect(await Promise.all(guardadas.map(situacao))).toEqual([403, 403]);
    expect((await sistema.navegador().entrar(dados[0].telefone, SENHA)).status).toBe(200);
    expect((await sistema.navegador().usar(convite)).status).toBe(200);
  });

  test('com as pessoas usando o sistema ao mesmo tempo, ninguém recebe erro 500 e, no fim, vale o último estado', async () => {
    const loja = await criarCliente();
    const pessoa = { nome: 'Agitada', telefone: novoTelefone(), papel: 'cliente', clienteId: loja.id };
    const { sessao } = (await sistema.dentro(pessoa)).cookies;
    const usar = async () => (await request(sistema.servidor).get('/api/clientes').set({ Host: 'localhost', Cookie: `sessao=${sessao}` })).status;
    const mudar = async (ativo) => (await pessoas.admin.chamar('patch', `/clientes/${loja.id}`, { ativo })).status;
    const respostas = await Promise.all(Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? mudar(i % 2 === 0) : usar())));
    expect(respostas.filter((s) => ![200, 401, 403].includes(s))).toEqual([]);
    await mudar(false);
    expect(await usar()).toBe(401);
    await mudar(true);
    expect(await usar()).toBe(403);
  });
});

test('9: corrigir, desativar e reativar o endereço não muda a nota, em nenhum status', async () => {
  const loja = await criarCliente();
  const { id } = await criarEndereco(loja);
  for (const [i, status] of ['aberta', 'confirmada', 'em_rota', 'entregue', 'cancelada'].entries()) {
    await sql(
      `insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_por, entregue_em, motivo_cancelamento)
       values ($1, $2, date '2026-12-01' + $3::int, $4::status_nota, case when $4 = 'entregue' then $5::uuid end, case when $4 = 'entregue' then now() end,
               case when $4 = 'cancelada' then 'desistiu' end)`,
      [loja.id, id, i, status, ids.admin]
    );
  }
  const notas = () => sql('select to_jsonb(n) as nota from notas_resumo n where endereco_id = $1 order by numero', [id]);
  const antes = await notas();
  expect(antes).toHaveLength(5);
  const url = `/clientes/${loja.id}/enderecos/${id}`;
  for (const [metodo, dados] of [['patch', { ativo: false }], ['put', { descricao: novo('Corrigida,'), versao: 1 }], ['patch', { ativo: true }]]) {
    expect((await pessoas.admin.chamar(metodo, url, dados)).status).toBe(200);
    expect(await notas()).toEqual(antes);
  }
});

test('6: endereço de outro cliente responde igual ao que não existe, e o do dono fica intacto', async () => {
  const antes = await fotografia();
  for (const [metodo, dados] of [['put', { descricao: 'Tomado, 1', versao: 1 }], ['patch', { ativo: false }], ['patch', { ativo: true }]]) {
    const alheio = await pessoas.admin.chamar(metodo, `/clientes/${lojas.A.id}/enderecos/${lojas.B.endereco.id}`, dados);
    const inexistente = await pessoas.admin.chamar(metodo, `/clientes/${lojas.A.id}/enderecos/${randomUUID()}`, dados);
    expect(alheio.status).toBe(404);
    expect(alheio.body).toEqual(inexistente.body);
  }
  // Nem dá para trocar o dono pelo corpo.
  const url = `/clientes/${lojas.A.id}/enderecos/${lojas.A.endereco.id}`;
  for (const extra of [{ clienteId: lojas.B.id }, { cliente_id: lojas.B.id }, { ativo: false }, { id: lojas.B.endereco.id }]) {
    expect(erroDe(await pessoas.admin.chamar('put', url, { descricao: 'Rua X, 1', versao: 1, ...extra }))).toEqual([400, 'CAMPO_DESCONHECIDO', undefined]);
  }
  expect(await fotografia()).toBe(antes);
});

// Prende o registro em outra conexão até as chamadas da API esperarem por ele: a disputa acontece sempre.
async function comDisputa(prender, chamar, quantas) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await prender(db);
    const chamadas = Promise.all(chamar());
    const prazo = Date.now() + 10_000;
    for (;;) {
      const [{ n }] = await sql("select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'");
      if (n >= quantas) break;
      if (Date.now() > prazo) throw new Error(`Só ${n} de ${quantas} esperando.`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return { db, chamadas };
  } catch (err) {
    await db.query('rollback');
    db.release();
    throw err;
  }
}
async function soltar({ db, chamadas }, fim) {
  await db.query(fim);
  db.release();
  return chamadas;
}

describe('ao mesmo tempo', () => {
  test('7: seis edições presas na mesma versão: uma salva, cinco recebem *_MUDOU, e a salva fica inteira', async () => {
    const loja = await criarCliente();
    const endereco = await criarEndereco(loja);
    for (const [tabela, id, url, montar, code, ler] of [
      ['clientes', loja.id, `/clientes/${loja.id}`, (n) => ({ nome: n, telefone: '1090000007' + n.at(-1), documento: n }), 'CLIENTE_MUDOU', (c) => ({ nome: c.nome, telefone: c.telefone, documento: c.documento })],
      ['enderecos', endereco.id, `/clientes/${loja.id}/enderecos/${endereco.id}`, (n) => ({ descricao: n, referencia: n }), 'ENDERECO_MUDOU', ({ enderecos: [e] }) => ({ descricao: e.descricao, referencia: e.referencia })],
    ]) {
      const envios = Array.from({ length: 6 }, (_, i) => montar(`${novo('Edição')} n${i}`));
      const disputa = await comDisputa(
        (db) => db.query(`select 1 from ${tabela} where id = $1 for update`, [id]),
        () => envios.map((dados) => pessoas.admin.chamar('put', url, { ...dados, versao: 1 })),
        6
      );
      const respostas = await soltar(disputa, 'commit');
      expect(respostas.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409, 409]);
      for (const r of respostas.filter(({ status }) => status === 409)) expect(r.body.error.code).toBe(code);
      expect(ler(await buscar(loja))).toEqual(envios[respostas.findIndex((r) => r.status === 200)]);
      expect(await sql(`select versao from ${tabela} where id = $1`, [id])).toEqual([{ versao: 2 }]);
    }
  });

  test('4 e 5: quem já tinha passado pela consulta é barrado pelo índice; se o outro desiste, entra', async () => {
    const loja = await criarCliente();
    const outra = await criarCliente();
    const daOutra = await criarEndereco(loja);
    for (const [inserir, chamadas, code, field] of [
      [
        (nome) => (db) => db.query("insert into clientes (nome, telefone) values ($1, '1')", [nome]),
        (nome) => [['post', '/clientes', { nome, telefone: '10900000078' }], ['put', `/clientes/${outra.id}`, { nome, telefone: '10900000078', versao: 1 }]],
        'NOME_REPETIDO', 'nome',
      ],
      [
        (descricao) => (db) => db.query('insert into enderecos (cliente_id, descricao) values ($1, $2)', [loja.id, descricao]),
        (descricao) => [['post', `/clientes/${loja.id}/enderecos`, { descricao }], ['put', `/clientes/${loja.id}/enderecos/${daOutra.id}`, { descricao, versao: 1 }]],
        'ENDERECO_REPETIDO', 'descricao',
      ],
    ]) {
      for (const i of [0, 1]) {
        for (const [fim, esperado] of [['commit', [409, code, field]], ['rollback', [i === 0 ? 201 : 200, undefined, undefined]]]) {
          const nome = novo('Órfão');
          const disputa = await comDisputa(inserir(nome.toUpperCase()), () => {
            const [metodo, url, dados] = chamadas(nome)[i];
            return [pessoas.admin.chamar(metodo, url, dados)];
          }, 1);
          const [res] = await soltar(disputa, fim);
          expect([i, fim, ...erroDe(res)]).toEqual([i, fim, ...esperado]);
        }
      }
    }
  });

  test('4: dez criações com escritas diferentes do mesmo nome deixam uma só, e a repetição não duplica', async () => {
    const base = novo('Pão de Açúcar');
    const escritas = [base, base.toUpperCase(), base.toLowerCase(), ` ${base} `, base.normalize('NFD'), base.replace(/ /g, '  '), base.replace(/ /g, '\u00a0'), base.replace('ã', 'a'), base.replace('ç', 'c'), `\t${base}\n`];
    const respostas = await Promise.all(escritas.map((nome) => pessoas.admin.chamar('post', '/clientes', { nome, telefone: '10900000079' })));
    expect(respostas.map((r) => r.status).sort()).toEqual([201, ...Array(9).fill(409)]);
    for (const nome of escritas) {
      expect(erroDe(await pessoas.admin.chamar('post', '/clientes', { nome, telefone: '10900000079' }))).toEqual([409, 'NOME_REPETIDO', 'nome']);
    }
    expect(await sql("select count(*)::int as n from clientes where telefone = '10900000079'")).toEqual([{ n: 1 }]);
  });

  test('5: o mesmo endereço, ao mesmo tempo, em cinco clientes: um em cada', async () => {
    const cinco = [];
    for (let i = 0; i < 5; i += 1) cinco.push(await criarCliente());
    const respostas = await Promise.all([...cinco, ...cinco].map(({ id }) => pessoas.admin.chamar('post', `/clientes/${id}/enderecos`, { descricao: 'Box 7, Ceasa' })));
    expect(respostas.map((r) => r.status).sort()).toEqual([...Array(5).fill(201), ...Array(5).fill(409)]);
    for (const loja of cinco) expect((await buscar(loja)).enderecos).toHaveLength(1);
  });
});

test('3: envios estranhos são recusados com 400, nunca 500, e nada é gravado', async () => {
  const antes = await fotografia();
  const certo = { nome: novo('Certo'), telefone: '10900000080' };
  for (const dados of [
    [], 'texto', { ...certo, nome: ['a'] }, { ...certo, nome: { a: 1 } }, { ...certo, nome: 'a\u0000b' }, { ...certo, nome: '\u200b\u200b' }, { ...certo, telefone: 10900000080 },
    { ...certo, telefone: '' }, { ...certo, telefone: "1' or '1'='1" }, { ...certo, documento: ['1'] }, { ...certo, versao: 1 }, { ...certo, id: randomUUID() },
  ]) {
    expect([dados, (await pessoas.admin.chamar('post', '/clientes', dados)).status]).toEqual([dados, 400]);
  }
  for (const versao of ['1', 1.5, null, true]) {
    expect([versao, (await pessoas.admin.chamar('put', `/clientes/${lojas.A.id}`, { ...certo, versao })).status]).toEqual([versao, 400]);
  }
  for (const versao of [0, 2, -1, 99999999999]) {
    expect([versao, ...erroDe(await pessoas.admin.chamar('put', `/clientes/${lojas.A.id}`, { ...certo, versao }))]).toEqual([versao, 409, 'CLIENTE_MUDOU', undefined]);
  }
  for (const ativo of ['false', 0, null, undefined]) {
    expect([ativo, (await pessoas.admin.chamar('patch', `/clientes/${lojas.A.id}`, { ativo })).status]).toEqual([ativo, 400]);
  }
  expect(await fotografia()).toBe(antes);
});

test('3: no limite exato entra inteiro, com emoji e SQL no texto guardados como foram digitados', async () => {
  const nome = `${novo("D'Ávila; drop table clientes; -- 🍅")} `.padEnd(80, 'ç');
  const loja = await criarCliente({ nome, documento: 'x'.repeat(20) });
  const endereco = await criarEndereco(loja, { descricao: 'é'.repeat(160), referencia: '9'.repeat(120) });
  expect(await buscar(loja)).toMatchObject({ nome, documento: 'x'.repeat(20), enderecos: [{ ...endereco, descricao: 'é'.repeat(160), referencia: '9'.repeat(120) }] });
});

test('33: o comando de exemplo em banco novo e repetido, também depois de o admin editar pela API', async () => {
  const outro = await criarBanco();
  let local;
  try {
    // O comando de verdade, no banco temporário. A saída tem links: só o resultado é conferido.
    const exemplo = () =>
      spawnSync(process.execPath, ['scripts/exemplo.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, NODE_ENV: 'test', PGDATABASE: outro.nome } }).status;
    expect(exemplo()).toBe(0);
    expect(exemplo()).toBe(0);
    local = await ligar(outro);
    // Entra como o admin do exemplo, com um link novo.
    const { rows } = await outro.pool.query("select id from perfis where papel = 'admin' limit 1");
    const { rows: outros } = await outro.pool.query("insert into perfis (nome, telefone, papel) values ('Apoio', '10900000090', 'admin') returning id");
    const admin = local.navegador();
    expect((await admin.usar(await gerarNovoLink(local.contexto, rows[0].id, outros[0].id))).status).toBe(200);
    await outro.pool.query("delete from convites where criado_por = $1", [outros[0].id]);
    await outro.pool.query('delete from perfis where id = $1', [outros[0].id]);
    const { clientes } = (await admin.chamar('get', '/clientes')).body.data;
    expect(clientes).toHaveLength(2);
    // Um recebe o nome que era do outro.
    const [a, b] = clientes;
    for (const [{ id, telefone }, nome] of [[a, 'Provisório'], [b, a.nome]]) {
      expect((await admin.chamar('put', `/clientes/${id}`, { nome, telefone, versao: 1 })).status).toBe(200);
    }
    const ler = async () => (await outro.pool.query('select c.nome, c.versao, e.descricao from clientes c left join enderecos e on e.cliente_id = c.id order by 1, 3')).rows;
    const antes = await ler();
    expect(exemplo()).toBe(0);
    expect(await ler()).toEqual(antes);
  } finally {
    await local?.desligar();
    await outro.apagar();
  }
});
