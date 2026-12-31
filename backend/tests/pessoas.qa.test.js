// Fatia 1.2b, critérios 13 a 24, 26 e 33: pessoas, equipe e links pela API e direto no banco, com permissões, corridas em ordem certa e nada apagado.
const { spawnSync } = require('child_process');
const { randomUUID } = require('crypto');
const path = require('path');
const { inspect } = require('util');
const request = require('supertest');
const { escrever, lerComo } = require('../src/config/transacao');
const perfilModel = require('../src/models/perfilModel');
const { ROTAS } = require('../src/routes');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, SENHA, ligar, tokenDe } = require('./loginApoio');

let banco;
let sistema;
const pessoas = {};
const ids = {};
const lojas = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

// Nome e telefone que nenhum outro teste deste arquivo usa.
let ultimo = 0;
const novo = (nome) => `${nome} ${(ultimo += 1)}`;
const novoTelefone = () => `1092000${String((ultimo += 1)).padStart(4, '0')}`;
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const dadosDe = (res) => {
  expect([res.status, res.body.error]).toEqual([expect.any(Number), undefined]);
  return res.body.data;
};
const novaPessoa = (dados) => ({ nome: novo('Pessoa'), telefone: novoTelefone(), papel: 'funcionario', ...dados });
const buscar = async (id) => dadosDe(await pessoas.admin.chamar('get', `/perfis/${id}`)).pessoa;
const editar = (pessoa, dados, quem = pessoas.admin) => {
  const { id, nome, telefone, versao } = pessoa;
  return quem.chamar('put', `/perfis/${id}`, { nome, telefone, versao, ...dados });
};
const ligarPessoa = ({ id }, ativo, quem = pessoas.admin) => quem.chamar('patch', `/perfis/${id}`, { ativo });
const novoLink = ({ id }, quem = pessoas.admin) => quem.chamar('post', `/perfis/${id}/convite`);
const abrir = (link) => sistema.navegador().chamar('post', '/convites/abrir', { token: tokenDe(link) });
const sessoesDe = async (id) => (await sql('select count(*)::int as n from sessoes where perfil_id = $1 and revogada_em is null and expira_em > now()', [id]))[0].n;
const temSenha = async (id) => (await sql('select 1 from credenciais where perfil_id = $1', [id])).length === 1;
// Pela API, como o admin faz. `aparelho` já entrou, se `comSenha`.
async function cadastrar(dados, { comSenha = true } = {}) {
  const pessoa = novaPessoa(dados);
  const link = dadosDe(await pessoas.admin.chamar('post', '/convites', pessoa));
  const aparelho = sistema.navegador();
  if (comSenha) expect((await aparelho.usar(link)).status).toBe(200);
  return { ...(await buscar(await sistema.idDe(pessoa.telefone))), link, aparelho };
}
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
    const dados = { nome: `Loja ${dono}`, telefone: novoTelefone() };
    lojas[dono] = dadosDe(await pessoas.admin.chamar('post', '/clientes', dados)).cliente;
    const telefone = novoTelefone();
    pessoas[dono] = await sistema.dentro({ nome: `Secreto ${dono}`, telefone, papel: 'cliente', clienteId: lojas[dono].id });
    ids[dono] = await sistema.idDe(telefone);
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});

// Tudo que existe para pessoas, com um corpo que o admin conseguiria usar.
const todasAsChamadas = (id) => [
  ['get', '/perfis'], ['get', `/perfis/${id}`], ['get', `/clientes/${lojas.A.id}/pessoas`], ['get', `/clientes/${lojas.B.id}/pessoas`],
  ['put', `/perfis/${id}`, { nome: 'Invasor', telefone: '10900000077', versao: 1 }], ['patch', `/perfis/${id}`, { ativo: false }], ['patch', `/perfis/${id}`, { ativo: true }],
  ['post', `/perfis/${id}/convite`], ['post', '/convites', { nome: 'Invasor', telefone: '10900000077', papel: 'admin' }],
  ['post', '/convites', { nome: 'Invasor', telefone: '10900000077', papel: 'cliente', clienteId: lojas.A.id }],
];

