// Fatia 1.3a, critérios 1 a 3: o catálogo pela API e direto no banco, com preço conferido por outra conta, permissões e uso simultâneo.
const { randomUUID } = require('crypto');
const env = require('../src/config/env');
const { criarExemplo } = require('../src/config/exemplo');
const { lerComo } = require('../src/config/transacao');
const catalogoModel = require('../src/models/catalogoModel');
const { ROTAS } = require('../src/routes');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, SENHA, ligar } = require('./loginApoio');

const DIA = 24 * 60 * 60 * 1000;
const relogio = { agora: Date.now() };
let banco;
let sistema;
const pessoas = {};
const ids = {};
const lojas = {};
const telefones = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

let ultimo = 0;
const novo = (nome) => `${nome} ${(ultimo += 1)}`;
const erroDe = ({ status, body }) => [status, body.error?.code];

async function entrarNaLoja(quem, clienteId) {
  telefones[quem] = `1094000${String((ultimo += 1)).padStart(4, '0')}`;
  pessoas[quem] = await sistema.dentro({ nome: `Pessoa ${quem}`, telefone: telefones[quem], papel: 'cliente', clienteId });
  ids[quem] = await sistema.idDe(telefones[quem]);
}
beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  pessoas.ninguem = sistema.navegador();
  ids.admin = (await sql("select id from perfis where papel = 'admin'"))[0].id;
  ids.funcionario = await sistema.idDe(FUNCIONARIO.telefone);
  for (const dono of ['A', 'B']) {
    lojas[dono] = (await sql('insert into clientes (nome, telefone, documento) values ($1, $2, $3) returning id', [`Loja ${dono}`, '1032345678', `SEGREDO-${dono}`]))[0].id;
    await entrarNaLoja(dono, lojas[dono]);
  }
  // Outra pessoa da loja A.
  await entrarNaLoja('A2', lojas.A);
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});

const unidade = async (nome) => (await sql('select id from unidades where nome = $1', [nome]))[0].id;
// Cadastrado pelo admin, pela API. A primeira unidade é a principal.
async function criarProduto(nome, unidades = ['Kg'], dados = {}) {
  const res = await pessoas.admin.chamar('post', '/produtos', {
    nome, disponivel: true, ...dados,
    unidades: await Promise.all(unidades.map(async (u, i) => ({ unidadeId: await unidade(u), principal: i === 0 }))),
  });
  expect(res.status).toBe(201);
  const { produto } = res.body.data;
  const vinculos = await sql('select v.id, u.nome from produto_unidades v join unidades u on u.id = v.unidade_id where produto_id = $1', [produto.id]);
  return { ...produto, vinculo: Object.fromEntries(vinculos.map((v) => [v.nome, v.id])) };
}
const precificar = (vinculo, valor, { loja = null, em = relogio.agora - DIA } = {}) =>
  sql('insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por) values ($1, $2, $3, $4, $5)', [
    vinculo, loja && lojas[loja], valor, new Date(em), ids.admin,
  ]);
async function ver(quem) {
  const res = await pessoas[quem].chamar('get', '/catalogo');
  expect([quem, res.status]).toEqual([quem, 200]);
  return res.body.data.produtos;
}
const achar = async (quem, { id }) => (await ver(quem)).find((p) => p.id === id);
const precosDe = (produtos) => Object.fromEntries(produtos.flatMap((p) => p.unidades.map((u) => [u.produtoUnidadeId, u.precoCentavos])));

