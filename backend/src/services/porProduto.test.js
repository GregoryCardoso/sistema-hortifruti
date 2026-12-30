// Somar por produto, do admin: os itens de Pedidos somados por produto e unidade, com e sem data, conferidos com contas feitas à parte.
const { randomUUID } = require('crypto');
const { criarBanco, pararRelogioDoRls } = require('../../tests/bancoTemporario');
const { ADMIN, FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { somarDias } = require('../lib/datas');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const HOJE = '2026-12-27';
const TELEFONES = { A: '10900000011', B: '10900000012' };
const relogio = { agora: INICIO };
const pessoas = {};
const lojas = {};
const ruas = {};
const unidades = {};
const vinculos = {};
let banco;
let sistema;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  await pararRelogioDoRls(banco.pool, INICIO);
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  const adminId = await sistema.idDe(ADMIN.telefone);
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  pessoas.ninguem = sistema.navegador();
  for (const quem of ['A', 'B']) {
    const dados = await sistema.comoCliente(quem, TELEFONES[quem]);
    lojas[quem] = dados.clienteId;
    pessoas[quem] = await sistema.dentro(dados);
    ruas[quem] = [];
    for (const rua of ['Rua', 'Galpão']) ruas[quem].push((await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `${rua} de ${quem}`]))[0].id);
  }
  await sql("update clientes set documento = '12345678000199'");
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  for (const [nome, quais] of [['Tomate', { Caixa: '20 kg', Kg: null }], ['Água de coco', { Caixa: null }], ['Couve', { Molho: null }]]) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    for (const [unidade, conteudo] of Object.entries(quais)) {
      const [vinculo] = await sql('insert into produto_unidades (produto_id, unidade_id, conteudo) values ($1, $2, $3) returning id', [id, unidades[unidade], conteudo]);
      vinculos[`${nome} ${unidade}`] = vinculo.id;
      await sql('insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, 75, $2, $3)', [vinculo.id, new Date(INICIO - 60_000), adminId]);
    }
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql('truncate notas, coletas cascade');
});

async function certo(quem, metodo, caminho, corpo) {
  const { status, body } = await pessoas[quem].chamar(metodo, caminho, corpo);
  expect([caminho, status < 300, body.error]).toEqual([caminho, true, undefined]);
  return body.data;
}
const ver = (dia) => certo('admin', 'get', `/painel/pedidos/por-produto${dia === undefined ? '' : `?data=${somarDias(HOJE, dia)}`}`);
const emTexto = ({ tipo, nome, unidade, total, clientes }) => `${tipo} ${nome} ${unidade}: ${total} de ${clientes}`;
const linhas = async (dia) => (await ver(dia)).linhas.map(emTexto);
const item = (qual, quantidade) => ({ produtoUnidadeId: vinculos[qual], quantidade, precoCentavos: 7500 });
const escrito = (nome, unidade = 'Caixa', quantidade = 2) => ({ nome, unidadeId: unidades[unidade], quantidade });
async function pedir(quem, { dia = 3, rua = 0, ...dados }) {
  relogio.agora += 1000;
  const { pedido } = await certo(quem, 'post', '/pedidos', { id: randomUUID(), dataEntrega: somarDias(HOJE, dia), enderecoId: ruas[quem][rua], itens: [], ...dados });
  const [{ nota_id: notaId }] = await sql('select nota_id from pedidos where id = $1', [pedido.id]);
  return { ...pedido, notaId };
}
const doItem = ({ itens }, nome) => itens.find((i) => i.nome === nome);
const editar = ({ id, quantidade, precoCentavos }, nova) =>
  certo('admin', 'put', `/notas/itens/${id}`, { quantidade: nova, quantidadeVista: quantidade, ...(precoCentavos !== null && { precoVistoCentavos: precoCentavos }), motivo: 'Faltou' });
async function resolver(pedido, nome, forma, dados) {
  const [{ versao }] = await sql('select versao from pedidos where id = $1', [pedido.id]);
  return certo('admin', 'post', `/itens-aguardando/${doItem(pedido, nome).id}/${forma}`, { versao, ...dados });
}
async function agir(notaId, acao, dados) {
  const { nota } = await certo('admin', 'get', `/notas/${notaId}`);
  return certo('admin', 'post', `/notas/${notaId}/${acao}`, { ...(acao !== 'reabrir' && { marca: nota.marca }), ...dados });
}

