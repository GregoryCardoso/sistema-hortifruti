// Fatia 1.1, critérios 2 e 4 a 15: unidades e produtos pela API e direto no banco, com permissões, corridas e nada apagado.
const { randomUUID } = require('crypto');
const request = require('supertest');
const env = require('../src/config/env');
const { criarExemplo } = require('../src/config/exemplo');
const { lerComo } = require('../src/config/transacao');
const { montarJpeg } = require('../src/lib/jpegDeTeste');
const { ROTAS } = require('../src/routes');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, LOCAL, SENHA, ligar, tokenDe } = require('./loginApoio');

let banco;
let sistema;
const pessoas = {};
const ids = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco);
  pessoas.admin = await sistema.admin();
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  pessoas.cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000009'));
  pessoas.ninguem = sistema.navegador();
  for (const papel of ['admin', 'funcionario', 'cliente']) {
    ids[papel] = (await sql('select id from perfis where papel = $1', [papel]))[0].id;
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});

// Nome que nenhum outro teste deste arquivo usa.
let ultimo = 0;
const novo = (nome) => `${nome} ${(ultimo += 1)}`;
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const item = (unidade, principal = false, conteudo) => ({ unidadeId: unidade.id, principal, ...(conteudo && { conteudo }) });
const corpo = (unidades, dados) => ({ nome: novo('Produto'), disponivel: true, unidades, ...dados });
async function criarUnidade(nome = novo('Unidade')) {
  const res = await pessoas.admin.chamar('post', '/unidades', { nome });
  expect(res.status).toBe(201);
  return res.body.data.unidade;
}
async function criarProduto(unidades, dados) {
  const res = await pessoas.admin.chamar('post', '/produtos', corpo(unidades, dados));
  expect(res.status).toBe(201);
  return res.body.data.produto;
}
const ativar = (tipo, { id }, ativo) => pessoas.admin.chamar('patch', `/${tipo}/${id}`, { ativo });
const fotografia = async () =>
  JSON.stringify([
    await sql('select * from unidades order by id'), await sql('select * from produtos order by id'), await sql('select * from produto_unidades order by id'),
    sistema.arquivosDeFoto(),
  ]);
const ativoComUnidadeDesativada = () =>
  sql(`select p.nome from produtos p join produto_unidades v on v.produto_id = p.id join unidades u on u.id = v.unidade_id
       where p.ativo and v.ativo and not u.ativo`);
const enviarFoto = (aparelho, id, headers = {}) => {
  const cookie = aparelho.cookies.sessao ? { Cookie: `sessao=${aparelho.cookies.sessao}` } : {};
  return request(sistema.servidor).put(`/api/produtos/${id}/foto`).set({ ...LOCAL, 'Content-Type': 'image/jpeg', ...cookie, ...headers }).serialize((x) => x).send(montarJpeg());
};

// Tudo que existe nas rotas novas, com um corpo que o admin conseguiria usar.
function todasAsChamadas(produto, unidade) {
  const dados = { nome: 'Invasor', disponivel: true, unidades: [item(unidade, true)] };
  return [
    ['get', '/unidades'], ['post', '/unidades', { nome: 'Invasora' }], ['patch', `/unidades/${unidade.id}`, { nome: 'Invasora' }],
    ['get', '/produtos'], ['get', `/produtos/${produto.id}`], ['post', '/produtos', dados], ['put', `/produtos/${produto.id}`, { ...dados, versao: 1 }],
    ['patch', `/produtos/${produto.id}`, { ativo: false }], ['delete', `/produtos/${produto.id}/foto`],
  ];
}

