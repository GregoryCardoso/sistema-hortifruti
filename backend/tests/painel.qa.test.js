// Fatia 1.7a: o que os testes do service não cobrem. Isolamento pela API e pelo banco, leitura durante as mudanças, e o cliente depois do cancelamento.
const { randomUUID } = require('crypto');
const { lerComo } = require('../src/config/transacao');
const { somarDias } = require('../src/lib/datas');
const { criarBanco, pararRelogioDoRls } = require('./bancoTemporario');
const { ADMIN, FUNCIONARIO, ligar } = require('./loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const HOJE = '2026-12-27';
const DOCUMENTO = '12345678000199';
const TELEFONES = { A: '10900000011', B: '10900000012', Zulmira: '10900000013' };
const TABELAS = ['notas', 'pedidos', 'pedido_itens', 'pedido_versoes', 'nota_edicoes', 'nota_historico'];
const relogio = { agora: INICIO };
let banco;
let sistema;
let adminId;
let tomate;
const pessoas = {};
const lojas = {};
const ruas = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  await pararRelogioDoRls(banco.pool, INICIO);
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  adminId = (await sql("update perfis set nome = 'Xisto Administrador' returning id"))[0].id;
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  pessoas.ninguem = sistema.navegador();
  for (const quem of ['A', 'B']) {
    const dados = await sistema.comoCliente(quem, TELEFONES[quem]);
    lojas[quem] = dados.clienteId;
    pessoas[quem] = await sistema.dentro(dados);
    ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[quem], `Rua de ${quem}`]))[0].id;
  }
  pessoas.Zulmira = await sistema.dentro({ nome: 'Zulmira', telefone: TELEFONES.Zulmira, papel: 'cliente', clienteId: lojas.A });
  await sql('update clientes set documento = $1', [DOCUMENTO]);
  const [{ id }] = await sql("insert into produtos (nome) values ('Tomate') returning id");
  tomate = (await sql("insert into produto_unidades (produto_id, unidade_id, principal) select $1, id, true from unidades where nome = 'Caixa' returning id", [id]))[0].id;
  await sql('insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, 75, $2, $3)', [tomate, new Date(INICIO - 60_000), adminId]);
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
const codigo = ({ body }) => body.error?.code ?? 'ok';
const enviar = (quem = 'A', dados) => {
  relogio.agora += 1000;
  return chamar(quem, 'post', '/pedidos', {
    id: randomUUID(), dataEntrega: somarDias(HOJE, 3), enderecoId: ruas[quem === 'B' ? 'B' : 'A'], itens: [{ produtoUnidadeId: tomate, quantidade: 2, precoCentavos: 7500 }], ...dados,
  });
};
async function pedir(quem, dados) {
  const res = await enviar(quem, dados);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  const { pedido } = res.body.data;
  const [{ nota_id: notaId }] = await sql('select nota_id from pedidos where id = $1', [pedido.id]);
  return { ...pedido, notaId };
}
const levar = (notaId, dia, status = 'aberta') =>
  sql(
    `update notas set data_entrega = $2, status = $3::status_nota, motivo_cancelamento = case when $3 = 'cancelada' then 'x' end,
       entregue_por = case when $3 = 'entregue' then $4::uuid end, entregue_em = case when $3 = 'entregue' then now() end where id = $1`,
    [notaId, somarDias(HOJE, dia), status, adminId]
  );
const observar = (id, dados, quem = 'admin') => chamar(quem, 'put', `/notas/pedidos/${id}`, { versao: 1, observacao: 'Nos fundos', ...dados });
const cancelar = (id, dados, quem = 'admin') => chamar(quem, 'post', `/notas/pedidos/${id}/cancelar`, { versao: 1, motivo: 'Segredo do motivo', ...dados });
const editar = (item, quantidade, quantidadeVista) => chamar('admin', 'put', `/notas/itens/${item.id}`, { quantidade, quantidadeVista, precoVistoCentavos: 7500, motivo: 'Segredo da edição' });
const retrato = () => Promise.all(TABELAS.map((t) => sql(`select * from ${t} order by id`)));