// A conta de cabeça, em milésimos inteiros, sobre o que a tela Pedidos recebe.
async function contaDosPedidos(dia) {
  const { clientes } = await certo('admin', 'get', `/painel/pedidos${dia === undefined ? '' : `?data=${somarDias(HOJE, dia)}`}`);
  const somas = {};
  let aguardando = 0;
  for (const cliente of clientes) {
    for (const i of cliente.entregas.flatMap(({ pedidos }) => pedidos).flatMap(({ itens }) => itens)) {
      if (i.situacao === 'aguardando') aguardando += 1;
      if (i.situacao !== 'ok' || i.quantidade === 0) continue;
      const nome = i.soDestaVez ? i.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() : i.nome;
      const soma = (somas[`${i.soDestaVez ? 'escrito' : 'produto'} ${nome} ${i.unidade}`] ??= { milesimos: 0, clientes: new Set() });
      soma.milesimos += Math.round(i.quantidade * 1000);
      soma.clientes.add(cliente.id);
    }
  }
  return { aguardando, linhas: Object.entries(somas).map(([chave, s]) => `${chave}: ${s.milesimos / 1000} de ${s.clientes.size}`).sort() };
}
async function conferir(dia) {
  const soma = await ver(dia);
  const semAcento = (l) => (l.tipo === 'escrito' ? { ...l, nome: l.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() } : l);
  expect([dia, { aguardando: soma.aguardando, linhas: soma.linhas.map(semAcento).map(emTexto).sort() }]).toEqual([dia, await contaDosPedidos(dia)]);
}

test('a resposta inteira: em ordem alfabética, caixa e Kg separados, cliente contado uma vez, sem preço, telefone nem documento', async () => {
  await pedir('A', { itens: [item('Tomate Caixa', 10), item('Tomate Kg', 0.1), item('Água de coco Caixa', 1)] });
  // O mesmo cliente em outro pedido, em outro endereço e em outro dia.
  await pedir('A', { itens: [item('Tomate Caixa', 4), item('Tomate Kg', 0.2)] });
  await pedir('A', { rua: 1, itens: [item('Tomate Caixa', 1)] });
  await pedir('A', { dia: 9, itens: [item('Tomate Caixa', 2)] });
  await pedir('B', { itens: [item('Tomate Caixa', 3)], itensDigitados: [escrito('gilo'), escrito('caqui')] });
  const dados = await ver();
  const linha = (qual, nome, unidade, total, clientes, conteudo = null) => ({ tipo: 'produto', id: vinculos[qual], nome, unidade, conteudo, total, clientes, aChegar: 0, unidadeId: unidades[unidade] });
  expect(dados).toEqual({
    hoje: HOJE, amanha: '2026-12-28', aguardando: 2,
    linhas: [linha('Água de coco Caixa', 'Água de coco', 'Caixa', 1, 1), linha('Tomate Caixa', 'Tomate', 'Caixa', 20, 2, '20 kg'), linha('Tomate Kg', 'Tomate', 'Kg', 0.3, 1)],
  });
  const texto = JSON.stringify(dados);
  expect(texto).not.toMatch(/centavos|preco|valor|telefone|documento|Loja de/i);
  for (const proibido of ['12345678000199', '7500', '75.00', ...Object.values(TELEFONES)]) expect(texto).not.toContain(proibido);
  await conferir();
  expect(await linhas(9)).toEqual(['produto Tomate Caixa: 2 de 1']);
});

test('"só desta vez" soma por nome, sem acento, maiúscula e espaço a mais, e por unidade; não se mistura com o produto de mesmo nome', async () => {
  const um = await pedir('A', { itensDigitados: [escrito('Jiló'), escrito('tomate', 'Caixa', 5), escrito('jiló', 'Kg', 0.5)] });
  const dois = await pedir('B', { itens: [item('Tomate Caixa', 1)], itensDigitados: [escrito('jilo', 'Caixa', 3)] });
  for (const nome of ['Jiló', 'tomate', 'jiló']) await resolver(um, nome, 'aceitar');
  expect((await ver()).aguardando).toBe(1);
  await resolver(dois, 'jilo', 'aceitar');
  // Um nome com espaço a mais, que a API limparia.
  await sql("update pedido_itens set nome = ' JILO ' where id = $1", [doItem(dois, 'jilo').id]);
  const { linhas: somadas, aguardando } = await ver();
  expect(aguardando).toBe(0);
  expect(somadas.map(({ tipo, unidade, total, clientes }) => [tipo, unidade, total, clientes])).toEqual(expect.arrayContaining([
    ['escrito', 'Caixa', 5, 2], ['escrito', 'Kg', 0.5, 1], ['escrito', 'Caixa', 5, 1], ['produto', 'Caixa', 1, 1],
  ]));
  expect(somadas).toHaveLength(4);
});

test('os nomes que se juntam são os mesmos de `chave_do_nome`', async () => {
  const { id } = await pedir('A', { itensDigitados: [escrito('x')] });
  const nomes = ['Jiló', 'jilo', 'JILÓ', 'jilo\u0301', ' jiló\t', 'jiló  roxo', 'Jilo\nroxo', 'jilo-roxo', 'maçã', 'Maca', 'ÇÃO', 'cao', 'nº 1', 'n° 1', 'Straße', 'strasse', '\u00a0uva', 'uva', '1,5', '15'];
  await sql(
    `insert into pedido_itens (pedido_id, nome_digitado, unidade_digitada_id, nome, unidade, qtd_pedida, qtd_entregue)
     select $1::uuid, nome, $2::uuid, nome, 'Caixa', 1, power(2, n - 1) from unnest($3::text[]) with ordinality as x (nome, n)`,
    [id, unidades.Caixa, nomes]
  );
  const esperadas = await sql("select sum(qtd_entregue)::float as total from pedido_itens where pedido_id = $1 and situacao = 'ok' group by chave_do_nome(nome)", [id]);
  const totais = (lista) => lista.map(({ total }) => total).sort((a, b) => a - b);
  expect(esperadas.length).toBeLessThan(nomes.length);
  expect(totais((await ver()).linhas)).toEqual(totais(esperadas));
});