describe('13: permissões', () => {
  let produto;
  let unidade;
  beforeAll(async () => {
    unidade = await criarUnidade();
    produto = await criarProduto([item(unidade, true)]);
    produto = (await enviarFoto(pessoas.admin, produto.id)).body.data.produto;
  });

  test.each([['ninguem', 401, 'SEM_SESSAO'], ['cliente', 403, 'SEM_PERMISSAO'], ['funcionario', 403, 'SEM_PERMISSAO']])(
    '%s não lê nem grava nada, com pedidos que o admin conseguiria fazer, e só vê o arquivo da foto',
    async (quem, status, code) => {
      const antes = await fotografia();
      for (const [metodo, url, dados] of todasAsChamadas(produto, unidade)) {
        const res = await pessoas[quem].chamar(metodo, url, dados);
        expect([metodo, url, ...erroDe(res)]).toEqual([metodo, url, status, code, undefined]);
        expect(JSON.stringify(res.body)).not.toContain(produto.nome);
      }
      expect(erroDe(await enviarFoto(pessoas[quem], produto.id))).toEqual([status, code, undefined]);
      expect(await fotografia()).toBe(antes);
      const foto = await pessoas[quem].chamar('get', produto.fotoUrl.replace('/api', ''));
      expect([foto.status, foto.headers['content-type']]).toEqual([200, 'image/jpeg']);
    }
  );

  test('a lista de chamadas acima cobre todas as rotas novas, e nenhuma apaga unidade, produto ou vínculo', async () => {
    const rotas = ROTAS.filter(([caminho]) => ['/unidades', '/produtos', '/fotos'].includes(caminho)).flatMap(([caminho, router]) =>
      router.stack.flatMap(({ route }) => [...new Set(route.stack.map(({ method }) => method))].map((m) => `${m} ${caminho}${route.path}`.replace(/\/$/, '')))
    );
    // A foto da entrega e a do comprovante são privadas, e são conferidas em `entregas.test.js` e `comprovantes.test.js`.
    expect(rotas.filter((rota) => !['get /fotos/entregas/:fotoId', 'get /fotos/comprovantes/:id'].includes(rota)).sort()).toEqual([
      'delete /produtos/:id/foto', 'get /fotos/produtos/:arquivo', 'get /produtos', 'get /produtos/:id', 'get /unidades', 'patch /produtos/:id',
      'patch /unidades/:id', 'post /produtos', 'post /unidades', 'put /produtos/:id', 'put /produtos/:id/foto',
    ]);
    const antes = await fotografia();
    for (const url of ['/unidades', `/unidades/${unidade.id}`, '/produtos', `/produtos/${produto.id}`, `/produtos/${produto.id}/unidades/${unidade.id}`, produto.fotoUrl.replace('/api', '')]) {
      expect([url, ...erroDe(await pessoas.admin.chamar('delete', url))]).toEqual([url, 404, 'ROTA_NAO_ENCONTRADA', undefined]);
    }
    expect(await fotografia()).toBe(antes);
  });

  test('admin desativado perde o acesso na chamada seguinte', async () => {
    const socio = await sistema.dentro({ nome: 'Sócio', telefone: '10900000010', papel: 'admin' });
    expect((await socio.chamar('get', '/produtos')).status).toBe(200);
    await sql("update perfis set ativo = false where telefone = '10900000010'");
    for (const [metodo, url, dados] of todasAsChamadas(produto, unidade)) {
      expect([metodo, url, (await socio.chamar(metodo, url, dados)).status]).toEqual([metodo, url, 401]);
    }
  });

  test('no banco, app_leitura não grava, não apaga e não executa chave_do_nome, com nenhum dos papéis', async () => {
    const antes = await fotografia();
    const proibidos = [
      "insert into unidades (nome) values ('X')", "insert into produtos (nome) values ('X')", 'update unidades set ativo = false', 'update produtos set versao = 9',
      'delete from produto_unidades', 'delete from produtos', 'delete from unidades', 'truncate produtos cascade', "select chave_do_nome('x')",
    ];
    for (const papel of ['admin', 'funcionario', 'cliente']) {
      for (const texto of proibidos) {
        // `begin read only` já recusaria: aqui a transação aceita escrita, para sobrar só a permissão.
        const db = await banco.pool.connect();
        try {
          await db.query('begin');
          await db.query('set local role app_leitura');
          await db.query("select set_config('app.usuario_id', $1, true)", [ids[papel]]);
          await expect(db.query(texto)).rejects.toMatchObject({ code: '42501' });
        } finally {
          await db.query('rollback');
          db.release();
        }
      }
    }
    expect(await fotografia()).toBe(antes);
  });
});

test('14: as leituras rodam como app_leitura, só leitura, com o usuário da sessão', async () => {
  const produto = await criarProduto([item(await criarUnidade(), true)]);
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
            consultas.push([texto.trim().replace(/\s+/g, ' ').slice(0, 60), valores]);
            return alvo.query(texto, valores);
          };
        },
      });
    },
  };
  try {
    for (const url of ['/unidades', '/produtos', `/produtos/${produto.id}`]) {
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
  // E, sem um usuário conhecido, o banco não devolve nada.
  const { rows } = await lerComo(pool, randomUUID(), (db) => db.query('select id from produtos union all select id from unidades union all select id from produto_unidades'));
  expect(rows).toEqual([]);
});