describe('isolamento', () => {
  test('sem login 401, cliente 403 e funcionário 403 nas escritas novas, com dados certos, sem Origin também, e nada muda', async () => {
    const pedido = await pedir('A');
    await levar(pedido.notaId, 0);
    const antes = await retrato();
    for (const [quem, status] of [['ninguem', 401], ['A', 403], ['Zulmira', 403], ['B', 403]]) {
      const res = [
        await chamar(quem, 'get', '/painel'), await chamar(quem, 'get', `/painel?data=${HOJE}`), await chamar(quem, 'get', `/painel/notas/${pedido.notaId}`),
        await chamar(quem, 'get', '/painel/pedidos'), await chamar(quem, 'get', `/painel/pedidos?data=${HOJE}`), await observar(pedido.id, {}, quem), await cancelar(pedido.id, {}, quem),
      ];
      expect([quem, res.map((r) => r.status)]).toEqual([quem, Array(7).fill(status)]);
      expect(JSON.stringify(res.map((r) => r.body))).not.toMatch(/Loja de|Tomate|Rua de/);
    }
    for (const acao of [observar, cancelar]) expect((await acao(pedido.id, {}, 'funcionario')).status).toBe(403);
    for (const Origin of ['', 'http://outro.exemplo']) {
      expect((await pessoas.admin.chamar('put', `/notas/pedidos/${pedido.id}`, { versao: 1, observacao: 'x' }, { Origin })).status).toBe(403);
      expect((await pessoas.admin.chamar('post', `/notas/pedidos/${pedido.id}/cancelar`, { versao: 1, motivo: 'x' }, { Origin })).status).toBe(403);
    }
    expect(await retrato()).toEqual(antes);
  });

  test('funcionário: a nota fora da janela não sai por data, id, /notas, pedido nem pelo banco, com tudo que está dentro dela', async () => {
    const casos = [];
    for (const [dia, status] of [[-1, 'aberta'], [-1, 'entregue'], [-1, 'cancelada'], [-40, 'entregue'], [2, 'aberta'], [4, 'confirmada'], [2, 'em_rota']]) {
      const pedido = await pedir('A');
      expect((await editar(pedido.itens[0], 1, 2)).status).toBe(200);
      await levar(pedido.notaId, dia, status);
      casos.push({ pedido, dia, status });
    }
    const dentro = await pedir('B');
    expect((await editar(dentro.itens[0], 1, 2)).status).toBe(200);
    await levar(dentro.notaId, 0);

    for (const { pedido, dia, status } of casos) {
      const res = [await chamar('funcionario', 'get', `/painel?data=${somarDias(HOJE, dia)}`), await chamar('funcionario', 'get', `/painel/notas/${pedido.notaId}`)];
      expect([dia, status, res.map(codigo)]).toEqual([dia, status, ['DATA_INVALIDA', 'NOTA_NAO_ENCONTRADA']]);
      for (const caminho of [`/notas/${pedido.notaId}`, `/notas?data=${somarDias(HOJE, dia)}`, `/pedidos/${pedido.id}`, '/painel/pedidos', `/painel/pedidos?data=${somarDias(HOJE, dia)}`]) {
        const negada = await chamar('funcionario', 'get', caminho);
        expect([caminho, negada.status]).toEqual([caminho, 403]);
        res.push(negada);
      }
      expect(JSON.stringify(res.map((r) => r.body))).not.toMatch(/Loja de|Tomate|Rua de|Segredo/);
    }
    const visiveis = [await chamar('funcionario', 'get', '/painel'), await chamar('funcionario', 'get', `/painel?data=${somarDias(HOJE, 1)}`)].flatMap(({ body: { data } }) => [...data.notas, ...data.atrasadas]);
    expect(visiveis.map((n) => n.id)).toEqual([dentro.notaId]);

    // Direto no banco, com o papel de leitura: nem a nota, nem o que pende dela.
    const funcionarioId = await sistema.idDe(FUNCIONARIO.telefone);
    const daNota = {
      notas: 'select id as nota from notas', notas_resumo: 'select id as nota from notas_resumo', pedidos: 'select nota_id as nota from pedidos',
      pedido_itens: 'select p.nota_id as nota from pedido_itens i join pedidos p on p.id = i.pedido_id', nota_edicoes: 'select nota_id as nota from nota_edicoes',
    };
    for (const [tabela, consulta] of Object.entries(daNota)) {
      const linhas = await lerComo(banco.pool, funcionarioId, async (db) => (await db.query(consulta)).rows);
      expect([tabela, linhas]).toEqual([tabela, [{ nota: dentro.notaId }]]);
    }
    for (const { pedido } of casos) {
      const itens = await lerComo(banco.pool, funcionarioId, async (db) => (await db.query('select id from pedido_itens where pedido_id = $1', [pedido.id])).rows);
      expect(itens).toEqual([]);
    }
  });

  test('respostas inteiras: o funcionário não recebe telefone, documento, autor nem motivo do histórico; as do admin não trazem telefone nem documento', async () => {
    const [um, deZulmira] = [await pedir('A', { observacao: 'Porta azul' }), await pedir('Zulmira')];
    const respostasDoAdmin = [await editar(um.itens[0], 1, 2), await observar(deZulmira.id), await cancelar(deZulmira.id, { versao: 2 }), await cancelar(um.id, { versao: 9 })];
    expect(respostasDoAdmin.map(codigo)).toEqual(['ok', 'ok', 'ok', 'PEDIDO_MUDOU']);
    await levar(um.notaId, 0);
    respostasDoAdmin.push(await chamar('admin', 'get', '/painel/pedidos'), await chamar('admin', 'get', '/notas'));
    const doAdmin = JSON.stringify(respostasDoAdmin.map((r) => r.body));
    expect(doAdmin).toContain('Zulmira');
    const doFuncionario = JSON.stringify([(await chamar('funcionario', 'get', '/painel')).body, (await chamar('funcionario', 'get', `/painel/notas/${um.notaId}`)).body]);
    expect(doFuncionario).toContain('Porta azul');
    expect(doFuncionario).toContain('Segredo da edição');
    for (const texto of [doAdmin, doFuncionario]) {
      expect(texto).not.toMatch(/telefone|documento|cpf|cnpj|senha/i);
      for (const proibido of [DOCUMENTO, ADMIN.telefone, FUNCIONARIO.telefone, ...Object.values(TELEFONES)]) expect(texto).not.toContain(proibido);
    }
    expect(doFuncionario).not.toMatch(/Zulmira|Xisto|"por"|criado_?por|editado_?por|historico|"marca"|versao|clienteId|perfil|Segredo do motivo/i);
    expect(doFuncionario).not.toContain(adminId);
  });
});