describe('1: o que aparece', () => {
  test('o que o admin muda vale na consulta seguinte: em falta, unidade retirada, desativado e reativado', async () => {
    const nome = novo('Abobrinha');
    const produto = await criarProduto(nome, ['Kg', 'Caixa'], { categoria: 'Legumes' });
    const naTela = { id: produto.id, nome, categoria: 'Legumes', fotoUrl: null, disponivel: true };
    const kg = { produtoUnidadeId: produto.vinculo.Kg, nome: 'Kg', conteudo: null, aceitaFracao: true, precoCentavos: null };
    const caixa = { produtoUnidadeId: produto.vinculo.Caixa, nome: 'Caixa', conteudo: null, aceitaFracao: false, precoCentavos: null };
    expect(await achar('A', produto)).toEqual({ ...naTela, unidades: [kg, caixa] });

    // A caixa vira a principal e ganha conteúdo; o produto fica em falta.
    const editar = async (versao, dados) => {
      const res = await pessoas.admin.chamar('put', `/produtos/${produto.id}`, { nome, categoria: 'Legumes', versao, ...dados });
      expect(res.status).toBe(200);
      return res.body.data.produto.versao;
    };
    const [idKg, idCaixa] = [await unidade('Kg'), await unidade('Caixa')];
    const versao = await editar(produto.versao, {
      disponivel: false, unidades: [{ unidadeId: idKg, principal: false }, { unidadeId: idCaixa, conteudo: '20 kg', principal: true }],
    });
    expect(await achar('A', produto)).toEqual({ ...naTela, disponivel: false, unidades: [{ ...caixa, conteudo: '20 kg' }, kg] });
    await editar(versao, { disponivel: true, unidades: [{ unidadeId: idKg, principal: true }] });
    expect((await achar('A', produto)).unidades).toEqual([kg]);

    for (const [ativo, esperado] of [[false, undefined], [true, nome]]) {
      expect((await pessoas.admin.chamar('patch', `/produtos/${produto.id}`, { ativo })).status).toBe(200);
      expect((await achar('A', produto))?.nome).toBe(esperado);
    }
  });

  test('sem a principal ativa, mostra as que sobram; sem nenhuma, o produto não aparece', async () => {
    const produto = await criarProduto(novo('Berinjela'), ['Saco', 'Molho', 'Bandeja']);
    const nomes = async () => (await achar('A', produto))?.unidades.map((u) => u.nome);
    expect(await nomes()).toEqual(['Saco', 'Bandeja', 'Molho']);
    await sql('update produto_unidades set ativo = false where id = $1', [produto.vinculo.Saco]);
    expect(await nomes()).toEqual(['Bandeja', 'Molho']);
    // A própria unidade desativada, mesmo com o vínculo ativo.
    await sql("update unidades set ativo = false where nome = 'Bandeja'");
    try {
      expect(await nomes()).toEqual(['Molho']);
      await sql('update produto_unidades set ativo = false where id = $1', [produto.vinculo.Molho]);
      expect(await nomes()).toBeUndefined();
    } finally {
      await sql("update unidades set ativo = true where nome = 'Bandeja'");
    }
  });

  test('ordem do português, sem separar maiúscula nem acento, e igual em toda consulta', async () => {
    const marca = novo('Ordem');
    const nomes = ['Zimbro', 'água', 'Abacaxi', 'Árvore', 'cebola', 'Caqui', 'Çaí', 'Êxtase', 'espinafre'];
    for (const nome of nomes) await criarProduto(`${nome} ${marca}`);
    const lidos = async () => (await ver('A')).filter((p) => p.nome.endsWith(marca)).map((p) => p.nome.replace(` ${marca}`, ''));
    const esperado = ['Abacaxi', 'água', 'Árvore', 'Çaí', 'Caqui', 'cebola', 'espinafre', 'Êxtase', 'Zimbro'];
    expect(await lidos()).toEqual(esperado);
    expect(await lidos()).toEqual(esperado);
  });

  test('a resposta só tem os campos da tela e não fica guardada no navegador', async () => {
    const produto = await criarProduto(novo('Campos'), ['Kg', 'Caixa']);
    await precificar(produto.vinculo.Kg, '12.34', { loja: 'A' });
    const res = await pessoas.A.chamar('get', '/catalogo');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(Object.keys(res.body).sort()).toEqual(['data', 'success']);
    expect(Object.keys(res.body.data)).toEqual(['produtos']);
    for (const p of res.body.data.produtos) {
      expect(Object.keys(p).sort()).toEqual(['categoria', 'disponivel', 'fotoUrl', 'id', 'nome', 'unidades']);
      for (const u of p.unidades) expect(Object.keys(u).sort()).toEqual(['aceitaFracao', 'conteudo', 'nome', 'precoCentavos', 'produtoUnidadeId']);
    }
    for (const segredo of [lojas.A, lojas.B, ids.A, ids.admin, 'SEGREDO', 'Loja', 'versao', 'foto_path', 'valido']) expect(res.text).not.toContain(segredo);
  });
});

