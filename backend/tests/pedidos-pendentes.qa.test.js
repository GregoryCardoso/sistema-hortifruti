// Etapa 1.9a: Pedidos do admin contra consultas escritas à parte, depois de muitas ações pela API, e com várias ao mesmo tempo.
const { randomUUID } = require('crypto');
const { somarDias } = require('../src/lib/datas');
const { criarBanco, pararRelogioDoRls } = require('./bancoTemporario');
const { ADMIN, FUNCIONARIO, ligar } = require('./loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const HOJE = '2026-12-27';
const QUEM = ['A', 'B', 'D'];
const relogio = { agora: INICIO };
const pessoas = {};
const lojas = {};
const ruas = {};
const vinculos = {};
let banco;
let sistema;
let caixa;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  await pararRelogioDoRls(banco.pool, INICIO);
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  const adminId = await sistema.idDe(ADMIN.telefone);
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  for (const [i, quem] of QUEM.entries()) {
    const dados = await sistema.comoCliente(quem, `1090000002${i}`);
    lojas[quem] = dados.clienteId;
    pessoas[quem] = await sistema.dentro(dados);
    ruas[quem] = [];
    for (const rua of ['Rua', 'Galpão']) ruas[quem].push((await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `${rua} de ${quem}`]))[0].id);
  }
  caixa = (await sql("select id from unidades where nome = 'Caixa'"))[0].id;
  for (const [nome, preco] of [['Tomate', 75], ['Couve', null], ['Pepino', null]]) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    vinculos[nome] = (await sql('insert into produto_unidades (produto_id, unidade_id, principal) values ($1, $2, true) returning id', [id, caixa]))[0].id;
    if (preco) await sql('insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, $2, $3, $4)', [vinculos[nome], preco, new Date(INICIO - 60_000), adminId]);
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql('truncate notas cascade');
});

const chamar = (quem, metodo, caminho, dados) => pessoas[quem].chamar(metodo, caminho, dados);
async function certo(quem, metodo, caminho, dados) {
  const res = await chamar(quem, metodo, caminho, dados);
  expect([caminho, res.status < 300, res.body.error]).toEqual([caminho, true, undefined]);
  return res.body.data;
}
const TOMATE = (quantidade) => ({ produtoUnidadeId: vinculos.Tomate, quantidade, precoCentavos: 7500 });
const semPreco = (nome, quantidade) => ({ produtoUnidadeId: vinculos[nome], quantidade });
const escrito = (nome) => ({ nome, unidadeId: caixa, quantidade: 2 });
async function pedir(quem, dia, { rua = 0, daEquipe = false, ...dados }) {
  relogio.agora += 1000;
  const corpo = { id: randomUUID(), dataEntrega: somarDias(HOJE, dia), enderecoId: ruas[quem][rua], itens: [], ...dados };
  if (daEquipe) await certo('funcionario', 'post', `/pedir-para/${lojas[quem]}/pedidos`, corpo);
  else await certo(quem, 'post', '/pedidos', corpo);
  const [pedido] = await sql('select id, nota_id as "notaId" from pedidos where id = $1', [corpo.id]);
  const itens = await sql('select id, nome, qtd_entregue::float as quantidade, preco_unitario as preco from pedido_itens where pedido_id = $1', [corpo.id]);
  return { ...pedido, item: Object.fromEntries(itens.map((i) => [i.nome, i])) };
}
const versaoDe = async (id) => (await sql('select versao from pedidos where id = $1', [id]))[0].versao;
const editar = ({ id, quantidade, preco }, nova) =>
  certo('admin', 'put', `/notas/itens/${id}`, { quantidade: nova, quantidadeVista: quantidade, ...(preco !== null && { precoVistoCentavos: Math.round(preco * 100) }), motivo: 'Faltou' });
const resolver = async (pedido, nome, forma, dados) => certo('admin', 'post', `/itens-aguardando/${pedido.item[nome].id}/${forma}`, { versao: await versaoDe(pedido.id), ...dados });
const confirmar = async (notaId, quem = 'admin') => chamar(quem, 'post', `/notas/${notaId}/confirmar`, { marca: (await certo('admin', 'get', `/notas/${notaId}`)).nota.marca });

// Uma linha por item, com tudo que a tela mostra dele e de onde ele está.
const daResposta = ({ clientes }) =>
  clientes.flatMap((c) => c.entregas.flatMap((e) => e.pedidos.flatMap((p) => p.itens.map((i) =>
    [i.id, c.id, c.nome, e.notaId, e.numero, e.dataEntrega, e.endereco, p.id, new Date(p.criadoEm).getTime(), p.pelaEquipe, p.observacao, i.nome, i.unidade, i.nomeDigitado, i.quantidadePedida, i.quantidade, i.situacao, i.soDestaVez].join('|')))));