describe('permissões', () => {
  test.each([['ninguem', 401, 'SEM_SESSAO'], ['A', 403, 'SEM_PERMISSAO'], ['funcionario', 403, 'SEM_PERMISSAO']])(
    '%s não lê nem muda ninguém: nem o admin, nem outro cliente, nem a si mesmo',
    async (quem, status, code) => {
      const antes = await fotografia();
      for (const alvo of [ids.admin, ids.funcionario, ids.A, ids.B, randomUUID(), 'x']) {
        for (const [metodo, url, dados] of todasAsChamadas(alvo)) {
          const res = await pessoas[quem].chamar(metodo, url, dados);
          expect([metodo, url, ...erroDe(res)]).toEqual([metodo, url, status, code, undefined]);
          expect(JSON.stringify(res.body)).not.toMatch(/Tio|Secreto|Ana|109\d{8}|convite\/#/);
        }
      }
      expect(await fotografia()).toBe(antes);
    }
  );

  test('a lista de chamadas cobre todas as rotas de pessoas e de links, e nenhuma apaga', async () => {
    const rotasDe = (nome) => {
      const [, router] = ROTAS.find(([caminho]) => caminho === nome);
      return router.stack.flatMap(({ route }) => [...new Set(route.stack.map(({ method }) => method))].map((m) => `${m} ${route.path}`)).sort();
    };
    expect(rotasDe('/perfis')).toEqual(['get /', 'get /:id', 'patch /:id', 'post /:id/convite', 'put /:id']);
    expect(rotasDe('/convites')).toEqual(['post /', 'post /abrir', 'post /usar']);
    const antes = await fotografia();
    for (const url of ['/perfis', `/perfis/${ids.A}`, `/perfis/${ids.A}/convite`, `/clientes/${lojas.A.id}/pessoas`, `/clientes/${lojas.A.id}/pessoas/${ids.A}`, '/convites']) {
      expect([url, ...erroDe(await pessoas.admin.chamar('delete', url))]).toEqual([url, 404, 'ROTA_NAO_ENCONTRADA', undefined]);
    }
    expect(await fotografia()).toBe(antes);
  });

  test('nenhuma escrita vale sem Origin ou vinda de outro site', async () => {
    const antes = await fotografia();
    for (const Origin of [undefined, 'https://site.exemplo', 'null']) {
      const headers = { Host: 'localhost', Cookie: `sessao=${pessoas.admin.cookies.sessao}`, ...(Origin && { Origin }) };
      for (const [metodo, url, dados] of todasAsChamadas(ids.A).filter(([m]) => m !== 'get')) {
        const res = await request(sistema.servidor)[metodo](`/api${url}`).set(headers).send(dados);
        expect([metodo, url, ...erroDe(res)]).toEqual([metodo, url, 403, 'ORIGEM_RECUSADA', undefined]);
      }
    }
    expect(await fotografia()).toBe(antes);
  });

  test('21: papel trocado ou acesso tirado pela API vale na chamada seguinte, em todas as rotas', async () => {
    const socio = await cadastrar({ papel: 'admin' });
    expect((await socio.aparelho.chamar('get', '/perfis')).status).toBe(200);
    const rebaixado = dadosDe(await editar(socio, { papel: 'funcionario' })).pessoa;
    for (const [metodo, url, dados] of todasAsChamadas(ids.A)) expect([metodo, url, (await socio.aparelho.chamar(metodo, url, dados)).status]).toEqual([metodo, url, 401]);
    expect((await socio.aparelho.entrar(socio.telefone)).status).toBe(200);
    for (const [metodo, url, dados] of todasAsChamadas(ids.A)) expect([metodo, url, (await socio.aparelho.chamar(metodo, url, dados)).status]).toEqual([metodo, url, 403]);
    dadosDe(await ligarPessoa(rebaixado, false));
    for (const [metodo, url, dados] of todasAsChamadas(ids.A)) expect([metodo, url, (await socio.aparelho.chamar(metodo, url, dados)).status]).toEqual([metodo, url, 401]);
  });
});

describe('direto no banco', () => {
  const lidos = async (usuario, texto) => (await lerComo(banco.pool, usuario, (db) => db.query(texto))).rows;

  test('cliente e funcionário leem só o próprio perfil; o admin, todos; quem foi desativado, nenhum', async () => {
    for (const quem of ['A', 'B', 'funcionario']) expect(await lidos(ids[quem], 'select id from perfis')).toEqual([{ id: ids[quem] }]);
    expect(await lidos(ids.admin, 'select id from perfis')).toHaveLength((await sql('select 1 from perfis')).length);
    expect(await lidos(randomUUID(), 'select id from perfis')).toEqual([]);
    const socio = await cadastrar({ papel: 'admin' });
    dadosDe(await ligarPessoa(socio, false));
    expect(await lidos(socio.id, 'select id from perfis')).toEqual([]);
  });

  test('app_leitura não lê senha, link nem sessão, e não muda perfil, com nenhum dos papéis', async () => {
    const antes = await fotografia();
    for (const quem of ['admin', 'funcionario', 'A']) {
      for (const texto of [
        'select 1 from credenciais', 'select 1 from convites', 'select 1 from sessoes', "update perfis set papel = 'admin', cliente_id = null", 'update perfis set ativo = true',
        "insert into perfis (nome, telefone, papel) values ('X', '1', 'admin')", 'delete from perfis', 'update convites set expira_em = now()', 'delete from sessoes',
      ]) {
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

  test('o banco não aceita telefone repetido, equipe com cliente nem cliente sem cliente', async () => {
    for (const [texto, code] of [
      [`insert into perfis (nome, telefone, papel) values ('X', '${FUNCIONARIO.telefone}', 'admin')`, '23505'],
      [`update perfis set papel = 'admin' where id = '${ids.A}'`, '23514'],
      [`update perfis set papel = 'cliente' where id = '${ids.funcionario}'`, '23514'],
    ]) {
      await expect(sql(texto)).rejects.toMatchObject({ code });
    }
  });
});

test('23: as três leituras buscam as pessoas como app_leitura, e fora dele só saem os dois valores da situação', async () => {
  const consultas = [];
  const { pool } = banco;
  const anotar = (onde, alvo) => async (texto, valores) => {
    const res = await alvo.query(texto, valores);
    consultas.push({ onde, texto: texto.trim(), colunas: (res.fields ?? []).map(({ name }) => name) });
    return res;
  };
  sistema.app.locals.pool = {
    query: anotar('fora', pool),
    connect: async () => {
      const db = await pool.connect();
      return new Proxy(db, { get: (alvo, nome) => (nome === 'query' ? anotar('transação', alvo) : typeof alvo[nome] === 'function' ? alvo[nome].bind(alvo) : alvo[nome]) });
    },
  };
  try {
    for (const url of ['/perfis', `/perfis/${ids.A}`, `/clientes/${lojas.A.id}/pessoas`]) {
      consultas.length = 0;
      expect((await pessoas.admin.chamar('get', url)).status).toBe(200);
      const inicio = consultas.findIndex(({ texto }) => texto === 'begin read only');
      expect(consultas[inicio + 1].texto).toBe('set local role app_leitura');
      const dentro = consultas.slice(inicio, consultas.findIndex(({ texto }) => texto === 'commit') + 1);
      expect(dentro.every(({ onde }) => onde === 'transação')).toBe(true);
      expect(dentro.filter(({ colunas }) => colunas.includes('telefone'))).not.toHaveLength(0);
      // Fora: a sessão de quem pede, antes, e a situação, depois.
      const depois = consultas.slice(consultas.indexOf(dentro.at(-1)) + 1);
      expect(depois.map(({ onde, colunas }) => [onde, colunas])).toEqual([['fora', ['id', 'tem_senha', 'link_ate']]]);
      expect(consultas.slice(0, inicio).some(({ colunas }) => colunas.includes('telefone'))).toBe(false);
    }
  } finally {
    sistema.app.locals.pool = pool;
  }
});

test('23: a equipe não traz gente de cliente, cada cliente só traz os seus, e a ordem é pelo nome', async () => {
  const loja = dadosDe(await pessoas.admin.chamar('post', '/clientes', { nome: novo('Loja cheia'), telefone: novoTelefone() })).cliente;
  for (const nome of ['zeca', 'Átila', 'Bruno']) await cadastrar({ nome, papel: 'cliente', clienteId: loja.id }, { comSenha: false });
  const doCliente = dadosDe(await pessoas.admin.chamar('get', `/clientes/${loja.id}/pessoas`)).pessoas;
  expect(doCliente.map(({ nome }) => nome)).toEqual(['Átila', 'Bruno', 'zeca']);
  const equipe = dadosDe(await pessoas.admin.chamar('get', '/perfis')).pessoas;
  expect(equipe.map(({ id }) => id).sort()).toEqual((await sql("select id from perfis where papel <> 'cliente'")).map(({ id }) => id).sort());
  for (const pessoa of [...equipe, ...doCliente]) {
    expect(Object.keys(pessoa).sort()).toEqual(['ativo', 'clienteId', 'fornecedorId', 'id', 'linkAte', 'nome', 'papel', 'telefone', 'temSenha', 'versao']);
  }
  expect(dadosDe(await pessoas.admin.chamar('get', `/clientes/${lojas.A.id}/pessoas`)).pessoas.map(({ id }) => id)).toEqual([ids.A]);
});

test('13 e 21: envios estranhos dão 400, nunca 500, e nada é gravado', async () => {
  const pessoa = await cadastrar();
  const antes = await fotografia();
  const certo = novaPessoa();
  for (const dados of [
    undefined, [], { ...certo, nome: ['a'] }, { ...certo, nome: 'a\u0000b' }, { ...certo, nome: '\u200b' }, { ...certo, nome: 'ç'.repeat(61) }, { ...certo, telefone: 10900000080 },
    { ...certo, telefone: "1' or '1'='1" }, { ...certo, papel: 'dono' }, { ...certo, papel: ['admin'] }, { ...certo, papel: '' }, { ...certo, papel: 'cliente' },
    { ...certo, clienteId: lojas.A.id }, { ...certo, papel: 'cliente', clienteId: 'x' }, { ...certo, ativo: true }, { ...certo, criadoPor: ids.A },
  ]) {
    expect([dados, (await pessoas.admin.chamar('post', '/convites', dados)).status]).toEqual([dados, 400]);
  }
  expect(erroDe(await pessoas.admin.chamar('post', '/convites', { ...certo, papel: 'cliente', clienteId: randomUUID() }))).toEqual([404, 'CLIENTE_NAO_ENCONTRADO', undefined]);
  for (const dados of [
    { versao: '1' }, { versao: 1.5 }, { versao: null }, { papel: null }, { papel: 'cliente' }, { papel: ['admin'] }, { nome: 'a\u0000b' }, { nome: null }, { telefone: { a: 1 } }, { id: ids.A },
  ]) {
    expect([dados, (await editar(pessoa, dados)).status]).toEqual([dados, 400]);
  }
  for (const versao of [0, 2, -1, 99999999999]) expect([versao, ...erroDe(await editar(pessoa, { versao }))]).toEqual([versao, 409, 'PESSOA_MUDOU', undefined]);
  for (const ativo of ['false', 0, null, undefined]) expect([ativo, (await ligarPessoa(pessoa, ativo)).status]).toEqual([ativo, 400]);
  expect((await pessoas.admin.chamar('post', `/perfis/${pessoa.id}/convite`, { papel: 'admin' })).status).toBe(400);
  expect(await fotografia()).toBe(antes);
});

test('13: nome no limite, com emoji e SQL, entra inteiro no perfil e no convite', async () => {
  const nome = `${novo("D'Ávila; drop table perfis; -- 🍅")} `.padEnd(60, 'ç');
  const pessoa = await cadastrar({ nome }, { comSenha: false });
  expect([pessoa.nome, pessoa.link.nome, (await abrir(pessoa.link)).body.data.nome]).toEqual([nome, nome, nome]);
});

test('16: número digitado errado e um estranho já criou a senha: corrigir tira o estranho, e o novo link troca a senha dele', async () => {
  const errado = await cadastrar({ papel: 'cliente', clienteId: lojas.A.id });
  const certo = novoTelefone();
  dadosDe(await editar(errado, { telefone: certo }));
  expect(await errado.aparelho.quem()).toBeNull();
  expect((await errado.aparelho.entrar(errado.telefone)).status).toBe(401);
  const link = dadosDe(await novoLink(errado));
  expect([link.telefone, link.papel, link.nome]).toEqual([certo, 'cliente', errado.nome]);
  const dona = sistema.navegador();
  expect((await dona.usar(link, 'outra senha boa')).status).toBe(200);
  expect((await errado.aparelho.entrar(certo)).status).toBe(401);
  expect((await sistema.navegador().entrar(certo, 'outra senha boa')).status).toBe(200);
});

test('18: pessoa reativada de cliente desativado só entra quando o cliente voltar', async () => {
  const loja = dadosDe(await pessoas.admin.chamar('post', '/clientes', { nome: novo('Loja parada'), telefone: novoTelefone() })).cliente;
  const pessoa = await cadastrar({ papel: 'cliente', clienteId: loja.id });
  dadosDe(await ligarPessoa(pessoa, false));
  dadosDe(await pessoas.admin.chamar('patch', `/clientes/${loja.id}`, { ativo: false }));
  expect(dadosDe(await ligarPessoa(pessoa, true)).pessoa.ativo).toBe(true);
  expect((await pessoa.aparelho.entrar(pessoa.telefone)).status).toBe(401);
  expect(erroDe(await novoLink(pessoa))).toEqual([409, 'PERFIL_INATIVO', undefined]);
  const antes = await fotografia();
  expect(erroDe(await pessoas.admin.chamar('post', '/convites', novaPessoa({ papel: 'cliente', clienteId: loja.id })))).toEqual([409, 'CLIENTE_INATIVO', undefined]);
  expect(await fotografia()).toBe(antes);
  dadosDe(await pessoas.admin.chamar('patch', `/clientes/${loja.id}`, { ativo: true }));
  expect((await pessoa.aparelho.entrar(pessoa.telefone)).status).toBe(200);
});

test('24: vencido, usado e do telefone que mudou não contam; com o cliente desativado, o link aberto continua contando', async () => {
  const pessoa = await cadastrar({ papel: 'cliente', clienteId: lojas.B.id }, { comSenha: false });
  const situacao = async () => {
    const { temSenha: senha, linkAte } = await buscar(pessoa.id);
    return [senha, linkAte];
  };
  expect(await situacao()).toEqual([false, pessoa.link.expiraEm]);
  dadosDe(await pessoas.admin.chamar('patch', `/clientes/${lojas.B.id}`, { ativo: false }));
  expect(await situacao()).toEqual([false, pessoa.link.expiraEm]);
  dadosDe(await pessoas.admin.chamar('patch', `/clientes/${lojas.B.id}`, { ativo: true }));
  // Sem senha, corrigir o número derruba o link, e a etiqueta pede um novo.
  dadosDe(await editar(pessoa, { telefone: novoTelefone() }));
  expect(await situacao()).toEqual([false, null]);
  // Quem fica com o número antigo não herda a situação do link.
  const outra = await cadastrar({ telefone: pessoa.telefone }, { comSenha: false });
  expect((await buscar(outra.id)).linkAte).toBe(outra.link.expiraEm);
  expect(await situacao()).toEqual([false, null]);
});

test('26: falha 500 ao gerar e ao usar o link não põe token, senha nem hash de senha no log do servidor', async () => {
  const pessoa = await cadastrar({}, { comSenha: false });
  const saidas = ['log', 'info', 'warn', 'error'].map((nome) => jest.spyOn(console, nome).mockImplementation(() => {}));
  const antes = await fotografia();
  await sql('alter table credenciais add constraint falha check (false) not valid');
  await sql('alter table convites add constraint falha check (false) not valid');
  let respostas;
  let escrito;
  try {
    respostas = [await sistema.navegador().usar(pessoa.link), await novoLink(pessoa), await pessoas.admin.chamar('post', '/convites', novaPessoa())];
    escrito = inspect(saidas.map(({ mock }) => mock.calls), { depth: 10, maxStringLength: null });
  } finally {
    for (const saida of saidas) saida.mockRestore();
    await sql('alter table credenciais drop constraint falha');
    await sql('alter table convites drop constraint falha');
  }
  expect(respostas.map(erroDe)).toEqual(Array(3).fill([500, 'ERRO_INTERNO', undefined]));
  expect(escrito).toContain('falha');
  expect(escrito).not.toContain(tokenDe(pessoa.link));
  expect(escrito).not.toContain(SENHA);
  expect(escrito).not.toMatch(/convite\/#/);
  // Desfez tudo: nem sessão encerrada, nem link gasto, nem pessoa nova.
  expect(await fotografia()).toBe(antes);
  expect((await sistema.navegador().usar(pessoa.link)).status).toBe(200);
});

describe('ao mesmo tempo', () => {
  async function esperarFila(quantos) {
    const limite = Date.now() + 8000;
    while (Date.now() < limite) {
      const [{ n }] = await sql(
        `select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted
         and database = (select oid from pg_database where datname = current_database())`
      );
      if (n >= quantos) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`Não chegaram ${quantos} à fila da trava.`);
  }
  // Com o telefone preso, as chamadas entram na fila uma a uma. Soltando, são atendidas nesta ordem.
  async function emOrdem(telefone, chamadas) {
    let respostas;
    await escrever(banco.pool, async (db) => {
      await perfilModel.travarTelefone(db, telefone);
      respostas = [];
      for (const chamar of chamadas) {
        respostas.push(chamar().then((res) => res));
        await esperarFila(respostas.length);
      }
    });
    return Promise.all(respostas);
  }

  const MUDANCAS = [
    ['muda o telefone', (p) => editar(p, { telefone: novoTelefone() })], ['desativa', (p) => ligarPessoa(p, false)], ['troca o papel', (p) => editar(p, { papel: 'admin' })],
  ];

  test.each(MUDANCAS)('19: criar a senha pelo link quando o admin %s, nas duas ordens', async (nome, mudar) => {
    for (const linkPrimeiro of [true, false]) {
      const pessoa = await cadastrar({}, { comSenha: false });
      const aparelho = sistema.navegador();
      const chamadas = [() => aparelho.usar(pessoa.link), () => mudar(pessoa)];
      const respostas = await emOrdem(pessoa.telefone, linkPrimeiro ? chamadas : chamadas.reverse());
      const [usou, mudou] = linkPrimeiro ? respostas : respostas.reverse();
      expect([nome, linkPrimeiro, usou.status, mudou.status]).toEqual([nome, linkPrimeiro, linkPrimeiro ? 200 : 410, 200]);
      expect(await aparelho.quem()).toBeNull();
      expect(await sessoesDe(pessoa.id)).toBe(0);
      expect(await temSenha(pessoa.id)).toBe(linkPrimeiro);
      expect(mudou.body.data.pessoa).toMatchObject({ temSenha: linkPrimeiro, linkAte: null });
      expect((await abrir(pessoa.link)).status).toBe(410);
    }
  });

  test.each(MUDANCAS)('19: entrar e gerar link quando o admin %s, nas duas ordens', async (nome, mudar) => {
    const trocaPapel = nome === 'troca o papel';
    for (const mudaDepois of [true, false]) {
      const pessoa = await cadastrar();
      const aparelho = sistema.navegador();
      let respostas = await emOrdem(pessoa.telefone, mudaDepois ? [() => aparelho.entrar(pessoa.telefone), () => mudar(pessoa)] : [() => mudar(pessoa), () => aparelho.entrar(pessoa.telefone)]);
      const entrou = respostas[mudaDepois ? 0 : 1];
      // Só o login atendido depois da troca de papel pode valer, já com o papel novo.
      const podeEntrar = trocaPapel && !mudaDepois;
      expect([nome, mudaDepois, entrou.status]).toEqual([nome, mudaDepois, mudaDepois || podeEntrar ? 200 : 401]);
      expect((await aparelho.chamar('get', '/perfis')).status).toBe(podeEntrar ? 200 : 401);
      expect(await sessoesDe(pessoa.id)).toBe(podeEntrar ? 1 : 0);

      const outra = await cadastrar();
      respostas = await emOrdem(outra.telefone, mudaDepois ? [() => novoLink(outra), () => mudar(outra)] : [() => mudar(outra), () => novoLink(outra)]);
      const [gerou, mudou] = mudaDepois ? respostas : respostas.reverse();
      expect(mudou.status).toBe(200);
      expect([nome, mudaDepois, gerou.status]).toEqual([nome, mudaDepois, nome === 'desativa' && !mudaDepois ? 409 : 201]);
      if (gerou.status === 201) {
        const vale = !mudaDepois;
        expect((await abrir(gerou.body.data)).status).toBe(vale ? 200 : 410);
        const { linkAte, telefone, papel } = await buscar(outra.id);
        expect(linkAte).toBe(vale ? gerou.body.data.expiraEm : null);
        if (vale) expect([gerou.body.data.telefone, gerou.body.data.papel]).toEqual([telefone, papel]);
      }
      expect(await sessoesDe(outra.id)).toBe(0);
    }
  });

  test('14: cadastro e edições disputando o mesmo número: um fica, os outros recebem o aviso no campo', async () => {
    const quatro = [];
    for (let i = 0; i < 4; i += 1) quatro.push(await cadastrar({}, { comSenha: false }));
    const telefone = novoTelefone();
    const respostas = await Promise.all([
      ...quatro.map((p) => editar(p, { telefone })), ...Array.from({ length: 4 }, () => pessoas.admin.chamar('post', '/convites', novaPessoa({ telefone }))),
    ]);
    expect(respostas.filter(({ status }) => status < 300)).toHaveLength(1);
    for (const res of respostas.filter(({ status }) => status >= 300)) expect(erroDe(res)).toEqual([409, 'TELEFONE_JA_CADASTRADO', 'telefone']);
    expect(await sql('select count(*)::int as n from perfis where telefone = $1', [telefone])).toEqual([{ n: 1 }]);
    // Quem perdeu continua com o número e o link de antes.
    for (const [i, p] of quatro.entries()) {
      if (respostas[i].status === 200) continue;
      expect(await buscar(p.id)).toMatchObject({ telefone: p.telefone, versao: 1, linkAte: p.link.expiraEm });
    }
  });

  test('16: trocar os números de duas pessoas entre si, ao mesmo tempo e várias vezes: recusado sem travar', async () => {
    const [a, b] = [await cadastrar(), await cadastrar()];
    const respostas = await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2 ? editar(a, { telefone: b.telefone }) : editar(b, { telefone: a.telefone }))));
    for (const res of respostas) expect(erroDe(res)).toEqual([409, 'TELEFONE_JA_CADASTRADO', 'telefone']);
    // Pelo número provisório dá certo, e ninguém perde a senha.
    const meio = dadosDe(await editar(a, { telefone: novoTelefone() })).pessoa;
    dadosDe(await editar(b, { telefone: a.telefone }));
    dadosDe(await editar(meio, { telefone: b.telefone }));
    for (const [telefone, nome] of [[a.telefone, b.nome], [b.telefone, a.nome]]) {
      const aparelho = sistema.navegador();
      expect((await aparelho.entrar(telefone)).status).toBe(200);
      expect(await aparelho.quem()).toBe(nome);
    }
  });

  test('20: quatro admins se tirando uns aos outros, desativando e rebaixando: sempre sobra um, e ninguém recebe 500', async () => {
    // Outros admins ativos do arquivo esconderiam a falha.
    const parados = (await sql("update perfis set ativo = false where papel = 'admin' and ativo returning id")).map(({ id }) => id);
    try {
      for (let vez = 0; vez < 5; vez += 1) {
        const quatro = [];
        for (let i = 0; i < 4; i += 1) {
          const telefone = novoTelefone();
          const [{ id }] = await sql("insert into perfis (nome, telefone, papel) values ($1, $2, 'admin') returning id", [novo('Admin'), telefone]);
          await sql('insert into credenciais (perfil_id, senha_hash) select $1, senha_hash from credenciais where perfil_id = $2', [id, ids.admin]);
          const aparelho = sistema.navegador();
          expect((await aparelho.entrar(telefone)).status).toBe(200);
          quatro.push({ id, nome: 'Admin', telefone, versao: 1, aparelho });
        }
        const respostas = await Promise.all(quatro.flatMap(({ aparelho }, i) =>
          quatro.filter((_, j) => j !== i).map((alvo, j) => ((i + j + vez) % 2 ? ligarPessoa(alvo, false, aparelho) : editar(alvo, { papel: 'funcionario' }, aparelho)))
        ));
        for (const { status } of respostas) expect([200, 401, 403, 409]).toContain(status);
        const restam = await sql("select id from perfis where papel = 'admin' and ativo");
        expect(restam.length).toBeGreaterThanOrEqual(1);
        const vivo = quatro.find(({ id }) => id === restam[0].id);
        expect((await vivo.aparelho.chamar('get', '/perfis')).status).toBe(200);
        await sql('update perfis set ativo = false where id = any($1)', [quatro.map(({ id }) => id)]);
      }
    } finally {
      await sql('update perfis set ativo = true where id = any($1)', [parados]);
    }
  });

  test('20 e 22: outro admin me desativa enquanto mudo o meu número: vale a ordem de chegada, e não fica sessão', async () => {
    for (const euPrimeiro of [true, false]) {
      const eu = await cadastrar({ papel: 'admin' });
      const telefone = novoTelefone();
      const chamadas = [() => editar(eu, { telefone }, eu.aparelho), () => ligarPessoa(eu, false)];
      const respostas = await emOrdem(eu.telefone, euPrimeiro ? chamadas : chamadas.reverse());
      const [mudou, desativou] = euPrimeiro ? respostas : respostas.reverse();
      expect([euPrimeiro, ...erroDe(mudou)]).toEqual([euPrimeiro, ...(euPrimeiro ? [200, undefined, undefined] : [403, 'SEM_PERMISSAO', undefined])]);
      expect(desativou.status).toBe(200);
      expect(await buscar(eu.id)).toMatchObject({ telefone: euPrimeiro ? telefone : eu.telefone, ativo: false });
      expect(await sessoesDe(eu.id)).toBe(0);
    }
  });
});

test('33: exemplo de novo depois de o admin editar pessoas de exemplo: não desfaz a edição e gera link para o número novo', async () => {
  const outro = await criarBanco();
  let local;
  try {
    // A saída tem links: só o resultado é conferido.
    const exemplo = (...args) =>
      spawnSync(process.execPath, ['scripts/exemplo.js', ...args], { cwd: path.join(__dirname, '..'), env: { ...process.env, NODE_ENV: 'test', PGDATABASE: outro.nome } }).status;
    expect(exemplo()).toBe(0);
    const ler = async () => (await outro.pool.query('select id, nome, telefone, papel, ativo, versao from perfis order by id')).rows;
    const [funcionario] = (await ler()).filter(({ papel }) => papel === 'funcionario');
    local = await ligar(outro);
    const contexto = { ...local.contexto };
    const { alterar } = require('../src/services/perfilService');
    const [{ id: admin }] = (await ler()).filter(({ papel }) => papel === 'admin');
    await alterar(contexto, admin, funcionario.id, { nome: 'Editado no exemplo', telefone: '10977770001', versao: 1 });
    const antes = await ler();
    expect(exemplo()).toBe(0);
    expect(exemplo('links')).toBe(0);
    expect(await ler()).toEqual(antes);
    const { rows } = await outro.pool.query("select 1 from convites where telefone = '10977770001' and usado_em is null and expira_em > now()");
    expect(rows).toHaveLength(1);
  } finally {
    await local?.desligar();
    await outro.apagar();
  }
});