describe('2: preço', () => {
  // A regra escrita de novo, linha a linha: o do cliente primeiro; entre os que já começaram, o mais novo.
  const vigente = (linhas, loja) => {
    const valendo = linhas.filter((l) => l.em <= relogio.agora);
    const maisNovo = (de) => valendo.filter((l) => l.loja === de).sort((a, b) => b.em - a.em)[0];
    return (maisNovo(loja) ?? maisNovo(null))?.centavos ?? null;
  };

  test('300 combinações de geral, de A, de B, zero, futuro e vários no tempo batem com outra conta', async () => {
    const { rows: [{ id: produtoId }] } = await banco.pool.query("insert into produtos (nome) values ('Sorteio') returning id");
    const nomes = Array.from({ length: 300 }, (_, i) => `Sorteada ${i}`);
    const vinculos = await sql(
      `with u as (insert into unidades (nome) select unnest($2::text[]) returning id)
       insert into produto_unidades (produto_id, unidade_id) select $1, id from u returning id`,
      [produtoId, nomes]
    );
    // Sorteio repetível.
    let semente = 20261227;
    const sortear = (n) => (semente = (semente * 48271) % 2147483647) % n;
    const casos = vinculos.map(({ id }) => ({
      id,
      // Datas todas diferentes dentro do mesmo item: empate não tem regra.
      linhas: Array.from({ length: sortear(6) }, (_, i) => ({
        loja: [null, 'A', 'B'][sortear(3)], centavos: [0, 1, 29, 10, 7510, 999999999999][sortear(6)] + (sortear(2) ? 0 : i), em: relogio.agora + (sortear(13) - 8) * DIA + i,
      })),
    }));
    const linhas = casos.flatMap(({ id, linhas: l }) => l.map((x) => ({ id, ...x })))
      .map((l) => ({ ...l, centavos: Math.min(l.centavos, 999999999999) }));
    casos.forEach((caso) => (caso.linhas = linhas.filter((l) => l.id === caso.id)));
    await sql(
      `insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por)
       select v, c, n::numeric / 100, d, $5 from unnest($1::uuid[], $2::uuid[], $3::bigint[], $4::timestamptz[]) as t(v, c, n, d)`,
      [linhas.map((l) => l.id), linhas.map((l) => l.loja && lojas[l.loja]), linhas.map((l) => l.centavos), linhas.map((l) => new Date(l.em)), ids.admin]
    );
    const antes = relogio.agora;
    try {
      // Hoje e daqui a 3 dias, quando parte dos futuros já vale.
      for (const dias of [0, 3]) {
        relogio.agora = antes + dias * DIA;
        for (const [quem, loja] of [['A', 'A'], ['A2', 'A'], ['B', 'B']]) {
          const lido = precosDe(await ver(quem));
          const esperado = Object.fromEntries(casos.map(({ id, linhas: l }) => [id, vigente(l, loja)]));
          expect(Object.fromEntries(casos.map(({ id }) => [id, lido[id]]))).toEqual(esperado);
          // O sorteio cobriu os casos que importam.
          const valores = Object.values(esperado);
          expect([valores.includes(null), valores.includes(0), valores.includes(999999999999)]).toEqual([true, true, true]);
        }
      }
    } finally {
      relogio.agora = antes;
      await sql('update produtos set ativo = false where id = $1', [produtoId]);
    }
  });

  test('preço no mesmo instante de outro: a resposta é sempre a mesma', async () => {
    const { vinculo } = await criarProduto(novo('Empate'));
    for (const valor of ['1.00', '2.00', '3.00']) await precificar(vinculo.Kg, valor);
    const lidos = new Set();
    for (let i = 0; i < 5; i += 1) lidos.add(precosDe(await ver('A'))[vinculo.Kg]);
    expect(lidos.size).toBe(1);
  });

  test('60 consultas de A, A2 e B ao mesmo tempo, com preço mudando: nenhuma recebe o do outro', async () => {
    const { vinculo } = await criarProduto(novo('Disputa'));
    await precificar(vinculo.Kg, '11.11', { loja: 'A' });
    await precificar(vinculo.Kg, '22.22', { loja: 'B' });
    const quem = Array.from({ length: 60 }, (_, i) => ['A', 'B', 'A2'][i % 3]);
    const gravando = Array.from({ length: 10 }, (_, i) => precificar(vinculo.Kg, `33.${10 + i}`));
    const lidos = await Promise.all(quem.map(async (q) => precosDe(await ver(q))[vinculo.Kg]));
    await Promise.all(gravando);
    expect(lidos).toEqual(quem.map((q) => (q === 'B' ? 2222 : 1111)));
  });
});