// Parte dos itens, e não das notas, com o papel de quem criou, sem as funções do sistema.
const doBanco = async (dia = null) =>
  (await sql(
    `select i.id, c.id as c, c.nome as cliente, n.id as n, n.numero, n.data_entrega::text as dia, e.descricao, p.id as p, (extract(epoch from date_trunc('milliseconds', p.criado_em)) * 1000)::bigint as hora,
            exists (select from perfis a where a.id = p.criado_por and a.papel <> 'cliente') as equipe, p.observacao, i.nome, i.unidade, i.nome_digitado, i.qtd_pedida::float as pedida, i.qtd_entregue::float as agora, i.situacao,
            (i.situacao = 'ok' and i.produto_unidade_id is null) as so
     from pedido_itens i, pedidos p, notas n, clientes c, enderecos e
     where i.pedido_id = p.id and p.nota_id = n.id and c.id = n.cliente_id and e.id = n.endereco_id
       and p.status <> 'cancelado' and n.status not in ('confirmada', 'em_rota', 'entregue', 'cancelada') and ($1::date is null or n.data_entrega = $1)`,
    [dia]
  )).map((l) => [l.id, l.c, l.cliente, l.n, l.numero, l.dia, l.descricao, l.p, l.hora, l.equipe, l.observacao, l.nome, l.unidade, l.nome_digitado, l.pedida, l.agora, l.situacao, l.so].join('|')).sort();

async function conferirTudo() {
  const tudo = await certo('admin', 'get', '/painel/pedidos');
  expect(daResposta(tudo).sort()).toEqual(await doBanco());
  // O número de cada aviso, contado na tela que ele abre e por consulta à parte.
  const aguardando = (await certo('admin', 'get', '/itens-aguardando')).itens;
  const { precos, avulsos } = await certo('admin', 'get', '/precos');
  const [contados] = await sql(
    `select count(*) filter (where i.situacao = 'aguardando')::int as aguardando, count(*) filter (where i.situacao = 'ok' and i.preco_unitario is null and i.qtd_entregue > 0)::int as "semPreco",
            count(distinct n.id) filter (where n.data_entrega < $1)::int as atrasados
     from notas n join pedidos p on p.nota_id = n.id and p.status = 'enviado' left join pedido_itens i on i.pedido_id = p.id where n.status = 'aberta'`,
    [HOJE]
  );
  expect(tudo.avisos).toEqual(contados);
  expect({ aguardando: aguardando.length, semPreco: precos.reduce((soma, p) => soma + p.itensSemPreco, avulsos.length), atrasados: tudo.clientes.flatMap((c) => c.entregas).filter((e) => e.dataEntrega < tudo.hoje).length }).toEqual(contados);
  for (const { dia } of await sql('select distinct data_entrega::text as dia from notas')) {
    const doDia = await certo('admin', 'get', `/painel/pedidos?data=${dia}`);
    expect([dia, daResposta(doDia).sort(), doDia.avisos]).toEqual([dia, await doBanco(dia), contados]);
  }
  return tudo;
}

test('de ontem a daqui a 14 dias, dois endereços, editado, removido, recusado, aceito, cancelado, confirmado, reaberto e produto desativado: igual ao banco, com e sem data', async () => {
  const um = await pedir('A', 3, { itens: [TOMATE(10), semPreco('Couve', 5)], itensDigitados: ['gilo', 'caqui', 'uva'].map(escrito), observacao: 'cedo' });
  await editar(um.item.Tomate, 8);
  await editar(um.item.Couve, 0);
  await resolver(um, 'caqui', 'aceitar');
  await resolver(um, 'uva', 'recusar', { motivo: 'Acabou' });
  await pedir('A', 3, { rua: 1, itens: [semPreco('Pepino', 1)], daEquipe: true });
  await pedir('A', 14, { itens: [TOMATE(1)] });
  await pedir('D', 3, { itens: [TOMATE(2)] });
  await pedir('B', 0, { itens: [semPreco('Pepino', 3)], itensDigitados: [escrito('milho')], daEquipe: true });
  const atrasada = await pedir('B', 5, { itens: [semPreco('Couve', 2)] });
  await sql('update notas set data_entrega = $1 where id = $2', [somarDias(HOJE, -1), atrasada.notaId]);
  // Um cancelado com outro na mesma nota, e um que era o único.
  const cancelado = await pedir('A', 3, { itens: [TOMATE(4)], itensDigitados: [escrito('some')] });
  await certo('A', 'post', `/pedidos/${cancelado.id}/cancelar`, {});
  const unico = await pedir('D', 6, { itens: [semPreco('Couve', 9)] });
  await certo('admin', 'post', `/notas/pedidos/${unico.id}/cancelar`, { versao: 1, motivo: 'Choveu' });
  const pronta = await pedir('D', 7, { itens: [TOMATE(3)] });
  expect((await confirmar(pronta.notaId)).status).toBe(200);
  // Todos os itens removidos: o pedido continua.
  const vazio = await pedir('B', 9, { itens: [TOMATE(6)] });
  await editar(vazio.item.Tomate, 0);

  const antes = await conferirTudo();
  expect(antes.clientes.map((c) => [c.nome, c.entregas.length])).toEqual([['Loja de A', 3], ['Loja de B', 3], ['Loja de D', 1]]);
  expect(antes.avisos).toEqual({ aguardando: 2, semPreco: 4, atrasados: 1 });
  expect(JSON.stringify(antes)).not.toContain(unico.id);
  expect(JSON.stringify(antes)).not.toContain(cancelado.id);

  // Reaberta volta. Produto fora do catálogo e cliente desativado continuam pendentes, na lista e na conta dos avisos.
  await certo('admin', 'post', `/notas/${pronta.notaId}/reabrir`, {});
  await sql("update produtos set ativo = false where nome = 'Pepino'");
  await sql('update clientes set ativo = false where id = $1', [lojas.B]);
  try {
    const depois = await conferirTudo();
    expect(depois.avisos).toEqual(antes.avisos);
    expect(daResposta(depois)).toHaveLength(daResposta(antes).length + 1);
  } finally {
    await sql('update produtos set ativo = true');
    await sql('update clientes set ativo = true');
  }
});

