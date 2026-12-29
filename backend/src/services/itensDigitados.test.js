// Item escrito à mão (RN21) e resolução pelo admin (RN22), pela API e com banco de verdade.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { lerComo } = require('../config/transacao');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const AMANHA = '2026-12-28';
const relogio = { agora: INICIO };
let banco;
let sistema;
let adminId;
const pessoas = {};
const ids = {};
const lojas = {};
const ruas = {};
const unidades = {};
const produtos = {};
const vinculos = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  adminId = (await sql('select id from perfis'))[0].id;
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  for (const [quem, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
    const dados = await sistema.comoCliente(quem, telefone);
    lojas[quem] = dados.clienteId;
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(telefone);
    ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `Rua de ${quem}`]))[0].id;
  }
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql('truncate produtos, notas cascade; update unidades set ativo = true; update clientes set ativo = true; update enderecos set ativo = true');
  await criarProduto('Tomate', 'Caixa', '75.00', '20 kg');
  await criarProduto('Jiló', 'Caixa', '40.00', '15 kg');
});

async function criarProduto(nome, unidade, preco, conteudo = null) {
  const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
  produtos[nome] = id;
  vinculos[nome] = (await sql('insert into produto_unidades (produto_id, unidade_id, conteudo, principal) values ($1, $2, $3, true) returning id', [id, unidades[unidade], conteudo]))[0].id;
  if (preco) await precificar(nome, preco);
}
const precificar = (nome, valor, { loja = null, em = INICIO - 1000 } = {}) =>
  sql('insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por) values ($1, $2, $3, $4, $5)', [vinculos[nome], loja, valor, new Date(em), adminId]);
const escrito = (dados) => ({ nome: 'gilo', unidadeId: unidades.Caixa, quantidade: 2, ...dados });
const TOMATE = () => ({ produtoUnidadeId: vinculos.Tomate, quantidade: 1, precoCentavos: 7500 });
const corpo = (dados, quem = 'A') => ({ id: randomUUID(), dataEntrega: AMANHA, enderecoId: ruas[quem], itens: [], itensDigitados: [escrito()], ...dados });
const enviar = (dados, quem = 'A') => pessoas[quem].chamar('post', '/pedidos', dados);
async function pedir(dados, quem) {
  const res = await enviar(corpo(dados, quem), quem);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data.pedido;
}
const ver = async ({ id }, quem = 'A') => (await pessoas[quem].chamar('get', `/pedidos/${id}`)).body.data.pedido;
const alterar = (pedido, itens, quem = 'A') => pessoas[quem].chamar('put', `/pedidos/${pedido.id}`, { versao: pedido.versao, itens });
const cancelar = (pedido) => pessoas.A.chamar('post', `/pedidos/${pedido.id}/cancelar`);
const resolver = (itemId, forma, dados, quem = 'admin') => pessoas[quem].chamar('post', `/itens-aguardando/${itemId}/${forma}`, dados);
const aguardando = async (quem = 'admin') => (await pessoas[quem].chamar('get', '/itens-aguardando')).body.data.itens;
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const mensagemDe = ({ body }) => body.error?.message;
const codigo = ({ body }) => body.error?.code ?? 'ok';
const contar = async () =>
  (await sql('select (select count(*)::int from notas) as notas, (select count(*)::int from pedidos) as pedidos, (select count(*)::int from pedido_itens) as itens'))[0];
const versoes = () => sql('select conteudo, alterado_por, alterado_em from pedido_versoes order by alterado_em');
const escritos = (pedido) => pedido.itens.filter((i) => i.nomeDigitado);
const linhaDe = async (id) =>
  (await sql('select situacao, produto_unidade_id, nome, unidade, conteudo, nome_digitado, unidade_digitada_id, observacao, qtd_pedida::float, qtd_entregue::float, preco_unitario from pedido_itens where id = $1', [id]))[0];
// Um corpo certo para cada forma.
const FORMAS = {
  ligar: () => ({ produtoId: produtos['Jiló'] }), cadastrar: () => ({ nome: 'Caqui' }), aceitar: () => ({}), recusar: () => ({ motivo: 'Não achamos esta semana' }),
};

