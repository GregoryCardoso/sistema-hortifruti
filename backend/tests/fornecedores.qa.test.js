// Etapa 1.10a, critérios 1 a 6: o que o funcionário e o cliente conseguem saber de um fornecedor, pela API e direto no banco, e as corridas.
// O básico de cada rota fica em src/services/fornecedores.test.js.
const { randomUUID } = require('crypto');
const request = require('supertest');
const { lerComo } = require('../src/config/transacao');
const { ROTAS } = require('../src/routes');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, ligar } = require('./loginApoio');

let banco;
let sistema;
let segredo;
let loja;
const pessoas = {};
const ids = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;
const erroDe = ({ status, body }) => [status, body.error?.code];
const tudo = () => sql('select * from fornecedores order by id');

let ultimo = 0;
const novo = (nome) => `${nome} ${(ultimo += 1)}`;
async function criar(dados) {
  const res = await pessoas.admin.chamar('post', '/fornecedores', { nome: novo('Sítio'), ...dados });
  expect(res.status).toBe(201);
  return res.body.data.fornecedor;
}

// Só aparecem se alguém entregar o que não podia. O do cliente também é só do admin.
const DO_FORNECEDOR = /SEGREDO-F|10955554444/;
// O nome, o funcionário recebe só para lançar a coleta (RN58).
const NOME = /Sítio Escondido/;
const DOCUMENTOS = /SEGREDO-[FC]|"documento"/;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco);
  pessoas.admin = await sistema.admin();
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  loja = await sistema.comoCliente('Bia', '10900000061');
  await sql("update clientes set documento = 'SEGREDO-C' where id = $1", [loja.clienteId]);
  pessoas.cliente = await sistema.dentro(loja);
  for (const papel of ['admin', 'funcionario', 'cliente']) ids[papel] = (await sql('select id from perfis where papel = $1', [papel]))[0].id;
  segredo = await criar({ nome: 'Sítio Escondido', telefone: '10955554444', documento: 'SEGREDO-F' });
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});

const rotasDe = (router) => router.stack.flatMap(({ route }) => [...new Set(route.stack.map(({ method }) => method))].map((m) => [m, route.path]));

test('3: as rotas de fornecedores são só estas, e nenhuma apaga', () => {
  const [, router] = ROTAS.find(([caminho]) => caminho === '/fornecedores');
  expect(rotasDe(router).map((r) => r.join(' ')).sort()).toEqual([
    'get /', 'get /:id', 'get /:id/conta', 'get /:id/pessoas', 'patch /:id', 'post /', 'post /:id/pagamentos', 'post /:id/pagamentos/:pagamentoId/estornar', 'put /:id',
  ]);
});

test('3 e 6: nenhuma leitura da API entrega contato ou documento ao funcionário e ao cliente; o nome, só nas opções da coleta', async () => {
  const leituras = ROTAS.flatMap(([base, router]) => rotasDe(router).filter(([metodo]) => metodo === 'get').map(([, caminho]) => base + caminho));
  expect(leituras.length).toBeGreaterThan(20);
  for (const quem of ['funcionario', 'cliente']) {
    const abertas = [];
    for (const rota of leituras) {
      for (const id of [segredo.id, loja.clienteId]) {
        const url = rota.replace(/:\w+/g, id).replace(/(.)\/$/, '$1');
        const res = await pessoas[quem].chamar('get', url);
        const corpo = res.text ?? '';
        expect([quem, url, res.status < 500, DO_FORNECEDOR.test(corpo), DOCUMENTOS.test(corpo), NOME.test(corpo)]).toEqual([
          quem, url, true, false, false, quem === 'funcionario' && rota === '/coleta/opcoes',
        ]);
        if (res.status === 200) abertas.push(rota);
      }
    }
    // Se tudo fosse recusado, o teste não provaria nada.
    expect(new Set(abertas).size).toBeGreaterThan(5);
  }
});

