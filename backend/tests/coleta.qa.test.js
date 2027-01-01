// 1.10b, além de `coleta.test.js`: a soma contra uma conta à parte, as corridas com pedido, nota e anulação, a marcação antiga e o que cada um alcança no banco.
const { randomUUID } = require('crypto');
const { escrever, lerComo } = require('../src/config/transacao');
const { diaEmSaoPaulo } = require('../src/lib/datas');
const coletaModel = require('../src/models/coletaModel');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, ligar, semIds } = require('./loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const [ONTEM, HOJE, AMANHA] = ['2026-12-26', '2026-12-27', '2026-12-28'];
const relogio = { agora: INICIO };
let banco, sistema;
const pessoas = {}, ids = {}, ruas = {}, unidades = {}, vinculos = {}, fornecedores = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  for (const [quem, dados] of [['ana', FUNCIONARIO], ['caio', { nome: 'Caio', telefone: '10900000003', papel: 'funcionario' }]]) {
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(dados.telefone);
  }
  for (const [quem, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
    const dados = await sistema.comoCliente(quem, telefone);
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(telefone);
    ruas[quem] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [dados.clienteId, `Rua de ${quem}`]))[0].id;
  }
  await sql("update clientes set documento = '12.345.678/0001-90'");
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  for (const [nome, quais] of [['Tomate', ['Caixa', 'Kg']], ['Couve', ['Molho']], ['Alface', ['Caixa']]]) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    for (const unidade of quais) vinculos[`${nome} ${unidade}`] = (await sql('insert into produto_unidades (produto_id, unidade_id) values ($1, $2) returning id', [id, unidades[unidade]]))[0].id;
  }
  await sql("insert into precos (produto_unidade_id, valor, valido_desde, definido_por) select id, 987.65, '2026-01-01', $1 from produto_unidades", [ids.admin]);
  for (const nome of ['João', 'Maria', 'Zé']) {
    fornecedores[nome] = (await sql("insert into fornecedores (nome, telefone, documento) values ($1, '10988887777', '529.982.247-25') returning id", [nome]))[0].id;
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
// Erro 500 e travamento (40P01) passam por `console.error`: nenhum teste pode terminar com um.
let erros;
beforeEach(async () => {
  relogio.agora = INICIO;
  erros = jest.spyOn(console, 'error').mockImplementation(() => {});
  await sql('truncate notas, coletas cascade; update fornecedores set ativo = true');
});
afterEach(() => {
  const inesperados = erros.mock.calls.map(String);
  erros.mockRestore();
  expect(inesperados).toEqual([]);
});

const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
const codigo = ({ body }) => body.error?.code ?? 'ok';
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const enviar = (quem, dados) =>
  chamar(quem, 'post', '/coleta/lancamentos', { id: randomUUID(), pessoaId: ids[quem], fornecedorId: fornecedores.João, quantidade: 6, haSegundos: 0, produtoUnidadeId: vinculos['Tomate Caixa'], ...dados });
const lancar = async (quem, dados) => (await certo(enviar(quem, dados), 201)).lancamento;
const anular = (quem, id, motivo = 'Quantidade errada') => chamar(quem, 'post', `/coleta/lancamentos/${id}/anular`, { motivo });
const ver = async (quem = 'admin', dia = HOJE) => certo(chamar(quem, 'get', `/coleta?data=${dia}`));
const pedir = async (itens, itensDigitados = [], quem = 'A') =>
  (await certo(chamar(quem, 'post', '/pedidos', { id: randomUUID(), dataEntrega: AMANHA, enderecoId: ruas[quem], itens, itensDigitados }), 201)).pedido;
const notaDe = async ({ id }) => (await sql('select nota_id from pedidos where id = $1', [id]))[0].nota_id;
const sortear = (lista) => lista[Math.floor(Math.random() * lista.length)];
const embaralhar = (lista) => lista.map((v) => [Math.random(), v]).sort(([a], [b]) => a - b).map(([, v]) => v);

test('200 lançamentos sorteados, em três dias, com anulados e escritos: a soma é a da conta feita à parte, para cada um', async () => {
  const esperado = new Map();
  const ESCRITOS = { jilo: ['Jiló', 'jilo', 'JILÓ', ' jiló '], caqui: ['Caqui', 'caquí'] };
  for (let vez = 0; vez < 200; vez += 1) {
    const quem = sortear(['ana', 'caio', 'admin']);
    const haSegundos = Math.floor(Math.random() * 60 * 60 * 60);
    const doCatalogo = Math.random() < 0.6;
    const [nome, unidade] = doCatalogo ? sortear(Object.keys(vinculos)).split(' ') : [sortear(Object.keys(ESCRITOS)), sortear(['Caixa', 'Kg'])];
    // Em milésimos, para a conta à parte não ter erro de número quebrado.
    const mil = unidade === 'Kg' ? 1 + Math.floor(Math.random() * 20000) : 1000 * (1 + Math.floor(Math.random() * 20));
    const { id } = await lancar(quem, {
      quantidade: mil / 1000, haSegundos, fornecedorId: sortear(Object.values(fornecedores)),
      ...(doCatalogo ? { produtoUnidadeId: vinculos[`${nome} ${unidade}`] } : { produtoUnidadeId: undefined, nome: sortear(ESCRITOS[nome]), unidadeId: unidades[unidade] }),
    });
    const anulado = Math.random() < 0.2;
    if (anulado) await certo(anular('admin', id));
    const chave = `${diaEmSaoPaulo(INICIO - haSegundos * 1000)} ${nome.toLowerCase()} ${unidade}`;
    const conta = esperado.get(chave) ?? { mil: 0, quantos: 0 };
    esperado.set(chave, { mil: conta.mil + (anulado ? 0 : mil), quantos: conta.quantos + 1 });
  }
  const semAcento = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const doDia = async (quem, dia) =>
    (await ver(quem, dia)).linhas.map((l) => [`${dia} ${semAcento(l.nome)} ${l.unidade}`, { mil: Math.round(l.coletado * 1000), quantos: l.lancamentos.length }]);
  const veio = (await Promise.all(['2026-12-24', '2026-12-25', ONTEM, HOJE].map((dia) => doDia('admin', dia)))).flat();
  expect(veio).toHaveLength(esperado.size);
  expect(new Map(veio)).toEqual(esperado);
  for (const dia of [ONTEM, HOJE]) expect(await doDia('ana', dia)).toEqual(await doDia('admin', dia));
});

// 8: lançar não lê nem trava nota.
test('lançar e anular junto com pedido alterado, cancelado e nota emitida: nenhum erro, e o coletado não muda', async () => {
  const OUTROS = {
    alterar: ({ pedido }) => chamar('A', 'put', `/pedidos/${pedido.id}`, { versao: pedido.versao, itens: pedido.itens.map(({ id }) => ({ id, quantidade: 1 })) }),
    cancelar: ({ pedido }) => chamar('A', 'post', `/pedidos/${pedido.id}/cancelar`, {}),
    emitir: ({ notaId, marca }) => chamar('admin', 'post', `/notas/${notaId}/confirmar`, { marca, dataEntrega: '2026-12-29' }),
    'cancelar nota': ({ notaId, marca }) => chamar('admin', 'post', `/notas/${notaId}/cancelar`, { marca, motivo: 'Choveu' }),
  };
  for (const [qual, fazer] of Object.entries(OUTROS)) {
    for (let vez = 0; vez < 5; vez += 1) {
      await sql('truncate notas, coletas cascade');
      const pedido = await pedir([{ produtoUnidadeId: vinculos['Tomate Caixa'], quantidade: 4, precoCentavos: 98765 }]);
      const notaId = await notaDe(pedido);
      const { marca } = (await certo(chamar('admin', 'get', `/notas/${notaId}`))).nota;
      const errado = await lancar('caio', { quantidade: 50 });
      const res = await Promise.all(embaralhar([() => fazer({ pedido, notaId, marca }), () => enviar('ana', {}), () => enviar('caio', { quantidade: 4 }), () => anular('caio', errado.id)]).map((agora) => agora()));
      expect([qual, res.map(codigo)]).toEqual([qual, ['ok', 'ok', 'ok', 'ok']]);
      expect((await ver()).linhas.map((l) => l.coletado)).toEqual([10]);
    }
  }
});

test('ligar, aceitar e recusar o item escrito pelo cliente não mexe no lançamento de mesmo nome', async () => {
  const pedido = await pedir([], [{ nome: 'jiló', unidadeId: unidades.Caixa, quantidade: 9 }]);
  await lancar('ana', { produtoUnidadeId: undefined, nome: 'Jilo', unidadeId: unidades.Caixa, quantidade: 3 });
  const antes = await ver();
  await certo(chamar('admin', 'post', `/itens-aguardando/${pedido.itens[0].id}/aceitar`, { versao: 1 }));
  expect(await ver()).toEqual(antes);
  expect(antes.linhas).toMatchObject([{ nome: 'Jilo', coletado: 3 }]);
});

test('reenviar e anular o mesmo lançamento ao mesmo tempo: uma linha, anulada uma vez só', async () => {
  for (let vez = 0; vez < 10; vez += 1) {
    const id = randomUUID();
    await lancar('ana', { id });
    const res = await Promise.all(embaralhar([() => enviar('ana', { id }), () => anular('ana', id, 'Um'), () => anular('admin', id, 'Dois'), () => enviar('ana', { id })]).map((agora) => agora()));
    expect(res.map(codigo)).toEqual(['ok', 'ok', 'ok', 'ok']);
    const [k, ...mais] = await sql('select motivo_anulacao as motivo, anulado_por as por from coletas where id = $1', [id]);
    expect([mais.length, k.por]).toEqual([0, k.motivo === 'Um' ? ids.ana : ids.admin]);
  }
  expect((await ver()).linhas).toMatchObject([{ coletado: 0 }]);
});

test('o mesmo id ao mesmo tempo, de três autores e com a pessoa errada: uma linha, de quem gravou, e o resto recusado', async () => {
  for (let vez = 0; vez < 10; vez += 1) {
    const id = randomUUID();
    const envios = embaralhar([['ana', 6], ['ana', 6], ['ana', 6], ['caio', 7], ['caio', 7], ['admin', 8], ['admin', 8], ['ana', 9, 'caio'], ['caio', 9, 'ana'], ['admin', 9, 'A']]);
    const res = await Promise.all(envios.map(([quem, quantidade, pessoa = quem]) => enviar(quem, { id, quantidade, pessoaId: ids[pessoa] })));
    const linhas = await sql('select lancado_por, quantidade::int as qtd from coletas where id = $1', [id]);
    expect(linhas).toHaveLength(1);
    const dono = ['ana', 'caio', 'admin'].find((quem) => ids[quem] === linhas[0].lancado_por);
    expect(linhas[0].qtd).toBe({ ana: 6, caio: 7, admin: 8 }[dono]);
    expect(res.map(codigo)).toEqual(envios.map(([quem, , pessoa]) => (pessoa ? 'OUTRA_PESSOA' : quem === dono ? 'ok' : 'ID_JA_USADO')));
    expect(res.filter(({ status }) => status === 201)).toHaveLength(1);
    // A recusa não conta de quem é nem o que foi gravado.
    for (const { status, text } of res) if (status === 409) expect(semIds(text)).not.toMatch(/Ana|Caio|Tio|Tomate|João/);
  }
});

test('a janela do funcionário fecha à meia-noite seguinte: até lá anula o de ontem, e um segundo depois só o admin', async () => {
  // 23:59:59 do dia 27.
  relogio.agora = Date.parse('2026-12-28T02:59:59Z');
  const [um, dois] = [await lancar('ana', { quantidade: 1 }), await lancar('ana', { quantidade: 2 })];
  relogio.agora = Date.parse('2026-12-29T02:59:59Z');
  expect((await ver('ana', HOJE)).linhas).toMatchObject([{ coletado: 3 }]);
  expect(codigo(await anular('ana', um.id))).toBe('ok');
  relogio.agora += 1000;
  expect(codigo(await chamar('ana', 'get', `/coleta?data=${HOJE}`))).toBe('DATA_INVALIDA');
  // Nem o que ela mesma já anulou.
  for (const { id } of [um, dois]) expect(codigo(await anular('ana', id))).toBe('LANCAMENTO_NAO_ENCONTRADO');
  expect(await sql('select quantidade::int as qtd from coletas where anulado_em is null')).toEqual([{ qtd: 2 }]);
  expect(codigo(await anular('admin', dois.id))).toBe('ok');
});

test('a virada do dia é a de São Paulo, nos dois lados da meia-noite', async () => {
  relogio.agora = Date.parse('2026-12-28T03:00:01Z');
  await lancar('ana', { quantidade: 1, haSegundos: 0 });
  await lancar('ana', { quantidade: 2, haSegundos: 1 });
  await lancar('ana', { quantidade: 4, haSegundos: 2 });
  expect([(await ver('ana', AMANHA)).linhas[0].coletado, (await ver('ana', HOJE)).linhas[0].coletado]).toEqual([3, 4]);
});

describe('o que cada um alcança', () => {
  const comoLeitura = (quem, texto) =>
    escrever(banco.pool, async (db) => {
      await db.query('set local role app_leitura');
      await db.query("select set_config('app.usuario_id', $1, true)", [ids[quem]]);
      await db.query(texto);
    });

  test('pelo banco: o cliente não vê lançamento, a equipe vê, e ninguém escreve', async () => {
    await lancar('ana', {});
    await lancar('admin', {});
    const quantas = (quem) => lerComo(banco.pool, ids[quem], async (db) => (await db.query('select 1 from coletas')).rowCount);
    expect([await quantas('A'), await quantas('B'), await quantas('ana'), await quantas('admin')]).toEqual([0, 0, 2, 2]);
    const pelaConsulta = (quem, comAutores) => lerComo(banco.pool, ids[quem], (db) => coletaModel.listar(db, { data: HOJE, usuarioId: ids[quem], comAutores }));
    for (const comAutores of [true, false]) expect(await pelaConsulta('A', comAutores)).toEqual([]);
    expect(await lerComo(banco.pool, ids.A, (db) => coletaModel.listarFornecedores(db))).toEqual([]);
    // O nome do colega, o funcionário não lê nem que o service erre.
    expect(JSON.stringify(await pelaConsulta('ana', true))).not.toContain('Tio');
    for (const quem of ['A', 'ana', 'admin']) {
      for (const texto of ['update coletas set quantidade = 9', 'delete from coletas', `insert into coletas (nome, unidade, produto_unidade_id, quantidade, lancado_por) values ('x', 'x', '${vinculos['Tomate Kg']}', 1, '${ids[quem]}')`]) {
        // 42501: sem permissão.
        await expect(comoLeitura(quem, texto)).rejects.toMatchObject({ code: '42501' });
      }
    }
  });

  test('pelo banco: ligando a coleta às outras tabelas, o funcionário não acha nome de colega nem contato, e o cliente não acha nada', async () => {
    await pedir([{ produtoUnidadeId: vinculos['Tomate Caixa'], quantidade: 3, precoCentavos: 98765 }]);
    for (const quem of ['ana', 'caio', 'admin']) await lancar(quem, {});
    const ler = (quem, texto) => lerComo(banco.pool, ids[quem], async (db) => (await db.query(texto)).rows);
    const AUTORES = 'select p.nome, p.telefone from coletas k join perfis p on p.id = k.lancado_por';
    expect([await ler('A', AUTORES), await ler('ana', AUTORES), (await ler('admin', AUTORES)).length]).toEqual([[], [{ nome: 'Ana', telefone: '10900000002' }], 3]);
    const CONTATOS = 'select f.telefone, f.documento from coletas k join fornecedores f on f.id = k.fornecedor_id';
    expect([await ler('A', CONTATOS), await ler('ana', CONTATOS), (await ler('admin', CONTATOS)).length]).toEqual([[], [], 3]);
    expect(await ler('A', 'select * from fornecedores_da_coleta()')).toEqual([]);
    expect(Object.keys((await ler('ana', 'select * from fornecedores_da_coleta()'))[0])).toEqual(['id', 'nome', 'ativo']);
    // Nenhuma coluna do lançamento leva a preço, nota ou pedido. O item só existe nas marcações antigas.
    const [linha] = await ler('ana', 'select * from coletas');
    expect(Object.keys(linha).filter((coluna) => /preco|valor|nota|pedido|cliente/.test(coluna))).toEqual(['pedido_item_id']);
    expect(await ler('ana', 'select 1 from coletas where pedido_item_id is not null or data_entrega is not null')).toEqual([]);
  });

  test('os campos da resposta são só os combinados; nada de preço, contato, nem nome de colega para o funcionário', async () => {
    await pedir([{ produtoUnidadeId: vinculos['Tomate Caixa'], quantidade: 777, precoCentavos: 98765 }], [{ nome: 'pitaya', unidadeId: unidades.Caixa, quantidade: 1 }]);
    await lancar('admin', {});
    await lancar('caio', {});
    const camposDe = async (quem) => {
      const { id } = await lancar(quem, {});
      const respostas = [await chamar(quem, 'get', '/coleta'), await enviar(quem, {}), await anular(quem, id), await enviar(quem, { fornecedorId: 'x' }), await chamar(quem, 'get', '/coleta/opcoes')];
      const campos = new Set();
      const andar = (valor) => {
        if (Array.isArray(valor)) valor.forEach(andar);
        else if (valor && typeof valor === 'object') for (const [nome, dentro] of Object.entries(valor)) (campos.add(nome), andar(dentro));
      };
      respostas.forEach(({ body }) => andar(body));
      for (const { text } of respostas) expect(semIds(text)).not.toMatch(/987|777|8888|529|12\.345|pitaya|Rua /);
      return { campos: [...campos].sort(), texto: respostas.map(({ text }) => text).join() };
    };
    const COMBINADOS = [
      'aBuscar', 'aceitaFracao', 'code', 'coletado', 'conteudo', 'data', 'error', 'field', 'fornecedor', 'fornecedorId', 'fornecedores', 'hoje', 'id', 'lancadoEm', 'lancamento', 'lancamentos', 'linhas', 'message', 'meu', 'motivoAnulacao', 'nome',
      'ontem', 'produtoUnidadeId', 'produtos', 'quantidade', 'repetido', 'success', 'tipo', 'unidade', 'unidadeId', 'unidades',
    ];
    const funcionario = await camposDe('ana');
    expect(funcionario.campos).toEqual(COMBINADOS);
    expect(funcionario.texto).not.toMatch(/"Tio"|"Caio"/);
    expect((await camposDe('admin')).campos).toEqual([...COMBINADOS, 'lancadoPor'].sort());
  });

  test('funcionário desativado não lê, não lança e não anula na chamada seguinte', async () => {
    pessoas.davi = await sistema.dentro({ nome: 'Davi', telefone: '10900000004', papel: 'funcionario' });
    ids.davi = await sistema.idDe('10900000004');
    const { id } = await lancar('davi', {});
    await sql("update perfis set ativo = false where nome = 'Davi'");
    expect([await chamar('davi', 'get', '/coleta'), await chamar('davi', 'get', '/coleta/opcoes'), await enviar('davi', {}), await anular('davi', id)].map(({ status }) => status)).toEqual([401, 401, 401, 401]);
    expect(await sql('select anulado_em from coletas')).toEqual([{ anulado_em: null }]);
    // O que ele lançou continua valendo.
    expect((await ver()).linhas).toMatchObject([{ coletado: 6, lancamentos: [{ lancadoPor: 'Davi' }] }]);
  });
});
