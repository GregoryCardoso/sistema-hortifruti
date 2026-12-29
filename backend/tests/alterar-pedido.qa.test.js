// Fatia 1.3c, critérios 23 a 27: proteções desligadas uma a uma, falha no meio da gravação, muita gente ao mesmo tempo e leitura direto no banco.
const { randomUUID } = require('crypto');
const { lerComo } = require('../src/config/transacao');
const notaModel = require('../src/models/notaModel');
const pedidoModel = require('../src/models/pedidoModel');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, ligar } = require('./loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const AMANHA = '2026-12-28';
const relogio = { agora: INICIO };
let banco;
let sistema;
const pessoas = {};
const ids = {};
const lojas = {};
const ruas = {};
const vinculos = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  ids.admin = (await sql("select id from perfis where papel = 'admin'"))[0].id;
  ids.funcionario = await sistema.idDe(FUNCIONARIO.telefone);
  for (const [i, quem] of ['A', 'A2', 'B'].entries()) {
    const loja = quem[0];
    lojas[loja] ??= (await sql('insert into clientes (nome, telefone, documento) values ($1, $2, $3) returning id', [`Loja ${loja}`, `109800000${i}0`, `SEGREDO-${loja}`]))[0].id;
    const telefone = `1097000000${i}`;
    pessoas[quem] = await sistema.dentro({ nome: `Pessoa ${quem}`, telefone, papel: 'cliente', clienteId: lojas[loja] });
    ids[quem] = await sistema.idDe(telefone);
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql('truncate produtos, notas, enderecos cascade');
  for (const loja of ['A', 'B']) ruas[loja] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[loja], `Rua ${loja}`]))[0].id;
  for (const [produto, unidade, preco] of [['Tomate', 'Caixa', 75], ['Batata', 'Kg', 4.99], ['Rúcula', 'Molho', null]]) {
    const [{ id }] = await sql(
      `with p as (insert into produtos (nome) values ($1) returning id)
       insert into produto_unidades (produto_id, unidade_id) select p.id, u.id from p, unidades u where u.nome = $2 returning id`,
      [produto, unidade]
    );
    vinculos[produto] = id;
    if (preco) await sql('insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, $2, $3, $4)', [id, preco, new Date(INICIO - 1000), ids.admin]);
  }
});
afterEach(() => jest.restoreAllMocks());

const TODOS = () => [
  { produtoUnidadeId: vinculos.Tomate, quantidade: 2, precoCentavos: 7500 }, { produtoUnidadeId: vinculos.Batata, quantidade: 2, precoCentavos: 499 },
  { produtoUnidadeId: vinculos['Rúcula'], quantidade: 3 },
];
const enviar = (quem = 'A', dados) => pessoas[quem].chamar('post', '/pedidos', { id: randomUUID(), dataEntrega: AMANHA, enderecoId: ruas[quem[0]], itens: TODOS(), ...dados });
async function pedir(quem, dados) {
  const res = await enviar(quem, dados);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data.pedido;
}
const ver = async (id, quem = 'A') => (await pessoas[quem].chamar('get', `/pedidos/${id}`)).body.data.pedido;
const alterar = (id, dados, quem = 'A') => pessoas[quem].chamar('put', `/pedidos/${id}`, dados);
const cancelar = (id, quem = 'A') => pessoas[quem].chamar('post', `/pedidos/${id}/cancelar`);
// O pedido com as quantidades de `mudar`, pelo nome. `null` tira.
const com = ({ versao, itens }, mudar = {}) => ({
  versao, itens: itens.map(({ id, nome, quantidade }) => ({ id, quantidade: mudar[nome] === undefined ? quantidade : mudar[nome] })).filter((i) => i.quantidade !== null),
});
const codigo = ({ body }) => body.error?.code ?? 'ok';
// Tudo que alterar e cancelar podem mudar.
const retrato = async () => [
  await sql('select id, status, motivo_cancelamento from notas order by id'), await sql('select id, status, versao, observacao from pedidos order by id'),
  await sql('select id, qtd_pedida, qtd_entregue from pedido_itens order by id'), await sql('select id from pedido_versoes order by id'), await sql('select id from nota_historico order by id'),
];