test('6: para o admin, o documento só vem no cadastro aberto, em nenhuma lista', async () => {
  const listas = ROTAS.flatMap(([base, router]) => rotasDe(router).filter(([metodo, caminho]) => metodo === 'get' && !caminho.includes(':')).map(([, caminho]) => base + caminho));
  for (const rota of listas) {
    const res = await pessoas.admin.chamar('get', rota.replace(/(.)\/$/, '$1'));
    expect([rota, DOCUMENTOS.test(res.text ?? '')]).toEqual([rota, false]);
  }
  expect(DOCUMENTOS.test((await pessoas.admin.chamar('get', `/fornecedores/${segredo.id}/conta`)).text)).toBe(false);
  expect((await pessoas.admin.chamar('get', `/fornecedores/${segredo.id}`)).body.data.fornecedor.documento).toBe('SEGREDO-F');
  expect((await pessoas.admin.chamar('get', `/clientes/${loja.clienteId}`)).body.data.cliente.documento).toBe('SEGREDO-C');
});

test('3: admin rebaixado ou desativado perde os fornecedores na chamada seguinte', async () => {
  const telefone = '10900000062';
  const socio = await sistema.dentro({ nome: 'Sócio', telefone, papel: 'admin' });
  expect((await socio.chamar('get', '/fornecedores')).status).toBe(200);
  const antes = await tudo();
  for (const [mudar, status] of [["papel = 'funcionario'", 403], ['ativo = false', 401]]) {
    await sql(`update perfis set ${mudar} where telefone = $1`, [telefone]);
    for (const [metodo, url, corpo] of [
      ['get', ''], ['get', `/${segredo.id}`], ['post', '', { nome: 'X' }], ['put', `/${segredo.id}`, { nome: 'X', versao: 1 }], ['patch', `/${segredo.id}`, { ativo: false }],
    ]) {
      const res = await socio.chamar(metodo, `/fornecedores${url}`, corpo);
      expect([mudar, metodo, res.status, DO_FORNECEDOR.test(res.text)]).toEqual([mudar, metodo, status, false]);
    }
  }
  expect(await tudo()).toEqual(antes);
});

test('3: nenhuma escrita vale sem Origin ou vinda de outro site', async () => {
  const antes = await tudo();
  for (const Origin of [undefined, 'https://site.exemplo', 'null']) {
    const headers = { Host: 'localhost', Cookie: `sessao=${pessoas.admin.cookies.sessao}`, ...(Origin && { Origin }) };
    for (const [metodo, url, corpo] of [['post', '', { nome: 'X' }], ['put', `/${segredo.id}`, { nome: 'X', versao: 1 }], ['patch', `/${segredo.id}`, { ativo: false }]]) {
      const res = await request(sistema.servidor)[metodo](`/api/fornecedores${url}`).set(headers).send(corpo);
      expect([metodo, Origin, ...erroDe(res)]).toEqual([metodo, Origin, 403, 'ORIGEM_RECUSADA']);
    }
  }
  expect(await tudo()).toEqual(antes);
});