test('15: nenhuma escrita vale sem Origin ou vinda de outro site, nem a foto', async () => {
  const unidade = await criarUnidade();
  const produto = await criarProduto([item(unidade, true)]);
  const antes = await fotografia();
  for (const Origin of [undefined, 'https://site.exemplo', 'null']) {
    const headers = { Host: 'localhost', Cookie: `sessao=${pessoas.admin.cookies.sessao}`, ...(Origin && { Origin }) };
    for (const [metodo, url, dados] of todasAsChamadas(produto, unidade).filter(([m]) => m !== 'get')) {
      const res = await request(sistema.servidor)[metodo](`/api${url}`).set(headers).send(dados);
      expect([metodo, url, ...erroDe(res)]).toEqual([metodo, url, 403, 'ORIGEM_RECUSADA', undefined]);
    }
    const foto = await request(sistema.servidor).put(`/api/produtos/${produto.id}/foto`).set({ ...headers, 'Content-Type': 'image/jpeg' }).send(montarJpeg());
    expect(erroDe(foto)).toEqual([403, 'ORIGEM_RECUSADA', undefined]);
  }
  expect(await fotografia()).toBe(antes);
});

describe('2: nomes repetidos', () => {
  // O mesmo nome, escrito de outros jeitos, também com caractere que não aparece na tela.
  const jeitos = (n) => [`pé de moça ${n}`, `PE DE MOCA ${n}`, `Pe\u0301 de Moc\u0327a ${n}`, `  Pé   de Moça  ${n} `, `Pé\u200b de Moça ${n}\u200e`, `P\u00adé de Moça\u00a0${n}`];

  test.each(['unidades', 'produtos'])('%s: ao criar e ao renomear, contra ativo e contra desativado', async (tipo) => {
    const kg = await criarUnidade();
    const dados = (nome) => (tipo === 'unidades' ? { nome } : corpo([item(kg, true)], { nome }));
    const criar = (nome) => pessoas.admin.chamar('post', `/${tipo}`, dados(nome));
    const n = (ultimo += 1);
    const coisa = tipo === 'unidades' ? 'unidade' : 'produto';
    const original = (await criar(`Pé de Moça ${n}`)).body.data[coisa];
    const outro = (await criar(novo('Outro'))).body.data[coisa];
    const renomear = (nome) =>
      tipo === 'unidades' ? pessoas.admin.chamar('patch', `/unidades/${outro.id}`, { nome }) : pessoas.admin.chamar('put', `/produtos/${outro.id}`, { ...dados(nome), versao: 1 });
    const antes = await fotografia();
    for (const nome of jeitos(n)) {
      expect([nome, ...erroDe(await criar(nome))]).toEqual([nome, 409, 'NOME_REPETIDO', 'nome']);
      expect([nome, ...erroDe(await renomear(nome))]).toEqual([nome, 409, 'NOME_REPETIDO', 'nome']);
    }
    expect(await fotografia()).toBe(antes);
    await ativar(tipo, original, false);
    const mensagens = { unidades: 'Já existe uma unidade desativada com este nome. Reative em vez de criar outra.', produtos: 'Já existe um produto desativado com este nome. Reative em vez de criar outro.' };
    expect((await criar(`pe de moca ${n}`)).body.error.message).toBe(mensagens[tipo]);
  });

  test('dez criações e dez trocas de nome ao mesmo tempo, cada uma com uma escrita, deixam uma só', async () => {
    const kg = await criarUnidade();
    for (const tipo of ['unidades', 'produtos']) {
      const n = (ultimo += 1);
      const escritas = Array.from({ length: 10 }, (_, i) => jeitos(n)[i % 6]);
      const dados = (nome) => (tipo === 'unidades' ? { nome } : corpo([item(kg, true)], { nome }));
      const conferir = async (respostas) => {
        expect(respostas.map((r) => r.status).sort()).toEqual([expect.any(Number), ...Array(9).fill(409)]);
        for (const r of respostas.filter((x) => x.status === 409)) expect(erroDe(r)).toEqual([409, 'NOME_REPETIDO', 'nome']);
        expect(await sql(`select 1 from ${tipo} where chave_do_nome(nome) = chave_do_nome($1)`, [`pé de moça ${n}`])).toHaveLength(1);
      };
      await conferir(await Promise.all(escritas.map((nome) => pessoas.admin.chamar('post', `/${tipo}`, dados(nome)))));
      // Libera o nome e disputa de novo, agora renomeando dez que já existem.
      await sql(`update ${tipo} set nome = $2 where chave_do_nome(nome) = chave_do_nome($1)`, [`pé de moça ${n}`, novo('Livre')]);
      const outros = [];
      for (let i = 0; i < 10; i += 1) outros.push((await pessoas.admin.chamar('post', `/${tipo}`, dados(novo('Troca')))).body.data);
      await conferir(await Promise.all(escritas.map((nome, i) => {
        const { id } = outros[i].unidade ?? outros[i].produto;
        return tipo === 'unidades' ? pessoas.admin.chamar('patch', `/unidades/${id}`, { nome }) : pessoas.admin.chamar('put', `/produtos/${id}`, { ...dados(nome), versao: 1 });
      })));
    }
  });

  test('só a escrita do próprio nome pode mudar, e resposta perdida ao criar não duplica', async () => {
    const kg = await criarUnidade();
    const nome = novo('abóbora');
    const produto = await criarProduto([item(kg, true)], { nome });
    const res = await pessoas.admin.chamar('put', `/produtos/${produto.id}`, corpo([item(kg, true)], { nome: nome.toUpperCase(), versao: 1 }));
    expect(res.body.data.produto.nome).toBe(nome.toUpperCase());
    expect(erroDe(await pessoas.admin.chamar('post', '/produtos', corpo([item(kg, true)], { nome })))).toEqual([409, 'NOME_REPETIDO', 'nome']);
    // Resposta perdida ao editar: repetir não grava duas vezes.
    expect(erroDe(await pessoas.admin.chamar('put', `/produtos/${produto.id}`, corpo([item(kg, true)], { nome, versao: 1 })))).toEqual([409, 'PRODUTO_MUDOU', undefined]);
  });
});