test('nota do funcionário lida enquanto o admin edita e cancela: o total sempre bate com os itens da mesma resposta', async () => {
  const pedidos = [];
  for (let i = 0; i < 4; i += 1) pedidos.push(await pedir('A'));
  const { notaId } = pedidos[0];
  await levar(notaId, 0);
  let acabou = false;
  const totais = new Set();
  async function lerSempre() {
    while (!acabou) {
      const [aberta, lista] = await Promise.all([chamar('funcionario', 'get', `/painel/notas/${notaId}`), chamar('funcionario', 'get', '/painel')]);
      expect([aberta.status, lista.status]).toEqual([200, 200]);
      const { nota } = aberta.body.data;
      const valem = nota.pedidos.filter((p) => p.status === 'enviado').flatMap((p) => p.itens);
      expect(valem.reduce((soma, i) => soma + i.subtotalCentavos, 0)).toBe(nota.totalCentavos);
      expect(nota.pedidos).toHaveLength(4);
      totais.add(nota.totalCentavos);
    }
  }
  async function mudar() {
    try {
      let atual = 2;
      for (let i = 0; i < 25; i += 1) {
        const nova = (i % 5) + 3;
        expect(codigo(await editar(pedidos[0].itens[0], nova, atual))).toBe('ok');
        atual = nova;
      }
      for (const { id } of pedidos.slice(1)) expect(codigo(await cancelar(id))).toBe('ok');
    } finally {
      acabou = true;
    }
  }
  await Promise.all([lerSempre(), lerSempre(), mudar()]);
  expect(totais.size).toBeGreaterThan(3);
});

describe('entradas estranhas', () => {
  test('motivo e observação: limite certo, enorme, marcação, emoji e caractere nulo, sem erro 500 e sem gravar pela metade', async () => {
    const pedido = await pedir('A');
    await pedir('A');
    const antes = await retrato();
    for (const texto of ['x'.repeat(201), 'x'.repeat(50_000), 'a\u0000b', 5, null, ['x'], { a: 1 }]) {
      const vistos = [await cancelar(pedido.id, { motivo: texto })];
      if (texto !== null) vistos.push(await observar(pedido.id, { observacao: texto }));
      for (const res of vistos) expect([typeof texto, res.status]).toEqual([typeof texto, 400]);
    }
    for (const motivo of ['', '   ', '\n\t', undefined]) {
      expect((await cancelar(pedido.id, { motivo })).body.error).toMatchObject({ code: 'CAMPO_OBRIGATORIO', field: 'motivo' });
    }
    for (const versao of [0, -1, 1.5, '1', null, 1e20, [1]]) {
      for (const res of [await cancelar(pedido.id, { versao }), await observar(pedido.id, { versao })]) {
        expect([versao, [400, 409].includes(res.status)]).toEqual([versao, true]);
      }
    }
    expect(await retrato()).toEqual(antes);
    const marcado = '<b>Fim</b> \'; drop table notas; -- 🍅';
    expect(codigo(await observar(pedido.id, { observacao: marcado }))).toBe('ok');
    expect(codigo(await cancelar(pedido.id, { versao: 2, motivo: marcado }))).toBe('ok');
    expect((await chamar('A', 'get', `/pedidos/${pedido.id}`)).body.data.pedido).toMatchObject({ situacao: 'cancelado', motivoCancelamento: marcado, observacao: marcado });
    expect(codigo(await cancelar((await pedir('A')).id, { motivo: 'x'.repeat(200) }))).toBe('ok');
  });
});