async function esperarFila(quantos) {
  const limite = Date.now() + 5000;
  while (Date.now() < limite) {
    const presos = await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
    if (presos.length >= quantos) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantos} à fila.`);
}
// Com a nota travada de fora, põe as ações na fila nesta ordem e solta.
async function emFila(...acoes) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query('select 1 from notas for update');
    const res = [];
    for (const [i, acao] of acoes.entries()) {
      res.push(acao().then((r) => r));
      await esperarFila(i + 1);
    }
    await db.query('commit');
    return await Promise.all(res);
  } finally {
    db.release(true);
  }
}

describe('RN21: escrever à mão', () => {
  test('entra na nota do dia como aguardando, com ou sem item do catálogo, e o admin vê na lista', async () => {
    const pedido = await pedir({ itens: [TOMATE()], itensDigitados: [escrito({ nome: '  gilo  novo ', observacao: ' bem  verde ' })], observacao: 'cedo' });
    expect(pedido).toMatchObject({ quantosItens: 2, itensSemPreco: 1, totalCentavos: 7500 });
    expect(escritos(pedido)).toEqual([{
      id: expect.any(String), produtoUnidadeId: null, nome: 'gilo novo', unidade: 'Caixa', conteudo: null, aceitaFracao: false, quantidadePedida: 2, quantidade: 2, precoCentavos: null,
      subtotalCentavos: null, situacao: 'aguardando', nomeDigitado: 'gilo novo', observacao: 'bem verde', motivoDaRecusa: null, editado: false, mudancas: [],
    }]);
    // Dois com o mesmo nome são dois itens. Só escrito também cria a nota.
    const outro = await pedir({ itensDigitados: [escrito(), escrito({ unidadeId: unidades.Kg.toUpperCase(), quantidade: 2.5 })] }, 'B');
    expect(outro.itens.map((i) => [i.unidade, i.quantidade])).toEqual([['Caixa', 2], ['Kg', 2.5]]);
    await pedir({});
    expect((await contar()).notas).toBe(2);
    const lista = await aguardando();
    expect(lista).toHaveLength(4);
    expect(lista.find((i) => i.nome === 'gilo novo')).toEqual({
      id: escritos(pedido)[0].id, versao: 1, nome: 'gilo novo', unidadeId: unidades.Caixa, unidade: 'Caixa', quantidade: 2, observacao: 'bem verde', cliente: 'Loja de A', endereco: 'Rua de A',
      dataEntrega: AMANHA, notaNumero: pedido.notaNumero, pedidoEm: '2026-12-27T18:00:00.000Z', observacaoDoPedido: 'cedo',
    });
    expect(await sql('select count(*)::int as n from notas_resumo where pendencias = 2')).toEqual([{ n: 2 }]);
  });

  test('recusa o que está errado, sem deixar nota vazia', async () => {
    await sql("update unidades set ativo = false where nome = 'Saco'");
    const digitado = (dados) => ({ itensDigitados: [escrito(dados)] });
    const casos = [
      [{ itensDigitados: [] }, 400, 'PEDIDO_VAZIO', 'itens'], [{ itensDigitados: undefined }, 400, 'PEDIDO_VAZIO', 'itens'], [{ itensDigitados: 'x' }, 400, 'CAMPO_INVALIDO', 'itensDigitados'],
      [digitado({ nome: '' }), 400, 'CAMPO_OBRIGATORIO', 'itensDigitados'], [digitado({ nome: '  ' }), 400, 'CAMPO_OBRIGATORIO', 'itensDigitados'], [digitado({ nome: '--' }), 400, 'CAMPO_INVALIDO', 'itensDigitados'],
      [digitado({ nome: 'a'.repeat(81) }), 400, 'TEXTO_LONGO', 'itensDigitados'], [digitado({ observacao: 'a'.repeat(201) }), 400, 'TEXTO_LONGO', 'itensDigitados'],
      [digitado({ unidadeId: 'x' }), 400, 'CAMPO_INVALIDO', 'itensDigitados'], [digitado({ unidadeId: randomUUID() }), 400, 'CAMPO_INVALIDO', 'itensDigitados'],
      [digitado({ unidadeId: unidades.Saco }), 409, 'UNIDADE_INDISPONIVEL', 'itensDigitados'], [digitado({ quantidade: 2.5 }), 400, 'QUANTIDADE_INTEIRA', 'itens'],
      ...[0, -1, 1.2345, '2', null].map((quantidade) => [digitado({ quantidade }), 400, 'CAMPO_INVALIDO', 'itensDigitados']),
      ...['situacao', 'precoCentavos', 'chave', 'produtoUnidadeId'].map((campo) => [digitado({ [campo]: 1 }), 400, 'CAMPO_DESCONHECIDO', 'itensDigitados']),
      [{ itens: [TOMATE()], itensDigitados: Array.from({ length: 300 }, () => escrito()) }, 400, 'CAMPO_INVALIDO', 'itens'],
    ];
    for (const [dados, ...esperado] of casos) expect([dados, ...erroDe(await enviar(corpo(dados)))]).toEqual([dados, ...esperado]);
    expect(mensagemDe(await enviar(corpo({ itensDigitados: [escrito({ nome: 'Jiló', unidadeId: unidades.Saco }), escrito()] })))).toBe('A unidade Saco não está mais disponível. Tire Jiló do pedido e escreva de novo.');
    // Os dois grupos em uma mensagem só.
    expect(mensagemDe(await enviar(corpo({ itens: [{ ...TOMATE(), quantidade: 1.5 }], itensDigitados: [escrito({ quantidade: 1.5 })] })))).toBe('Use número inteiro em: gilo (Caixa) e Tomate (Caixa).');
    expect(await contar()).toEqual({ notas: 0, pedidos: 0, itens: 0 });
  });

  test('o mesmo id dez vezes ao mesmo tempo grava um item, e o reenvio depois de resolvido devolve o resolvido', async () => {
    const dados = corpo();
    const res = await Promise.all(Array.from({ length: 10 }, () => enviar(dados)));
    expect(res.map((r) => r.status).sort()).toEqual([...Array(9).fill(200), 201]);
    expect(await contar()).toEqual({ notas: 1, pedidos: 1, itens: 1 });
    const [{ id }] = res[0].body.data.pedido.itens;
    await resolver(id, 'ligar', { versao: 1, produtoId: produtos['Jiló'] });
    await sql("update unidades set ativo = false where nome = 'Caixa'");
    expect((await enviar(dados)).body.data).toMatchObject({ repetido: true, pedido: { versao: 2, itens: [{ id, situacao: 'ok', nome: 'Jiló' }] } });
  });

  test('GET /catalogo/unidades: só as ativas, em ordem, iguais para o cliente e a equipe', async () => {
    await sql("update unidades set ativo = false where nome = 'Saco'");
    const res = await pessoas.A.chamar('get', '/catalogo/unidades');
    for (const quem of ['admin', 'funcionario']) expect((await pessoas[quem].chamar('get', '/catalogo/unidades')).body).toEqual(res.body);
    expect(res.body.data.unidades.map((u) => u.nome)).toEqual(['Bandeja', 'Caixa', 'Dúzia', 'Kg', 'Molho', 'Unidade']);
    expect(res.body.data.unidades[3]).toEqual({ id: unidades.Kg, nome: 'Kg', aceitaFracao: true });
  });
});

describe('RN22: as quatro formas', () => {
  const antes = { nome_digitado: 'gilo', observacao: 'bem verde', qtd_pedida: 2 };
  const novo = () => pedir({ itens: [TOMATE()], itensDigitados: [escrito({ observacao: 'bem verde' })], observacao: 'cedo' });
  const pendencias = async () => (await sql('select pendencias::int, total from notas_resumo'))[0];

  test.each([
    ['ligar', () => ({ situacao: 'ok', produto_unidade_id: vinculos['Jiló'], nome: 'Jiló', unidade: 'Caixa', conteudo: '15 kg', qtd_entregue: 2, preco_unitario: '40.00' }), { pendencias: 0, total: '155.00' }],
    ['cadastrar', () => ({ situacao: 'ok', produto_unidade_id: expect.any(String), nome: 'Caqui', unidade: 'Caixa', conteudo: null, qtd_entregue: 2, preco_unitario: null }), { pendencias: 1, total: '75.00' }],
    ['aceitar', () => ({ situacao: 'ok', produto_unidade_id: null, nome: 'gilo', unidade: 'Caixa', conteudo: null, qtd_entregue: 2, preco_unitario: null }), { pendencias: 1, total: '75.00' }],
    ['recusar', () => ({ situacao: 'recusado', produto_unidade_id: null, nome: 'gilo', unidade: 'Caixa', conteudo: null, qtd_entregue: 0, preco_unitario: null }), { pendencias: 0, total: '75.00' }],
  ])('%s grava o previsto, sem mudar o que o cliente escreveu, e guarda a versão com quem e quando', async (forma, esperada, resumo) => {
    const pedido = await novo();
    const [{ id }] = escritos(pedido);
    relogio.agora = INICIO + 60_000;
    const res = await resolver(id, forma, { versao: 1, ...FORMAS[forma]() });
    const linha = await linhaDe(id);
    expect([res.status, res.body.data]).toEqual([200, { item: { id, nome: linha.nome, unidade: 'Caixa', situacao: linha.situacao } }]);
    expect(linha).toEqual({ ...antes, unidade_digitada_id: unidades.Caixa, ...esperada() });
    const [versao, ...outras] = await versoes();
    expect(outras).toEqual([]);
    expect(versao).toMatchObject({ alterado_por: adminId, alterado_em: new Date(INICIO + 60_000), conteudo: { observacao: 'cedo' } });
    expect(versao.conteudo.itens.find((i) => i.id === id)).toEqual({
      id, produtoUnidadeId: null, nome: 'gilo', unidade: 'Caixa', conteudo: null, quantidadePedida: 2, quantidade: 2, precoCentavos: null, situacao: 'aguardando', nomeDigitado: 'gilo', observacao: 'bem verde',
    });
    const depois = await ver(pedido);
    expect(depois).toMatchObject({ versao: 2, observacao: 'cedo', itensSemPreco: resumo.pendencias, quantosItens: forma === 'recusar' ? 1 : 2 });
    expect(await pendencias()).toEqual(resumo);
    expect(depois.totalCentavos).toBe(Number(resumo.total) * 100);
    expect(depois.itens.find((i) => i.id === id)).toMatchObject({ quantidade: 2, motivoDaRecusa: forma === 'recusar' ? 'Não achamos esta semana' : null });
    expect(await sql('select pedido_item_id, qtd_antes::float, qtd_depois::float, motivo, editado_por, editado_em from nota_edicoes')).toEqual(
      forma === 'recusar' ? [{ pedido_item_id: id, qtd_antes: 2, qtd_depois: 0, motivo: 'Não achamos esta semana', editado_por: adminId, editado_em: new Date(INICIO + 60_000) }] : []
    );
    expect(await aguardando()).toEqual([]);
    // Repetir não duplica nada.
    for (const denovo of Object.keys(FORMAS)) expect(erroDe(await resolver(id, denovo, { versao: 1, ...FORMAS[denovo]() }))).toEqual([409, 'ITEM_RESOLVIDO', undefined]);
    expect(await versoes()).toHaveLength(1);
  });

  test('ligar: o preço é o de quando o admin resolve, o do cliente vence, e o de outro nunca entra', async () => {
    await precificar('Jiló', '1.00', { loja: lojas.B });
    await precificar('Jiló', '50.00', { em: INICIO + 1000 });
    await precificar('Jiló', '99.00', { em: INICIO + 9e6 });
    const preco = async (quem) => {
      relogio.agora = INICIO;
      const [{ id }] = (await pedir({}, quem)).itens;
      relogio.agora = INICIO + 2000;
      expect((await resolver(id, 'ligar', { versao: 1, produtoId: produtos['Jiló'] })).status).toBe(200);
      return (await linhaDe(id)).preco_unitario;
    };
    expect([await preco('A'), await preco('B')]).toEqual(['50.00', '1.00']);
    await precificar('Jiló', '30.00', { loja: lojas.A, em: INICIO - 9e8 });
    expect(await preco('A')).toBe('30.00');
  });

  test('ligar: recusa produto em falta, desativado, sem a unidade ou que não existe', async () => {
    await criarProduto('Uva', 'Kg', '9.00');
    const pedido = await pedir();
    const [{ id }] = pedido.itens;
    const tentar = async (produtoId) => {
      const res = await resolver(id, 'ligar', { versao: 1, produtoId });
      return [...erroDe(res), mensagemDe(res)];
    };
    const falta = [409, 'PRODUTO_INDISPONIVEL', 'produtoId', 'Jiló está em falta ou desativado. Mude em Produtos ou escolha outro.'];
    await sql("update produtos set disponivel = false where nome = 'Jiló'");
    expect(await tentar(produtos['Jiló'])).toEqual(falta);
    await sql("update produtos set disponivel = true, ativo = false where nome = 'Jiló'");
    expect(await tentar(produtos['Jiló'])).toEqual(falta);
    expect(await tentar(produtos.Uva)).toEqual([409, 'UNIDADE_DIFERENTE', 'produtoId', 'Uva não tem a unidade Caixa. Inclua em Produtos ou escolha outro.']);
    await sql('update produto_unidades set ativo = false where id = $1', [vinculos.Tomate]);
    expect((await tentar(produtos.Tomate))[1]).toBe('UNIDADE_DIFERENTE');
    for (const nenhum of [randomUUID(), 'x']) expect((await tentar(nenhum)).slice(0, 2)).toEqual([404, 'PRODUTO_NAO_ENCONTRADO']);
    expect(await ver(pedido)).toEqual(pedido);
    expect(await versoes()).toEqual([]);
  });

  test('ligar a produto que o pedido já tem deixa duas linhas, cada uma com o seu preço', async () => {
    const pedido = await pedir({ itens: [TOMATE()] });
    await precificar('Tomate', '80.00', { em: INICIO });
    await resolver(escritos(pedido)[0].id, 'ligar', { versao: 1, produtoId: produtos.Tomate });
    const depois = await ver(pedido);
    expect(depois.itens.map((i) => [i.nome, i.precoCentavos]).sort()).toEqual([['Tomate', 7500], ['Tomate', 8000]]);
    expect(depois.totalCentavos).toBe(7500 + 16000);
  });

  test('cadastrar: o cliente já vê o produto no catálogo; nome repetido ou unidade desativada não criam nada', async () => {
    const pedido = await pedir({ itensDigitados: [escrito(), escrito()] });
    const [um, dois] = pedido.itens;
    expect((await resolver(um.id, 'cadastrar', { versao: 1, nome: ' Jiló  roxo ' })).status).toBe(200);
    const { produtos: catalogo } = (await pessoas.A.chamar('get', '/catalogo')).body.data;
    expect(catalogo.find((p) => p.nome === 'Jiló roxo')).toEqual({
      id: expect.any(String), nome: 'Jiló roxo', categoria: null, fotoUrl: null, disponivel: true,
      unidades: [{ produtoUnidadeId: (await linhaDe(um.id)).produto_unidade_id, nome: 'Caixa', conteudo: null, aceitaFracao: false, precoCentavos: null }],
    });
    expect(erroDe(await resolver(dois.id, 'cadastrar', { versao: 2, nome: 'JILO ROXO' }))).toEqual([409, 'NOME_REPETIDO', 'nome']);
    expect(erroDe(await resolver(dois.id, 'cadastrar', { versao: 2, nome: '--' }))).toEqual([400, 'CAMPO_INVALIDO', 'nome']);
    await sql("update unidades set ativo = false where nome = 'Caixa'");
    expect(erroDe(await resolver(dois.id, 'cadastrar', { versao: 2, nome: 'Outro' }))).toEqual([409, 'UNIDADE_INATIVA', 'unidades']);
    expect(await sql('select count(*)::int as n from produtos')).toEqual([{ n: 3 }]);
    expect(await ver(pedido)).toMatchObject({ versao: 2 });
    // Aceitar e recusar não dependem da unidade.
    expect((await resolver(dois.id, 'aceitar', { versao: 2 })).status).toBe(200);
  });

  test('o mesmo nome em dois pedidos ao mesmo tempo: um produto só', async () => {
    const [a, b] = [await pedir(), await pedir({}, 'B')];
    const res = await Promise.all([a, b].map((p) => resolver(p.itens[0].id, 'cadastrar', { versao: 1, nome: 'Caqui' })));
    expect(res.map(codigo).sort()).toEqual(['NOME_REPETIDO', 'ok']);
    expect(await sql("select count(*)::int as n from produtos where nome = 'Caqui'")).toEqual([{ n: 1 }]);
    expect(await aguardando()).toHaveLength(1);
  });

  test('corpo errado, item de catálogo, id que não existe e versão antiga', async () => {
    const pedido = await pedir({ itens: [TOMATE()] });
    const [{ id }] = escritos(pedido);
    const casos = [
      [id, 'recusar', { versao: 1 }, 400, 'CAMPO_OBRIGATORIO', 'motivo'], [id, 'recusar', { versao: 1, motivo: '' }, 400, 'CAMPO_OBRIGATORIO', 'motivo'],
      [id, 'recusar', { versao: 1, motivo: '  ' }, 400, 'CAMPO_OBRIGATORIO', 'motivo'], [id, 'recusar', { versao: 1, motivo: 'a'.repeat(201) }, 400, 'TEXTO_LONGO', 'motivo'],
      [id, 'aceitar', {}, 400, 'CAMPO_OBRIGATORIO', 'versao'], [id, 'aceitar', { versao: 1, precoCentavos: 1 }, 400, 'CAMPO_DESCONHECIDO', undefined],
      [id, 'ligar', { versao: 1, produtoId: produtos['Jiló'], unidadeId: unidades.Kg }, 400, 'CAMPO_DESCONHECIDO', undefined], [id, 'aceitar', { versao: 2 }, 409, 'PEDIDO_MUDOU', undefined],
      [pedido.itens.find((i) => !i.nomeDigitado).id, 'aceitar', { versao: 1 }, 409, 'ITEM_RESOLVIDO', undefined],
      [randomUUID(), 'aceitar', { versao: 1 }, 404, 'ITEM_NAO_ENCONTRADO', undefined], ['x', 'aceitar', { versao: 1 }, 404, 'ITEM_NAO_ENCONTRADO', undefined],
    ];
    for (const [item, forma, dados, ...esperado] of casos) expect([forma, dados, ...erroDe(await resolver(item, forma, dados))]).toEqual([forma, dados, ...esperado]);
    expect(await ver(pedido)).toEqual(pedido);
  });

  test('depois do horário limite, com cliente e endereço desativados, o admin ainda resolve; com a nota fechada, não', async () => {
    const [um, dois] = (await pedir({ itensDigitados: [escrito(), escrito()] })).itens;
    relogio.agora = INICIO + 5 * 864e5;
    await sql('update clientes set ativo = false where id = $1', [lojas.A]);
    await sql('update enderecos set ativo = false');
    expect(await aguardando()).toHaveLength(2);
    expect((await resolver(um.id, 'ligar', { versao: 1, produtoId: produtos['Jiló'] })).status).toBe(200);
    for (const mudanca of ["status = 'confirmada'", "status = 'em_rota'", "status = 'cancelada', motivo_cancelamento = 'x'"]) {
      await sql(`update notas set ${mudanca}`);
      const res = await resolver(dois.id, 'aceitar', { versao: 2 });
      expect([...erroDe(res), mensagemDe(res)]).toEqual([409, 'ITEM_FECHADO', undefined, 'O pedido foi cancelado ou a nota já foi fechada.']);
      expect(await aguardando()).toEqual([]);
    }
  });
});

describe('o cliente altera depois', () => {
  test('o recusado continua, com o motivo, e não pode ser mexido; aguardando, ligado e aceito mudam e saem', async () => {
    let pedido = await pedir({ itens: [TOMATE()], itensDigitados: ['a', 'b', 'c', 'd'].map((nome) => escrito({ nome, observacao: `obs ${nome}` })) });
    const id = Object.fromEntries(pedido.itens.map((i) => [i.nome, i.id]));
    await resolver(id.a, 'recusar', { versao: 1, motivo: 'Fora de época' });
    await resolver(id.b, 'ligar', { versao: 2, produtoId: produtos['Jiló'] });
    await resolver(id.c, 'aceitar', { versao: 3 });
    pedido = await ver(pedido);
    const recusado = pedido.itens.find((i) => i.id === id.a);
    expect(recusado).toMatchObject({ situacao: 'recusado', quantidade: 2, motivoDaRecusa: 'Fora de época' });
    const todos = (quantidade) => ['Tomate', 'b', 'c', 'd'].map((nome) => ({ id: id[nome], quantidade: nome === 'Tomate' ? 1 : quantidade }));

    expect(erroDe(await alterar(pedido, [...todos(3), { id: id.a, quantidade: 1 }]))).toEqual([400, 'CAMPO_INVALIDO', 'itens']);
    // Sem mudança nenhuma, o recusado que falta no corpo não conta como item tirado.
    expect((await alterar(pedido, todos(2))).body.data.pedido).toEqual(pedido);
    expect(await versoes()).toHaveLength(3);

    pedido = (await alterar(pedido, todos(3))).body.data.pedido;
    expect(pedido.itens.map((i) => [i.id, i.quantidade, i.situacao]).sort()).toEqual(
      [[id.a, 2, 'recusado'], [id.b, 3, 'ok'], [id.c, 3, 'ok'], [id.d, 3, 'aguardando'], [id.Tomate, 1, 'ok']].sort()
    );
    expect(pedido.totalCentavos).toBe(7500 + 3 * 4000);
    expect((await versoes()).at(-1).conteudo.itens.find((i) => i.id === id.a)).toMatchObject({ situacao: 'recusado', nomeDigitado: 'a', observacao: 'obs a' });
    // O ligado segue a disponibilidade do produto; o aceito e o aguardando não têm o que conferir.
    await sql("update produtos set disponivel = false where nome = 'Jiló'");
    expect(erroDe(await alterar(pedido, todos(4)))).toEqual([409, 'PRODUTO_INDISPONIVEL', 'itens']);
    expect((await alterar(pedido, todos(4).map((i) => (i.id === id.b ? { ...i, quantidade: 1 } : i)))).status).toBe(200);

    pedido = await ver(pedido);
    pedido = (await alterar(pedido, [{ id: id.Tomate, quantidade: 1 }])).body.data.pedido;
    expect(pedido.itens.map((i) => i.id).sort()).toEqual([id.a, id.Tomate].sort());
    expect(pedido.itens.find((i) => i.id === id.a)).toEqual(recusado);
    expect(await linhaDe(id.a)).toMatchObject({ situacao: 'recusado', qtd_pedida: 2, qtd_entregue: 0 });
    expect(await sql('select total, pendencias::int from notas_resumo')).toEqual([{ total: '75.00', pendencias: 0 }]);
  });

  test('todos recusados: total zero, nada para alterar, e ainda dá para cancelar', async () => {
    const pedido = await pedir();
    await resolver(pedido.itens[0].id, 'recusar', { versao: 1, motivo: 'x' });
    const depois = await ver(pedido);
    expect(depois).toMatchObject({ quantosItens: 0, itensSemPreco: 0, totalCentavos: 0, situacao: 'aberta', podeAlterar: true });
    expect(erroDe(await alterar(depois, []))).toEqual([400, 'PEDIDO_VAZIO', 'itens']);
    expect((await cancelar(depois)).body.data.pedido).toMatchObject({ situacao: 'cancelado', itens: [{ motivoDaRecusa: 'x' }] });
  });
});

describe('cliente e admin ao mesmo tempo', () => {
  const cenario = async () => {
    const pedido = await pedir({ itens: [TOMATE()] });
    const [{ id }] = escritos(pedido);
    const tomate = pedido.itens.find((i) => !i.nomeDigitado).id;
    const doAdmin = (forma) => () => resolver(id, forma, { versao: 1, ...FORMAS[forma]() });
    const doCliente = {
      muda: () => alterar(pedido, [{ id: tomate, quantidade: 5 }, { id, quantidade: 2 }]), tira: () => alterar(pedido, [{ id: tomate, quantidade: 1 }]), cancela: () => cancelar(pedido),
    };
    return { pedido, id, doAdmin, doCliente };
  };

  test.each([['muda', 'PEDIDO_MUDOU'], ['tira', 'ITEM_NAO_ENCONTRADO'], ['cancela', 'ITEM_FECHADO']])('o cliente %s primeiro: o admin recebe %s, nas quatro formas', async (acao, esperado) => {
    for (const forma of Object.keys(FORMAS)) {
      await sql('truncate notas cascade');
      const { doAdmin, doCliente } = await cenario();
      expect([forma, (await emFila(doCliente[acao], doAdmin(forma))).map(codigo)]).toEqual([forma, ['ok', esperado]]);
      // Cancelar durante "Cadastrar" não deixa produto.
      expect(await sql("select 1 from produtos where nome = 'Caqui'")).toEqual([]);
      expect(await sql('select 1 from nota_edicoes')).toEqual([]);
    }
  });

  test('o admin primeiro: quem estava alterando recebe PEDIDO_MUDOU, e cancelar ainda funciona', async () => {
    for (const forma of Object.keys(FORMAS)) {
      for (const [acao, esperado] of [['muda', 'PEDIDO_MUDOU'], ['tira', 'PEDIDO_MUDOU'], ['cancela', 'ok']]) {
        await sql("truncate notas cascade; delete from produto_unidades where produto_id in (select id from produtos where nome = 'Caqui'); delete from produtos where nome = 'Caqui'");
        const { id, doAdmin, doCliente } = await cenario();
        expect([forma, acao, (await emFila(doAdmin(forma), doCliente[acao])).map(codigo)]).toEqual([forma, acao, ['ok', esperado]]);
        expect((await linhaDe(id)).situacao).toBe(forma === 'recusar' ? 'recusado' : 'ok');
      }
    }
  });

  test('dois admins no mesmo item: um resolve; em dois itens do mesmo pedido, o segundo recarrega', async () => {
    const { id, doAdmin } = await cenario();
    expect((await Promise.all([doAdmin('aceitar')(), doAdmin('recusar')()])).map(codigo).sort()).toEqual(['ITEM_RESOLVIDO', 'ok']);
    expect((await versoes()).length).toBe(1);
    expect((await linhaDe(id)).situacao).not.toBe('aguardando');
    const { itens } = await pedir({ itensDigitados: [escrito(), escrito()] }, 'B');
    expect((await Promise.all(itens.map((i) => resolver(i.id, 'aceitar', { versao: 1 })))).map(codigo).sort()).toEqual(['PEDIDO_MUDOU', 'ok']);
  });

  test('tudo junto, muitas vezes: envio, alteração, cancelamento, resolução e cadastro de produto, sem travamento', async () => {
    const previstos = ['ok', 'PEDIDO_MUDOU', 'ITEM_NAO_ENCONTRADO', 'ITEM_FECHADO', 'ITEM_RESOLVIDO', 'PEDIDO_FECHADO', 'NOME_REPETIDO', 'PRODUTO_INDISPONIVEL', 'PRODUTO_MUDOU'];
    for (let vez = 0; vez < 10; vez += 1) {
      await sql('truncate notas cascade');
      const { doAdmin, doCliente } = await cenario();
      const jilo = (await pessoas.admin.chamar('get', `/produtos/${produtos['Jiló']}`)).body.data.produto;
      const salvarProduto = () =>
        pessoas.admin.chamar('put', `/produtos/${jilo.id}`, { nome: 'Jiló', disponivel: vez % 2 === 0, versao: jilo.versao, unidades: [{ unidadeId: unidades.Caixa, principal: true }] });
      const acoes = [
        doAdmin('ligar'), doAdmin('cadastrar'), doAdmin('recusar'), doCliente.muda, vez % 3 ? doCliente.tira : doCliente.cancela, () => enviar(corpo()), () => enviar(corpo({}, 'B'), 'B'), salvarProduto,
      ];
      const res = await Promise.all((vez % 2 ? acoes : acoes.reverse()).map((acao) => acao()));
      for (const r of res) expect(previstos).toContain(codigo(r));
    }
  });
});

describe('quem pode', () => {
  test('cliente e funcionário não resolvem nem veem a lista, e sem Origin não grava', async () => {
    const pedido = await pedir();
    const [{ id }] = pedido.itens;
    for (const quem of ['A', 'funcionario']) {
      expect(erroDe(await pessoas[quem].chamar('get', '/itens-aguardando'))).toEqual([403, 'SEM_PERMISSAO', undefined]);
      for (const forma of Object.keys(FORMAS)) expect(erroDe(await resolver(id, forma, { versao: 1, ...FORMAS[forma]() }, quem))).toEqual([403, 'SEM_PERMISSAO', undefined]);
    }
    expect(erroDe(await pessoas.admin.chamar('post', `/itens-aguardando/${id}/aceitar`, { versao: 1 }, { Origin: '' }))[1]).toBe('ORIGEM_RECUSADA');
    expect(await ver(pedido)).toEqual(pedido);
  });

  test('outro cliente não vê o motivo, pela API nem pelo banco, e a lista do admin não traz telefone', async () => {
    const pedido = await pedir({ itensDigitados: [escrito(), escrito()] });
    await resolver(pedido.itens[0].id, 'recusar', { versao: 1, motivo: 'segredo de A' });
    expect((await pessoas.B.chamar('get', `/pedidos/${pedido.id}`)).status).toBe(404);
    const edicoes = (quem) => lerComo(banco.pool, ids[quem], async (db) => (await db.query('select 1 from nota_edicoes')).rowCount);
    expect([await edicoes('A'), await edicoes('B')]).toEqual([1, 0]);
    const lista = await pessoas.admin.chamar('get', '/itens-aguardando');
    expect(lista.body.data.itens).toHaveLength(1);
    expect(lista.text).not.toMatch(/telefone|documento|109000000/);
  });
});