describe('5 e 6: unidade em uso', () => {
  test('em uso só por desativado é aceito; produto tirado da unidade não conta', async () => {
    const [caixa, kg] = [await criarUnidade(), await criarUnidade()];
    const produto = await criarProduto([item(caixa, true)], { nome: novo('Zimbro') });
    const recusa = await ativar('unidades', caixa, false);
    expect([...erroDe(recusa), recusa.body.error.message]).toEqual([409, 'UNIDADE_EM_USO', undefined, `${produto.nome} usa esta unidade. Troque a unidade dele antes de desativar.`]);
    // Renomear e desativar juntos: se um é recusado, o outro também não vale.
    expect((await pessoas.admin.chamar('patch', `/unidades/${caixa.id}`, { nome: novo('Meio'), ativo: false })).status).toBe(409);
    expect((await sql('select nome, ativo from unidades where id = $1', [caixa.id]))[0]).toEqual({ nome: caixa.nome, ativo: true });
    await ativar('produtos', produto, false);
    expect((await ativar('unidades', caixa, false)).status).toBe(200);
    expect(erroDe(await ativar('produtos', produto, true))).toEqual([409, 'UNIDADE_INATIVA', 'unidades']);
    // Trocar a unidade do desativado e então reativar funciona.
    expect((await pessoas.admin.chamar('put', `/produtos/${produto.id}`, corpo([item(kg, true)], { nome: produto.nome, versao: 1 }))).body.data.produto.ativo).toBe(false);
    expect((await ativar('produtos', produto, true)).status).toBe(200);
  });

  // Segura a linha da unidade até as duas chamadas estarem paradas nela: a corrida acontece sempre, na ordem pedida, sem sorte.
  async function disputar(unidade, primeira, segunda) {
    const trava = await banco.pool.connect();
    const paradas = async (quantas) => {
      const prazo = Date.now() + 5000;
      for (;;) {
        const [{ n }] = await sql("select count(*)::int n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'");
        if (n === quantas) return;
        if (Date.now() > prazo) throw new Error(`${n} de ${quantas} chamadas esperando a unidade.`);
      }
    };
    try {
      await trava.query('begin');
      await trava.query('select 1 from unidades where id = $1 for update', [unidade.id]);
      const a = primeira();
      await paradas(1);
      const b = segunda();
      await paradas(2);
      await trava.query('commit');
      return await Promise.all([a, b]);
    } finally {
      trava.release(true);
    }
  }

  test.each(['criar', 'editar', 'reativar'])('%s o produto contra desativar a unidade: nunca ficam os dois, em nenhuma ordem', async (acao) => {
    const kg = await criarUnidade();
    for (const salvarAntes of [true, false, true, false]) {
      const caixa = await criarUnidade();
      let salvar = () => pessoas.admin.chamar('post', '/produtos', corpo([item(kg, true), item(caixa)]));
      if (acao !== 'criar') {
        const produto = await criarProduto([item(acao === 'editar' ? kg : caixa, true)]);
        if (acao === 'reativar') await ativar('produtos', produto, false);
        salvar = acao === 'editar'
          ? () => pessoas.admin.chamar('put', `/produtos/${produto.id}`, corpo([item(kg, true), item(caixa)], { versao: 1 }))
          : () => ativar('produtos', produto, true);
      }
      const desativar = () => ativar('unidades', caixa, false);
      const respostas = await (salvarAntes ? disputar(caixa, salvar, desativar) : disputar(caixa, desativar, salvar));
      expect(respostas.map((r) => r.body.error?.code ?? 'ok')).toEqual(['ok', salvarAntes ? 'UNIDADE_EM_USO' : 'UNIDADE_INATIVA']);
      expect(await ativoComUnidadeDesativada()).toEqual([]);
    }
  });
});