describe('3: quem pode ler', () => {
  test('sem sessão, 401; equipe, 403; cookie inventado, 401; e não há outra rota além de ler', async () => {
    const { nome } = await criarProduto(novo('Proibido'));
    const falso = sistema.navegador();
    falso.cookies.sessao = 'inventada';
    for (const [quem, esperado] of [
      [pessoas.ninguem, [401, 'SEM_SESSAO']], [falso, [401, 'SEM_SESSAO']], [pessoas.funcionario, [403, 'SEM_PERMISSAO']], [pessoas.admin, [403, 'SEM_PERMISSAO']],
    ]) {
      const res = await quem.chamar('get', `/catalogo?clienteId=${lojas.A}`);
      expect(erroDe(res)).toEqual(esperado);
      expect(res.text).not.toContain(nome);
      const unidades = await quem.chamar('get', '/catalogo/unidades');
      // A equipe também usa as unidades, para pedir pelo cliente.
      if (esperado[0] === 403) expect(unidades.status).toBe(200);
      else expect(erroDe(unidades)).toEqual(esperado);
    }
    const [, router] = ROTAS.find(([caminho]) => caminho === '/catalogo');
    expect(router.stack.map(({ route }) => [route.path, route.stack.map((c) => c.method)])).toEqual([['/', ['get', 'get']], ['/unidades', ['get', 'get']]]);
    for (const caminho of ['/catalogo', '/catalogo/unidades']) {
      for (const metodo of ['post', 'put', 'patch', 'delete']) expect([metodo, ...erroDe(await pessoas.A.chamar(metodo, caminho))]).toEqual([metodo, 404, 'ROTA_NAO_ENCONTRADA']);
    }
  });

  test('pessoa ou cliente desativado perde o catálogo na chamada seguinte, e reativar devolve', async () => {
    const outraPessoaDaLoja = async () => (await pessoas.A2.chamar('get', '/catalogo')).status;
    await sql('update perfis set ativo = false where id = $1', [ids.A]);
    expect(erroDe(await pessoas.A.chamar('get', '/catalogo'))).toEqual([401, 'SEM_SESSAO']);
    expect(await outraPessoaDaLoja()).toBe(200);
    await sql('update perfis set ativo = true where id = $1', [ids.A]);
    expect((await pessoas.A.entrar(telefones.A)).status).toBe(200);

    await sql('update clientes set ativo = false where id = $1', [lojas.A]);
    expect(erroDe(await pessoas.A.chamar('get', '/catalogo'))).toEqual([401, 'SEM_SESSAO']);
    expect(await outraPessoaDaLoja()).toBe(401);
    expect((await pessoas.B.chamar('get', '/catalogo')).status).toBe(200);
    await sql('update clientes set ativo = true where id = $1', [lojas.A]);
    for (const quem of ['A', 'A2']) {
      expect((await pessoas[quem].entrar(telefones[quem], SENHA)).status).toBe(200);
      await ver(quem);
    }
  });

  test('direto no banco: A só lê o preço geral e o próprio, também quando pede o de B; a equipe lê todos', async () => {
    const { vinculo } = await criarProduto(novo('No banco'));
    await precificar(vinculo.Kg, '1.00');
    await precificar(vinculo.Kg, '2.00', { loja: 'A' });
    await precificar(vinculo.Kg, '3.00', { loja: 'B' });
    const lidos = async (usuario, filtro = '', valores = []) =>
      (await lerComo(banco.pool, usuario, (db) => db.query(`select valor from precos where produto_unidade_id = $1 ${filtro} order by valor`, [vinculo.Kg, ...valores]))).rows.map((r) => r.valor);
    expect(await lidos(ids.A)).toEqual(['1.00', '2.00']);
    expect(await lidos(ids.B)).toEqual(['1.00', '3.00']);
    expect(await lidos(ids.A, 'and cliente_id = $2', [lojas.B])).toEqual([]);
    for (const equipe of ['admin', 'funcionario']) expect(await lidos(ids[equipe])).toEqual(['1.00', '2.00', '3.00']);
    expect(await lidos(randomUUID())).toEqual([]);
    for (const comando of ["update precos set valor = 0", 'delete from precos', 'delete from produtos']) {
      await expect(lerComo(banco.pool, ids.A, (db) => db.query(comando))).rejects.toMatchObject({ code: expect.stringMatching(/^(42501|25006)$/) });
    }
  });

  // Duas barreiras independentes: uma continua valendo quando a outra falha.
  test('o RLS barra o preço de B mesmo se a consulta pedir o cliente errado', async () => {
    const { id, vinculo } = await criarProduto(novo('Barreira'));
    await precificar(vinculo.Kg, '3.00', { loja: 'B' });
    const pedirDeB = (usuario) => lerComo(banco.pool, usuario, (db) => catalogoModel.listar(db, { clienteId: lojas.B, agora: new Date(relogio.agora) }));
    const preco = async (usuario) => (await pedirDeB(usuario)).find((p) => p.id === id).unidades[0].precoCentavos;
    expect([await preco(ids.A), await preco(ids.B)]).toEqual([null, 300]);
  });

  test('a leitura passa pela política de cada tabela, e a consulta separa os clientes sem a de preços', async () => {
    const produto = await criarProduto(novo('Política'));
    await precificar(produto.vinculo.Kg, '3.00', { loja: 'B' });
    const TODOS = '(select meu_papel()) is not null';
    for (const tabela of ['produtos', 'produto_unidades', 'unidades']) {
      await sql(`alter policy ler on ${tabela} using (false)`);
      try {
        expect([tabela, await ver('A')]).toEqual([tabela, []]);
      } finally {
        await sql(`alter policy ler on ${tabela} using (${TODOS})`);
      }
    }
    const [{ qual }] = await sql("select qual from pg_policies where tablename = 'precos' and policyname = 'ler'");
    const preco = async (quem) => (await achar(quem, produto)).unidades[0].precoCentavos;
    try {
      await sql('alter policy ler on precos using (false)');
      expect(await preco('B')).toBeNull();
      await sql('alter policy ler on precos using (true)');
      expect([await preco('A'), await preco('B')]).toEqual([null, 300]);
    } finally {
      await sql(`alter policy ler on precos using (${qual})`);
    }
    expect([await preco('A'), await preco('B')]).toEqual([null, 300]);
  });
});