async function esperarPresos(quantos) {
  const fim = Date.now() + 5000;
  while (Date.now() < fim) {
    const presos = await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
    if (presos.length >= quantos) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantos} à espera.`);
}
// Prende a linha, deixa cada um chegar na fila, um de cada vez, e solta depois de `mudanca`.
async function comFila(trava, chamadas, mudanca) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query(trava);
    const respostas = [];
    for (const chamar of chamadas) {
      // O `then` dispara a requisição do supertest já.
      respostas.push(chamar().then((r) => r));
      await esperarPresos(respostas.length);
    }
    if (mudanca) await db.query(mudanca);
    await db.query('commit');
    return await Promise.all(respostas);
  } finally {
    db.release(true);
  }
}

describe('24 e 25: as travas são o que segura', () => {
  test('sem travar a nota, os dois últimos cancelados juntos deixariam nota aberta e vazia; com a trava, não', async () => {
    // Os dois só seguem depois de os dois terem cancelado o próprio pedido.
    async function osDoisJuntos() {
      const [um, dois] = [await pedir(), await pedir()];
      const original = pedidoModel.temEnviado;
      let chegaram = 0;
      let soltar;
      const todos = new Promise((resolve) => (soltar = resolve));
      const espia = jest.spyOn(pedidoModel, 'temEnviado').mockImplementation(async (...args) => {
        if ((chegaram += 1) === 2) soltar();
        // Com a trava, o segundo nunca chega enquanto o primeiro não termina.
        await Promise.race([todos, new Promise((resolve) => setTimeout(resolve, 300))]);
        return original(...args);
      });
      const res = await Promise.all([cancelar(um.id), cancelar(dois.id, 'A2')]);
      espia.mockRestore();
      expect(res.map(codigo)).toEqual(['ok', 'ok']);
      return (await sql('select n.status from notas n join pedidos p on p.nota_id = n.id where p.id = $1', [um.id]))[0].status;
    }
    const travar = jest.spyOn(notaModel, 'travar').mockResolvedValue();
    expect(await osDoisJuntos()).toBe('aberta');
    travar.mockRestore();
    await sql('truncate notas cascade');
    expect(await osDoisJuntos()).toBe('cancelada');
  });

  test('alterar e cancelar na fila, nas duas ordens: quem chega primeiro vale, e nada fica pela metade', async () => {
    const pedido = await pedir();
    const [primeiro, segundo] = await comFila('select 1 from notas for update', [() => alterar(pedido.id, com(pedido, { Tomate: 5 })), () => cancelar(pedido.id, 'A2')]);
    expect([primeiro, segundo].map(codigo)).toEqual(['ok', 'ok']);
    expect(await ver(pedido.id)).toMatchObject({ situacao: 'cancelado', versao: 2 });
    expect(segundo.body.data.pedido.itens.find((i) => i.nome === 'Tomate').quantidade).toBe(5);

    const outro = await pedir();
    const respostas = await comFila("select 1 from notas where status = 'aberta' for update", [() => cancelar(outro.id), () => alterar(outro.id, com(outro, { Tomate: 5 }), 'A2')]);
    expect(respostas.map(codigo)).toEqual(['ok', 'PEDIDO_FECHADO']);
    expect(await ver(outro.id)).toMatchObject({ situacao: 'cancelado', versao: 1, totalCentavos: outro.totalCentavos });
    expect(await sql('select 1 from pedido_versoes')).toHaveLength(1);
  });

  test('produto que fica em falta enquanto a alteração espera: aumentar é recusado e nada muda', async () => {
    const pedido = await pedir();
    const antes = await retrato();
    const [res] = await comFila('select 1 from notas for update', [() => alterar(pedido.id, com(pedido, { Tomate: 3 }))], "update produtos set disponivel = false where nome = 'Tomate'");
    expect(codigo(res)).toBe('PRODUTO_INDISPONIVEL');
    expect(await retrato()).toEqual(antes);
  });
});

test.each([
  ['alterar', 'update on pedido_itens', (p) => alterar(p.id, { ...com(p, { Tomate: 3, Batata: null }), observacao: 'nova' })],
  ['cancelar', "insert on nota_historico for each row when (new.status_depois = 'cancelada')", (p) => cancelar(p.id)],
])('falha do banco no último passo de %s: erro 500, nada gravado, e tentar de novo funciona', async (_nome, quando, agir) => {
  const pedido = await pedir();
  const antes = await retrato();
  const calado = jest.spyOn(console, 'error').mockImplementation(() => {});
  await sql("create function falhar() returns trigger language plpgsql as $$ begin raise exception 'falha do teste'; end $$");
  try {
    await sql(`create trigger falhar before ${quando.includes('for each') ? quando : `${quando} for each row`} execute function falhar()`);
    const res = await agir(pedido);
    expect(res.status).toBe(500);
    expect(res.text).not.toContain('falha do teste');
    expect(calado).toHaveBeenCalled();
    expect(await retrato()).toEqual(antes);
  } finally {
    await sql('drop function falhar() cascade');
  }
  expect((await agir(pedido)).status).toBe(200);
  expect(await retrato()).not.toEqual(antes);
});

test('mesmo salvamento repetido depois de perder a resposta: a segunda vez é PEDIDO_MUDOU, com uma versão guardada', async () => {
  const pedido = await pedir();
  const dados = com(pedido, { Tomate: 4 });
  const res = await Promise.all(Array.from({ length: 8 }, (_, i) => alterar(pedido.id, dados, i % 2 ? 'A' : 'A2')));
  expect(res.map(codigo).sort()).toEqual([...Array(7).fill('PEDIDO_MUDOU'), 'ok']);
  expect(await sql('select 1 from pedido_versoes')).toHaveLength(1);
  expect((await ver(pedido.id)).versao).toBe(2);
});

test('23 e 27: dez alterações seguidas; as versões contam a história inteira, e o total bate com uma conta à parte e com notas_resumo', async () => {
  const primeiro = await pedir('A', { observacao: 'versão 1' });
  const fixo = await pedir('A2');
  const historia = [];
  let atual = primeiro;
  for (let n = 2; n <= 11; n += 1) {
    relogio.agora += 1000;
    historia.push({ observacao: atual.observacao, itens: Object.fromEntries(atual.itens.map((i) => [i.nome, i.quantidade])) });
    // Meio centavo aparece em 4,99 × 0,125 e parecidos.
    const quantidades = { Tomate: n, Batata: Math.round(n * 137.125) / 1000, ...(n === 6 && { 'Rúcula': null }) };
    const res = await alterar(atual.id, { ...com(atual, quantidades), observacao: `versão ${n}` }, n % 2 ? 'A' : 'A2');
    expect([codigo(res), res.body.data.pedido.versao]).toEqual(['ok', n]);
    atual = res.body.data.pedido;
    const milesimos = Math.round(quantidades.Batata * 1000);
    const esperado = n * 7500 + Math.floor((milesimos * 499 + 500) / 1000);
    expect([n, atual.totalCentavos, atual.itensSemPreco]).toEqual([n, esperado, n < 6 ? 1 : 0]);
    expect((await sql('select (total * 100)::int as total from notas_resumo'))[0].total).toBe(esperado + fixo.totalCentavos);
    const { proximasEntregas } = (await pessoas.A.chamar('get', '/inicio')).body.data;
    expect(proximasEntregas).toMatchObject([{ pedidos: 2, totalCentavos: esperado + fixo.totalCentavos, itensSemPreco: n < 6 ? 2 : 1 }]);
  }
  const versoes = await sql('select conteudo, alterado_por, alterado_em from pedido_versoes order by alterado_em');
  expect(versoes.map(({ conteudo }) => ({ observacao: conteudo.observacao, itens: Object.fromEntries(conteudo.itens.map((i) => [i.nome, i.quantidade])) }))).toEqual(historia);
  expect(versoes.map((v) => v.alterado_por)).toEqual(Array.from({ length: 10 }, (_, i) => (i % 2 ? ids.A : ids.A2)));
  expect(versoes.map((v) => v.alterado_em.getTime())).toEqual(Array.from({ length: 10 }, (_, i) => INICIO + (i + 1) * 1000));

  // O cancelado sai do total da nota, e o próprio pedido continua mostrando o dele.
  expect((await cancelar(atual.id)).body.data.pedido.totalCentavos).toBe(atual.totalCentavos);
  expect((await sql('select (total * 100)::int as total from notas_resumo'))[0].total).toBe(fixo.totalCentavos);
  expect((await pessoas.A.chamar('get', '/inicio')).body.data.proximasEntregas).toMatchObject([{ pedidos: 1, totalCentavos: fixo.totalCentavos }]);
  expect((await ver(fixo.id)).outrosPedidos).toEqual([]);
});

test('26: 90 ações misturadas, com o admin mexendo no cadastro: nenhum erro do servidor, e o banco fica coerente', async () => {
  const erros = jest.spyOn(console, 'error').mockImplementation(() => {});
  const pedidos = [];
  for (let i = 0; i < 6; i += 1) pedidos.push(await pedir(i % 2 ? 'A' : 'A2'));
  const doB = await pedir('B');
  const acoes = [
    (i) => alterar(pedidos[i % 6].id, com(pedidos[i % 6], { Tomate: 3 + (i % 5) }), 'A'),
    (i) => cancelar(pedidos[(i * 5) % 6].id, 'A2'),
    () => enviar('A'),
    (i) => pessoas.A2.chamar('get', `/pedidos/${pedidos[i % 6].id}`),
    () => pessoas.A.chamar('get', '/inicio'),
    (i) => alterar(pedidos[i % 6].id, com(pedidos[i % 6], { Batata: 1 }), 'B'),
  ];
  const doAdmin = async () => {
    for (let i = 0; i < 15; i += 1) {
      await sql('update clientes set nome = nome');
      await sql('update enderecos set referencia = $1', [`vez ${i}`]);
      await sql("update produtos set disponivel = not disponivel where nome = 'Batata'");
    }
    await sql('update produtos set disponivel = true');
  };
  const [res] = await Promise.all([Promise.all(Array.from({ length: 90 }, (_, i) => acoes[i % 6](i))), doAdmin()]);
  expect(res.filter((r) => r.status >= 500).map((r) => r.text)).toEqual([]);
  expect(erros).not.toHaveBeenCalled();
  const permitidos = ['PEDIDO_FECHADO', 'PEDIDO_MUDOU', 'PEDIDO_NAO_ENCONTRADO', 'PRODUTO_INDISPONIVEL', 'ok'];
  expect([...new Set(res.map(codigo))].filter((c) => !permitidos.includes(c))).toEqual([]);

  expect(await sql("select 1 from notas n where (n.status = 'aberta') <> exists (select 1 from pedidos p where p.nota_id = n.id and p.status = 'enviado')")).toEqual([]);
  expect(await sql("select 1 from notas where status = 'aberta' group by cliente_id, endereco_id, data_entrega having count(*) > 1")).toEqual([]);
  expect(await sql('select 1 from pedidos p where p.versao - 1 <> (select count(*) from pedido_versoes v where v.pedido_id = p.id)')).toEqual([]);
  expect(await sql("select 1 from notas n where (n.status = 'cancelada')::int <> (select count(*) from nota_historico h where h.nota_id = n.id and h.automatico)")).toEqual([]);
  expect(await sql("select 1 from pedidos p where (p.status = 'cancelado')::int <> (select count(*) from nota_historico h where h.pedido_id = p.id)")).toEqual([]);
  expect(await ver(doB.id, 'B')).toEqual(doB);
}, 30000);

describe('quem pode', () => {
  test('B não altera, não cancela nem lê nada de A, pela API e pelo banco, com cada barreira sozinha', async () => {
    const deA = await pedir('A', { observacao: 'segredo de A' });
    const deB = await pedir('B');
    await alterar(deA.id, com(deA, { Tomate: 4 }));
    const antes = await retrato();
    expect(codigo(await alterar(deA.id, { ...com(deA, { Tomate: 1 }), versao: 2 }, 'B'))).toBe('PEDIDO_NAO_ENCONTRADO');
    expect(codigo(await cancelar(deA.id, 'B'))).toBe('PEDIDO_NAO_ENCONTRADO');
    // Pelo próprio pedido, com o item de A.
    expect(codigo(await alterar(deB.id, { versao: 1, itens: [{ id: deA.itens[0].id, quantidade: 1 }] }, 'B'))).toBe('CAMPO_INVALIDO');
    for (const quem of ['funcionario', 'admin']) {
      const res = [await alterar(deA.id, com(deA), quem), await cancelar(deA.id, quem), await pessoas[quem].chamar('get', '/inicio')];
      expect(res.map((r) => [r.status, codigo(r)])).toEqual(Array(3).fill([403, 'SEM_PERMISSAO']));
    }
    expect(await retrato()).toEqual(antes);

    // No banco: cada loja lê só a própria versão e o próprio histórico, e ninguém escreve.
    const ler = (quem, texto) => lerComo(banco.pool, ids[quem], async (db) => (await db.query(texto)).rowCount);
    for (const tabela of ['pedido_versoes', 'nota_historico', 'pedidos']) {
      expect([tabela, await ler('A2', `select 1 from ${tabela}`), await ler('B', `select 1 from ${tabela}`)]).toEqual([tabela, 1, tabela === 'pedido_versoes' ? 0 : 1]);
    }
    expect(await ler('B', `select 1 from pedido_versoes where pedido_id = '${deA.id}'`)).toBe(0);
    for (const comando of [
      'update pedidos set versao = 9', "update pedidos set status = 'cancelado'", 'update pedido_itens set qtd_pedida = 1', 'delete from pedido_versoes', "update pedido_versoes set conteudo = '{}'",
      "update notas set status = 'cancelada', motivo_cancelamento = 'x'", "insert into nota_historico (nota_id, status_depois, feito_por) select id, 'aberta', cliente_id from notas",
    ]) {
      for (const quem of ['A', 'funcionario', 'admin']) {
        await expect(lerComo(banco.pool, ids[quem], (db) => db.query(comando))).rejects.toMatchObject({ code: expect.stringMatching(/^(42501|25006)$/) });
      }
    }

    // Próxima entrega: só o RLS, com a consulta pedindo a loja errada; depois só a consulta, com as políticas abertas.
    expect(await lerComo(banco.pool, ids.B, (db) => notaModel.listarProximas(db, lojas.A))).toEqual([]);
    const politicas = await sql("select tablename, qual from pg_policies where policyname = 'ler' and tablename in ('notas', 'pedidos', 'pedido_itens', 'enderecos')");
    expect(politicas).toHaveLength(4);
    try {
      for (const { tablename } of politicas) await sql(`alter policy ler on ${tablename} using (true)`);
      const { proximasEntregas } = (await pessoas.B.chamar('get', '/inicio')).body.data;
      expect(proximasEntregas.map((e) => e.endereco)).toEqual(['Rua B']);
    } finally {
      for (const { tablename, qual } of politicas) await sql(`alter policy ler on ${tablename} using (${qual})`);
    }
  });

  test('nenhuma resposta das rotas novas traz documento, loja, telefone ou quem mudou', async () => {
    const pedido = await pedir();
    const respostas = [
      await alterar(pedido.id, com(pedido, { Tomate: 4 }), 'A2'), await alterar(pedido.id, com(pedido)), await pessoas.A.chamar('get', '/inicio'), await cancelar(pedido.id, 'A2'),
      await cancelar(pedido.id), await alterar(pedido.id, com(pedido)), await cancelar(pedido.id, 'B'),
    ];
    expect(respostas.map((r) => r.status)).toEqual([200, 409, 200, 200, 200, 409, 404]);
    for (const r of respostas) {
      expect(r.headers['cache-control']).toBe('no-store');
      for (const segredo of ['SEGREDO', 'Loja', 'Pessoa', '1098', '1097', 'foram cancelados', ...Object.values(lojas), ...Object.values(ids)]) expect(r.text).not.toContain(segredo);
    }
    expect(Object.keys(respostas[2].body.data.proximasEntregas[0]).sort()).toEqual(['data', 'endereco', 'itensSemPreco', 'pedidos', 'situacao', 'totalCentavos']);
  });
});