test('editado, removido, recusado, ligado, aguardando, pedido cancelado e cada status da nota: igual à conta sobre Pedidos, com e sem data', async () => {
  const um = await pedir('A', { itens: [item('Tomate Caixa', 10), item('Couve Molho', 5)], itensDigitados: ['gilo', 'uva', 'tomatinho', 'caqui'].map((nome) => escrito(nome)) });
  await editar(doItem(um, 'Tomate'), 8);
  await editar(doItem(um, 'Couve'), 0);
  await resolver(um, 'uva', 'recusar', { motivo: 'Acabou' });
  const [{ id: produtoId }] = await sql("select id from produtos where nome = 'Tomate'");
  await resolver(um, 'tomatinho', 'ligar', { produtoId });
  await resolver(um, 'caqui', 'aceitar');
  const cancelado = await pedir('A', { itens: [item('Tomate Caixa', 100)], itensDigitados: [escrito('some')] });
  await certo('A', 'post', `/pedidos/${cancelado.id}/cancelar`, {});
  const atrasada = await pedir('B', { dia: 5, itens: [item('Couve Molho', 7)] });
  await sql('update notas set data_entrega = $1 where id = $2', [somarDias(HOJE, -2), atrasada.notaId]);
  for (const [i, status] of ['confirmada', 'em_rota', 'entregue', 'cancelada'].entries()) {
    const { notaId } = await pedir('B', { dia: 6 + i, itens: [item('Tomate Caixa', 1000)], itensDigitados: [escrito('nada')] });
    await sql(
      `update notas set status = $2::status_nota, motivo_cancelamento = case when $2 = 'cancelada' then 'x' end,
         entregue_por = case when $2 = 'entregue' then (select id from perfis where papel = 'admin') end, entregue_em = case when $2 = 'entregue' then now() end where id = $1`,
      [notaId, status]
    );
  }
  expect(await linhas()).toEqual(['escrito caqui Caixa: 2 de 1', 'produto Couve Molho: 7 de 1', 'produto Tomate Caixa: 10 de 1']);
  expect(await linhas(3)).toEqual(['escrito caqui Caixa: 2 de 1', 'produto Tomate Caixa: 10 de 1']);
  expect([(await ver()).aguardando, (await ver(-2)).aguardando]).toEqual([1, 0]);
  for (const dia of [undefined, -2, 0, 3, 6, 7, 8, 9]) await conferir(dia);
});

test('emitir tira da soma, também mudando a data; reabrir devolve, na data nova; cancelar tira', async () => {
  const { notaId } = await pedir('A', { itens: [item('Tomate Caixa', 10)] });
  await pedir('B', { itens: [item('Tomate Caixa', 1)] });
  await agir(notaId, 'confirmar', { dataEntrega: somarDias(HOJE, 4) });
  expect(await linhas()).toEqual(['produto Tomate Caixa: 1 de 1']);
  await agir(notaId, 'reabrir');
  expect([await linhas(), await linhas(3), await linhas(4)]).toEqual([['produto Tomate Caixa: 11 de 2'], ['produto Tomate Caixa: 1 de 1'], ['produto Tomate Caixa: 10 de 1']]);
  await agir(notaId, 'cancelar', { motivo: 'Choveu' });
  expect(await linhas()).toEqual(['produto Tomate Caixa: 1 de 1']);
});

test('sem pedido, vazia; só o admin; data errada e campo desconhecido são recusados', async () => {
  expect(await ver()).toEqual({ hoje: HOJE, amanha: '2026-12-28', aguardando: 0, linhas: [] });
  await pedir('A', { itens: [item('Tomate Caixa', 1)] });
  for (const [quem, status] of [['ninguem', 401], ['A', 403], ['funcionario', 403]]) {
    for (const filtro of ['', `?data=${somarDias(HOJE, 3)}`]) {
      const res = await pessoas[quem].chamar('get', `/painel/pedidos/por-produto${filtro}`);
      expect([quem, res.status, JSON.stringify(res.body).includes('Tomate')]).toEqual([quem, status, false]);
    }
  }
  for (const filtro of ['?data=28/12/2026', '?data=2026-02-30', '?data=0000-01-01', '?data=', '?data=2026-12-28&data=2026-12-29']) {
    const { status, body } = await pessoas.admin.chamar('get', `/painel/pedidos/por-produto${filtro}`);
    expect([filtro, status, body.error.code, body.error.field]).toEqual([filtro, 400, 'CAMPO_INVALIDO', 'data']);
  }
  expect((await pessoas.admin.chamar('get', '/painel/pedidos/por-produto?x=1')).body.error.code).toBe('CAMPO_DESCONHECIDO');
});