describe('3: direto no banco', () => {
  const ler = async (quem, texto, valores) => (await lerComo(banco.pool, ids[quem], (db) => db.query(texto, valores))).rows;

  test('funcionário e cliente não acham telefone nem documento por nenhum caminho', async () => {
    // As estatísticas do banco também guardam valores da tabela.
    await sql('analyze fornecedores');
    const contar = 'select count(*)::int as n from fornecedores';
    for (const quem of ['funcionario', 'cliente']) {
      for (const [texto, valores] of [
        [contar], [`${contar} where id = $1`, [segredo.id]], [`${contar} where documento like 'SEGREDO%'`], [`${contar} where telefone = '10955554444'`],
        ["select count(*)::int as n from pg_stats where tablename = 'fornecedores'"],
      ]) {
        expect([quem, texto, await ler(quem, texto, valores)]).toEqual([quem, texto, [{ n: 0 }]]);
      }
      // Um erro de conversão mostraria o valor na mensagem, se a linha fosse lida.
      expect(await ler(quem, 'select documento::int from fornecedores')).toEqual([]);
      for (const coluna of ['telefone', 'documento']) {
        await expect(ler(quem, `select ${coluna} from fornecedores_da_coleta()`)).rejects.toMatchObject({ code: '42703' });
      }
    }
    expect(await ler('admin', `${contar} where documento like 'SEGREDO%'`)).toEqual([{ n: 1 }]);
  });

  test('a função dá ao funcionário só id, nome e ativo, também do desativado, e ao cliente, nada', async () => {
    const parado = await criar({ telefone: '10955554444', documento: 'SEGREDO-F' });
    await pessoas.admin.chamar('patch', `/fornecedores/${parado.id}`, { ativo: false });
    const linhas = await ler('funcionario', 'select to_jsonb(f) as linha from fornecedores_da_coleta() f');
    expect(linhas).toHaveLength((await tudo()).length);
    expect(linhas).toContainEqual({ linha: { id: segredo.id, nome: segredo.nome, ativo: true } });
    expect(linhas).toContainEqual({ linha: { id: parado.id, nome: parado.nome, ativo: false } });
    for (const { linha } of linhas) expect(Object.keys(linha).sort()).toEqual(['ativo', 'id', 'nome']);
    expect(await ler('cliente', 'select * from fornecedores_da_coleta()')).toEqual([]);
    expect(await lerComo(banco.pool, randomUUID(), async (db) => (await db.query('select * from fornecedores_da_coleta()')).rows)).toEqual([]);
  });

  test('app_leitura não grava nem apaga fornecedor, com nenhum dos papéis', async () => {
    const antes = await tudo();
    for (const quem of ['admin', 'funcionario', 'cliente']) {
      for (const texto of ["insert into fornecedores (nome) values ('X')", 'update fornecedores set ativo = false', 'delete from fornecedores', 'truncate fornecedores']) {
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
    expect(await tudo()).toEqual(antes);
  });
});

describe('1 e 2: ao mesmo tempo', () => {
  test('criar, renomear e reativar disputando o mesmo nome deixam um só com ele', async () => {
    for (let vez = 0; vez < 5; vez += 1) {
      const nome = novo('Órfão');
      const a = await criar();
      const b = await criar();
      const editar = ({ id }, escrito) => pessoas.admin.chamar('put', `/fornecedores/${id}`, { nome: escrito, versao: 1 });
      const respostas = await Promise.all([
        editar(a, nome), editar(b, nome.toUpperCase()), pessoas.admin.chamar('post', '/fornecedores', { nome: nome.replace('Ó', 'o') }),
      ]);
      expect(respostas.filter(({ status }) => status < 300)).toHaveLength(1);
      for (const res of respostas.filter(({ status }) => status >= 300)) expect(erroDe(res)).toEqual([409, 'NOME_REPETIDO']);
      expect(await sql('select count(*)::int as n from fornecedores where chave_do_nome(nome) = chave_do_nome($1)', [nome])).toEqual([{ n: 1 }]);
    }
  });

  test('editar e desativar juntos: as duas mudanças valem', async () => {
    for (let vez = 0; vez < 5; vez += 1) {
      const { id } = await criar({ telefone: '10900000063', documento: '123' });
      const nome = novo('Editado');
      const [edicao, desligar] = await Promise.all([
        pessoas.admin.chamar('put', `/fornecedores/${id}`, { nome, telefone: '', documento: '1234', versao: 1 }), pessoas.admin.chamar('patch', `/fornecedores/${id}`, { ativo: false }),
      ]);
      expect([edicao.status, desligar.status]).toEqual([200, 200]);
      expect(await sql('select nome, telefone, documento, ativo, versao from fornecedores where id = $1', [id])).toEqual([
        { nome, telefone: null, documento: '1234', ativo: false, versao: 2 },
      ]);
    }
  });
});

test('5: também em cliente, documento errado é guardado como foi digitado ao criar e ao editar', async () => {
  for (const [i, documento] of ['123', '111.111.111-11', '529.982.247-24', '12.abc.345/01de-36'].entries()) {
    const dados = { nome: novo('Feira'), telefone: `1090000007${i}` };
    const { status, body } = await pessoas.admin.chamar('post', '/clientes', { ...dados, documento });
    expect([status, body.data.cliente.documento]).toEqual([201, documento]);
    const { id } = body.data.cliente;
    const editado = await pessoas.admin.chamar('put', `/clientes/${id}`, { ...dados, documento: `${documento}9`, versao: 1 });
    expect([editado.status, editado.body.data.cliente.documento]).toEqual([200, `${documento}9`]);
    expect(await sql('select documento from clientes where id = $1', [id])).toEqual([{ documento: `${documento}9` }]);
  }
});