test('três clientes pedem, a equipe pede, o admin confirma e cancela, tudo junto: nenhuma lista sai errada, e no fim ela é igual ao banco', async () => {
  const prontas = [];
  for (const quem of QUEM) prontas.push(await pedir(quem, 4, { itens: [TOMATE(1)] }));
  const cancelar = await pedir('A', 4, { itens: [semPreco('Couve', 1)], rua: 1 });
  let acabou = false;
  const lidas = [];
  const ler = async () => {
    while (!acabou) lidas.push(await chamar('admin', 'get', '/painel/pedidos'));
  };
  const acoes = [
    ...prontas.map(({ notaId }) => confirmar(notaId)),
    chamar('admin', 'post', `/notas/pedidos/${cancelar.id}/cancelar`, { versao: 1, motivo: 'x' }),
    ...QUEM.flatMap((quem) => [2, 4, 4, 5].map((dia, i) => {
      const corpo = { id: randomUUID(), dataEntrega: somarDias(HOJE, dia), enderecoId: ruas[quem][i % 2], itens: [TOMATE(i + 1)], itensDigitados: [escrito('gilo')] };
      return i === 1 ? chamar('funcionario', 'post', `/pedir-para/${lojas[quem]}/pedidos`, corpo) : chamar(quem, 'post', '/pedidos', corpo);
    })),
  ];
  const [respostas] = await Promise.all([Promise.all(acoes).finally(() => (acabou = true)), ler(), ler()]);
  // Só pode ser recusado o que perdeu a vez.
  for (const { status, body } of respostas) expect([[200, 201, 409].includes(status), body.error?.code]).toEqual([true, body.error?.code]);
  expect(lidas.length).toBeGreaterThan(1);
  for (const { status, body } of lidas) {
    expect(status).toBe(200);
    const entregas = body.data.clientes.flatMap((c) => c.entregas);
    expect(new Set(entregas.map((e) => e.notaId)).size).toBe(entregas.length);
    expect(entregas.every((e) => e.pedidos.length > 0 && e.pedidos.every((p) => p.itens.length > 0))).toBe(true);
    // O aviso sai da mesma leitura da lista.
    expect(body.data.avisos.aguardando).toBe(entregas.flatMap((e) => e.pedidos).flatMap((p) => p.itens).filter((i) => i.situacao === 'aguardando').length);
  }
  await conferirTudo();
});

test('"Atrasadas" em Notas: aberta, confirmada e em rota de dia passado, da mais antiga para a mais nova, igual ao banco; só o admin', async () => {
  for (const [i, status] of ['aberta', 'confirmada', 'em_rota', 'entregue', 'cancelada'].entries()) {
    for (const dia of [-3 - i, 0]) {
      const { notaId } = await pedir('A', 1 + i, { rua: i % 2, itens: [TOMATE(1)] });
      await sql(
        `update notas set data_entrega = $2, status = $3::status_nota, motivo_cancelamento = case when $3 = 'cancelada' then 'x' end,
           entregue_por = case when $3 = 'entregue' then (select id from perfis where papel = 'admin') end, entregue_em = case when $3 = 'entregue' then now() end where id = $1`,
        [notaId, somarDias(HOJE, dia), status]
      );
    }
  }
  const { notas } = await certo('admin', 'get', '/notas?status=atrasadas');
  const esperadas = await sql("select id from notas where status in ('aberta', 'confirmada', 'em_rota') and data_entrega < $1 order by data_entrega", [HOJE]);
  expect(notas.map(({ id }) => id)).toEqual(esperadas.map(({ id }) => id));
  expect(notas.map(({ status }) => status)).toEqual(['em_rota', 'confirmada', 'aberta']);
  // À meia-noite de São Paulo, as de hoje entram.
  relogio.agora = Date.parse('2026-12-28T03:00:00Z');
  expect((await certo('admin', 'get', '/notas?status=atrasadas')).notas).toHaveLength(6);
  for (const quem of ['A', 'funcionario']) expect((await chamar(quem, 'get', '/notas?status=atrasadas')).status).toBe(403);
});