describe('7 a 12: dados do produto', () => {
  test('8: tirar e pôr de volta a unidade mantém o vínculo, os preços, os itens e o total das notas', async () => {
    const proprio = await criarBanco();
    let outro;
    try {
      const { links } = await criarExemplo({ ...env.db, database: proprio.nome });
      outro = await ligar(proprio);
      const admin = outro.navegador();
      expect((await admin.chamar('post', '/convites/usar', { token: tokenDe(links[0]), senha: SENHA })).status).toBe(200);
      const ler = async (texto) => (await proprio.pool.query(texto)).rows;
      const foto = async () => [
        await ler('select id, produto_id, unidade_id, conteudo, principal, ativo from produto_unidades order by id'), await ler('select * from precos order by id'),
        await ler('select * from pedido_itens order by id'), await ler('select numero, total, saldo, situacao_pagamento from notas_resumo order by numero'),
      ];
      const antes = await foto();
      const { produtos } = (await admin.chamar('get', '/produtos')).body.data;
      expect(produtos.map((p) => [p.nome, p.fotoUrl])).toEqual([['Alface crespa', null], ['Batata lavada', null], ['Couve manteiga', null], ['Rúcula', null], ['Tomate italiano', null]]);
      const tomate = produtos.at(-1);
      const salvar = async (unidades, versao) => {
        const res = await admin.chamar('put', `/produtos/${tomate.id}`, { nome: tomate.nome, categoria: tomate.categoria, disponivel: true, versao, unidades });
        expect(res.status).toBe(200);
      };
      const enviar = (u, principal = u.principal) => ({ unidadeId: u.unidadeId, principal, ...(u.conteudo && { conteudo: u.conteudo }) });
      const [caixa, kg] = tomate.unidades;
      await salvar([enviar(kg, true)], 1);
      const semCaixa = await foto();
      expect(semCaixa.slice(1)).toEqual(antes.slice(1));
      expect(semCaixa[0].filter((v) => !v.ativo)).toHaveLength(1);
      await salvar([enviar(kg, true), enviar(caixa, false)], 2);
      await salvar([enviar(kg, false), enviar(caixa, true)], 3);
      expect(await foto()).toEqual(antes);
    } finally {
      await outro?.desligar();
      await proprio.apagar();
    }
  });

  test('9: dez edições ao mesmo tempo com a mesma versão: uma grava, e as outras não mudam nada', async () => {
    const [kg, caixa] = [await criarUnidade(), await criarUnidade()];
    const { id } = await criarProduto([item(kg, true)]);
    const respostas = await Promise.all(
      Array.from({ length: 10 }, (_, i) => pessoas.admin.chamar('put', `/produtos/${id}`, corpo([item(i % 2 ? kg : caixa, true, `${i} kg`)], { nome: novo('Corrida'), categoria: `C${i}`, versao: 1 })))
    );
    expect(respostas.map((r) => r.status).sort()).toEqual([200, ...Array(9).fill(409)]);
    for (const r of respostas.filter((x) => x.status === 409)) expect(r.body.error).toEqual({ code: 'PRODUTO_MUDOU', message: 'Este produto mudou depois que você abriu. Veja como ficou antes de salvar.' });
    const salvo = respostas.find((r) => r.status === 200).body.data.produto;
    expect(salvo.versao).toBe(2);
    expect((await pessoas.admin.chamar('get', `/produtos/${id}`)).body.data.produto).toEqual(salvo);
  });

  test('desativar, reativar e trocar a foto não mudam a versão de quem está editando', async () => {
    const kg = await criarUnidade();
    const { id } = await criarProduto([item(kg, true)]);
    await ativar('produtos', { id }, false);
    await ativar('produtos', { id }, false);
    await ativar('produtos', { id }, true);
    await enviarFoto(pessoas.admin, id);
    const res = await pessoas.admin.chamar('put', `/produtos/${id}`, corpo([item(kg, true)], { versao: 1 }));
    expect([res.status, res.body.data.produto.versao, res.body.data.produto.fotoUrl]).toEqual([200, 2, expect.stringContaining('/api/fotos/produtos/')]);
  });

  test('11: "folhas" vira "Folhas", também a partir de um produto desativado', async () => {
    const kg = await criarUnidade();
    const sufixo = novo('x');
    const primeiro = await criarProduto([item(kg, true)], { categoria: `Folhas ${sufixo}` });
    await ativar('produtos', primeiro, false);
    for (const categoria of [`folhas ${sufixo}`, ` FOLHAS  ${sufixo}`, `Fo\u200blhas ${sufixo}`]) {
      expect((await criarProduto([item(kg, true)], { categoria })).categoria).toBe(`Folhas ${sufixo}`);
    }
  });

  test('7 e 12: tipo errado, desconhecido, longo ou de controle é recusado no campo certo e nada muda', async () => {
    const kg = await criarUnidade();
    const produto = await criarProduto([item(kg, true)]);
    const antes = await fotografia();
    const obj = item(kg, true);
    const casos = [
      [{ nome: undefined }, 'CAMPO_OBRIGATORIO', 'nome'], [{ nome: '' }, 'CAMPO_OBRIGATORIO', 'nome'], [{ nome: '\u200b\u3164 ' }, 'CAMPO_OBRIGATORIO', 'nome'],
      [{ nome: 5 }, 'CAMPO_INVALIDO', 'nome'], [{ nome: null }, 'CAMPO_INVALIDO', 'nome'], [{ nome: ['a'] }, 'CAMPO_INVALIDO', 'nome'], [{ nome: '...' }, 'CAMPO_INVALIDO', 'nome'],
      [{ nome: 'a\tb' }, 'CAMPO_INVALIDO', 'nome'], [{ nome: 'a\u0000b' }, 'CAMPO_INVALIDO', 'nome'], [{ nome: 'a\u0085b' }, 'CAMPO_INVALIDO', 'nome'],
      [{ nome: 'x'.repeat(81) }, 'TEXTO_LONGO', 'nome'], [{ categoria: 'x'.repeat(41) }, 'TEXTO_LONGO', 'categoria'], [{ categoria: 7 }, 'CAMPO_INVALIDO', 'categoria'],
      [{ categoria: null }, 'CAMPO_INVALIDO', 'categoria'], [{ categoria: '!!' }, 'CAMPO_INVALIDO', 'categoria'],
      [{ disponivel: undefined }, 'CAMPO_OBRIGATORIO', 'disponivel'], [{ disponivel: 1 }, 'CAMPO_INVALIDO', 'disponivel'], [{ disponivel: 'true' }, 'CAMPO_INVALIDO', 'disponivel'],
      [{ unidades: undefined }, 'CAMPO_OBRIGATORIO', 'unidades'], [{ unidades: {} }, 'CAMPO_INVALIDO', 'unidades'], [{ unidades: 'kg' }, 'CAMPO_INVALIDO', 'unidades'],
      [{ unidades: [null] }, 'CAMPO_INVALIDO', 'unidades'], [{ unidades: ['x'] }, 'CAMPO_INVALIDO', 'unidades'], [{ unidades: [[obj]] }, 'CAMPO_INVALIDO', 'unidades'],
      [{ unidades: [{ ...obj, preco: 1 }] }, 'CAMPO_DESCONHECIDO', 'unidades'], [{ unidades: [{ unidadeId: kg.id }] }, 'CAMPO_OBRIGATORIO', 'unidades'],
      [{ unidades: [{ ...obj, principal: 'sim' }] }, 'CAMPO_INVALIDO', 'unidades'], [{ unidades: [{ ...obj, conteudo: 20 }] }, 'CAMPO_INVALIDO', 'unidades'],
      [{ unidades: [{ ...obj, conteudo: '20\nkg' }] }, 'CAMPO_INVALIDO', 'unidades'], [{ unidades: [{ ...obj, conteudo: 'x'.repeat(31) }] }, 'TEXTO_LONGO', 'unidades'],
      [{ unidades: [{ ...obj, unidadeId: '' }] }, 'CAMPO_OBRIGATORIO', 'unidades'], [{ unidades: [{ ...obj, unidadeId: "'; drop table produtos; --" }] }, 'CAMPO_INVALIDO', 'unidades'],
      [{ ativo: false }, 'CAMPO_DESCONHECIDO', undefined], [{ fotoPath: 'produtos/x.jpg' }, 'CAMPO_DESCONHECIDO', undefined], [{ id: randomUUID() }, 'CAMPO_DESCONHECIDO', undefined],
    ];
    for (const [dados, ...esperado] of casos) {
      expect([dados, ...erroDe(await pessoas.admin.chamar('post', '/produtos', { ...corpo([obj]), ...dados }))]).toEqual([dados, 400, ...esperado]);
      expect([dados, ...erroDe(await pessoas.admin.chamar('put', `/produtos/${produto.id}`, { ...corpo([obj], { versao: 1 }), ...dados }))]).toEqual([dados, 400, ...esperado]);
    }
    for (const versao of [undefined, '1', 1.5, null]) {
      const [status, , field] = erroDe(await pessoas.admin.chamar('put', `/produtos/${produto.id}`, corpo([obj], { versao })));
      expect([versao, status, field]).toEqual([versao, 400, 'versao']);
    }
    for (const dados of [{}, { ativo: 'false' }, { ativo: null }, { ativo: true, nome: 'x' }]) expect((await pessoas.admin.chamar('patch', `/produtos/${produto.id}`, dados)).status).toBe(400);
    for (const dados of [{}, { ativo: 0 }, { nome: '' }, { nome: 'x'.repeat(31) }, { nome: 'a\nb' }, { nome: '-' }, { id: 1 }, [], undefined]) {
      expect([dados, (await pessoas.admin.chamar('patch', `/unidades/${kg.id}`, dados)).status]).toEqual([dados, 400]);
      if (dados?.ativo === undefined) expect([dados, (await pessoas.admin.chamar('post', '/unidades', dados)).status]).toEqual([dados, 400]);
    }
    expect(await fotografia()).toBe(antes);
    // No limite exato, passa.
    const cheio = await criarProduto([{ ...obj, conteudo: 'c'.repeat(30) }], { nome: novo('n').padEnd(80, 'n'), categoria: novo('c').padEnd(40, 'c') });
    expect([cheio.nome.length, cheio.categoria.length, cheio.unidades[0].conteudo.length]).toEqual([80, 40, 30]);
    // Texto que parece código fica como texto.
    const nome = `${novo('<b>Uva</b>')} '; drop table produtos; -- %_\\`;
    expect((await criarProduto([item(kg, true)], { nome })).nome).toBe(nome);
  });

  test('escrita em produto e unidade que não existem responde 404 e não cria nada', async () => {
    const kg = await criarUnidade();
    const antes = await fotografia();
    for (const id of ['x', randomUUID(), `${randomUUID()}'`, '..%2f']) {
      for (const [metodo, url, dados] of [
        ['put', `/produtos/${id}`, corpo([item(kg, true)], { versao: 1 })], ['patch', `/produtos/${id}`, { ativo: true }], ['delete', `/produtos/${id}/foto`], ['patch', `/unidades/${id}`, { ativo: false }],
      ]) {
        expect([metodo, url, (await pessoas.admin.chamar(metodo, url, dados)).status]).toEqual([metodo, url, 404]);
      }
    }
    expect(await fotografia()).toBe(antes);
  });
});