describe('o cliente depois do cancelamento pelo admin', () => {
  test('lista, Início, colega e outro cliente; não altera nem cancela de novo; pedido novo na mesma data cria outra nota', async () => {
    const [um, dois] = [await pedir('A'), await pedir('Zulmira')];
    for (const { id } of [um, dois]) expect(codigo(await cancelar(id))).toBe('ok');
    const lidos = [];
    for (const quem of ['A', 'Zulmira']) {
      for (const { id } of [um, dois]) {
        const res = await chamar(quem, 'get', `/pedidos/${id}`);
        expect(res.body.data.pedido).toMatchObject({ situacao: 'cancelado', podeAlterar: false, motivoCancelamento: 'Segredo do motivo' });
        lidos.push(res.body);
      }
      const lista = await chamar(quem, 'get', '/pedidos');
      const inicio = await chamar(quem, 'get', '/inicio');
      expect(lista.body.data.pedidos.map((p) => [p.id, p.situacao])).toEqual([[dois.id, 'cancelado'], [um.id, 'cancelado']]);
      expect(JSON.stringify(inicio.body)).not.toContain(um.notaId);
      lidos.push(lista.body, inicio.body);
    }
    expect(JSON.stringify(lidos)).not.toMatch(/Xisto|Todos os pedidos foram|"por"|historico/);
    expect(JSON.stringify(lidos)).not.toContain(adminId);
    for (const { id } of [um, dois]) expect((await chamar('B', 'get', `/pedidos/${id}`)).status).toBe(404);
    const alterado = await chamar('A', 'put', `/pedidos/${um.id}`, { versao: 1, itens: [{ id: um.itens[0].id, quantidade: 1 }] });
    expect([alterado.status, codigo(alterado)]).toEqual([409, 'PEDIDO_FECHADO']);

    const novo = await pedir('A');
    expect(novo.notaId).not.toBe(um.notaId);
    // O mesmo envio, repetido depois do cancelamento, devolve o cancelado e não cria nada.
    const repetido = { id: um.id };
    const res = await enviar('A', repetido);
    expect([res.status, res.body.data.pedido.id, res.body.data.pedido.situacao]).toEqual([200, um.id, 'cancelado']);
    expect(await sql('select status, count(*)::int as n from notas group by 1 order by 1')).toEqual([{ status: 'aberta', n: 1 }, { status: 'cancelada', n: 1 }]);
    // Notas mostra as duas. Pedidos, só a aberta, com o pedido novo.
    const { notas } = (await chamar('admin', 'get', `/notas?status=todas&data=${somarDias(HOJE, 3)}`)).body.data;
    expect(notas.map((n) => [n.id, n.status, n.totalCentavos])).toEqual([[um.notaId, 'cancelada', 0], [novo.notaId, 'aberta', 15000]]);
    const { clientes } = (await chamar('admin', 'get', '/painel/pedidos')).body.data;
    expect(clientes.flatMap((c) => c.entregas).map((e) => [e.notaId, e.pedidos.map((p) => p.id)])).toEqual([[novo.notaId, [novo.id]]]);
  });

  test('cliente pede ao mesmo tempo que o admin cancela o último: o pedido fica em nota viva, 25 vezes', async () => {
    const erros = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (let i = 0; i < 25; i += 1) {
        await sql('truncate notas cascade');
        const ultimo = await pedir('A');
        const acoes = [() => cancelar(ultimo.id), () => enviar('A'), () => enviar('Zulmira')];
        const res = await Promise.all((i % 2 ? acoes : acoes.reverse()).map((acao) => acao()));
        expect(res.map(codigo)).toEqual(['ok', 'ok', 'ok']);
        const vivos = await sql("select n.id, n.status from pedidos p join notas n on n.id = p.nota_id where p.status = 'enviado'");
        expect(vivos.map((v) => v.status)).toEqual(['aberta', 'aberta']);
        expect(new Set(vivos.map((v) => v.id)).size).toBe(1);
      }
      expect(erros.mock.calls.map(String)).toEqual([]);
    } finally {
      erros.mockRestore();
    }
  });
});