test('banco com erro: 500 com texto fixo, sem detalhe, e a consulta seguinte funciona', async () => {
  const registro = jest.spyOn(console, 'error').mockImplementation(() => {});
  await sql('alter table precos rename to precos_fora');
  try {
    const res = await pessoas.A.chamar('get', '/catalogo');
    expect([res.status, res.body]).toEqual([500, { success: false, error: { code: 'ERRO_INTERNO', message: 'Algo deu errado. Tente de novo.' } }]);
  } finally {
    await sql('alter table precos_fora rename to precos');
    registro.mockRestore();
  }
  await ver('A');
});

test('31: os dados de exemplo, em banco novo e repetidos, dão um catálogo com preço, sem preço e em falta', async () => {
  const outro = await criarBanco();
  let outroSistema;
  try {
    const config = { ...env.db, database: outro.nome };
    await criarExemplo(config);
    const { links } = await criarExemplo(config, { linksParaTodas: true });
    outroSistema = await ligar(outro);
    const catalogos = [];
    for (const link of links.filter((l) => l.papel === 'cliente')) {
      const aparelho = outroSistema.navegador();
      expect((await aparelho.usar(link)).status).toBe(200);
      const res = await aparelho.chamar('get', '/catalogo');
      expect(res.status).toBe(200);
      catalogos.push(res.body.data.produtos);
    }
    expect(catalogos.length).toBeGreaterThan(1);
    for (const produtos of catalogos) {
      const precos = Object.values(precosDe(produtos));
      expect(precos.some((p) => p > 0)).toBe(true);
      expect(precos).toContain(null);
      expect(produtos.some((p) => !p.disponivel)).toBe(true);
    }
  } finally {
    await outroSistema?.desligar();
    await outro.apagar();
  }
});
