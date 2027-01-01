// A coleta por fornecedor (RN58 e RN59) pela API, com banco de verdade: a soma, quem vê e anula cada dia, a repetição e as corridas.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar, semIds } = require('../../tests/loginApoio');

// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const UMA_HORA = 60 * 60 * 1000;
const [ANTEONTEM, ONTEM, HOJE, AMANHA] = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'];
const relogio = { agora: INICIO };
let banco;
let sistema;
const pessoas = {};
const ids = {};
const unidades = {};
const vinculos = {};
const fornecedores = {};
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
  pessoas.cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000011'));
  ids.cliente = await sistema.idDe('10900000011');
  pessoas.ninguem = sistema.navegador();
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  for (const [nome, quais] of [['Tomate', { Caixa: '20 kg', Kg: null }], ['Couve', { Molho: null }]]) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    for (const [unidade, conteudo] of Object.entries(quais)) {
      vinculos[`${nome} ${unidade}`] = (await sql('insert into produto_unidades (produto_id, unidade_id, conteudo) values ($1, $2, $3) returning id', [id, unidades[unidade], conteudo]))[0].id;
    }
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
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql("truncate notas, coletas cascade; update fornecedores set ativo = true; update produtos set ativo = true, disponivel = true; update unidades set ativo = true; update produtos set nome = 'Tomate' where nome like 'Tomate%'");
});

const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field, body.error?.message];
const codigo = ({ body }) => body.error?.code ?? 'ok';
const corpo = (quem, dados) => ({ id: randomUUID(), pessoaId: ids[quem], fornecedorId: fornecedores.João, quantidade: 6, haSegundos: 0, produtoUnidadeId: vinculos['Tomate Caixa'], ...dados });
const aMao = (nome, unidade = 'Caixa') => ({ produtoUnidadeId: undefined, nome, unidadeId: unidades[unidade] });
const enviar = (quem, dados) => chamar(quem, 'post', '/coleta/lancamentos', corpo(quem, dados));
const lancar = async (quem, dados) => (await certo(enviar(quem, dados), 201)).lancamento;
const anular = (quem, id, motivo = 'Quantidade errada') => chamar(quem, 'post', `/coleta/lancamentos/${id}/anular`, { motivo });
const ver = async (quem = 'admin', data) => certo(chamar(quem, 'get', `/coleta${data ? `?data=${data}` : ''}`));
const linhas = async (quem, data) =>
  (await ver(quem, data)).linhas.map((l) => `${l.nome} ${l.unidade}: ${l.coletado}, ${l.lancamentos.map((x) => `${x.quantidade} de ${x.fornecedor}${x.motivoAnulacao ? ' (anulado)' : ''}`).join(' + ')}`);
const quantas = async () => (await sql('select count(*)::int as n from coletas'))[0].n;

test('1: 6 de João e 4 de Maria, por pessoas diferentes, dão 10, sem pedido nem data de entrega na resposta', async () => {
  const primeiro = await certo(enviar('ana', {}), 201);
  expect(primeiro).toEqual({ lancamento: { id: expect.any(String), nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', fornecedor: 'João', quantidade: 6, lancadoEm: '2026-12-27T18:00:00.000Z', meu: true, motivoAnulacao: null }, repetido: false });
  relogio.agora += UMA_HORA;
  const segundo = await lancar('admin', { fornecedorId: fornecedores.Maria, quantidade: 4 });
  expect(segundo).toMatchObject({ meu: true, lancadoPor: 'Tio' });
  const linha = { tipo: 'produto', id: vinculos['Tomate Caixa'], nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', unidadeId: unidades.Caixa, aceitaFracao: false, coletado: 10 };
  const daEpoca = { nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg' };
  const [doJoao, daMaria] = [
    { id: primeiro.lancamento.id, ...daEpoca, fornecedorId: fornecedores.João, fornecedor: 'João', quantidade: 6, lancadoEm: '2026-12-27T18:00:00.000Z', motivoAnulacao: null },
    { id: segundo.id, ...daEpoca, fornecedorId: fornecedores.Maria, fornecedor: 'Maria', quantidade: 4, lancadoEm: '2026-12-27T19:00:00.000Z', motivoAnulacao: null },
  ];
  expect(await ver('ana')).toEqual({ hoje: HOJE, ontem: ONTEM, data: HOJE, linhas: [{ ...linha, lancamentos: [{ ...doJoao, meu: true }, { ...daMaria, meu: false }] }], aBuscar: [] });
  expect((await ver('admin')).linhas).toEqual([{ ...linha, lancamentos: [{ ...doJoao, meu: false, lancadoPor: 'Ana' }, { ...daMaria, meu: true, lancadoPor: 'Tio' }] }]);
});

test('2: Caixa e Kg não se somam, 0,1 e 0,2 Kg dão 0,3, e quantidade errada é recusada', async () => {
  await lancar('ana', { quantidade: 3 });
  for (const quantidade of [0.1, 0.2]) await lancar('ana', { produtoUnidadeId: vinculos['Tomate Kg'], quantidade, haSegundos: quantidade === 0.1 ? 1 : 0 });
  expect(await linhas()).toEqual(['Tomate Caixa: 3, 3 de João', 'Tomate Kg: 0.3, 0.1 de João + 0.2 de João']);
  expect(erroDe(await enviar('ana', { quantidade: 2.5 }))).toEqual([400, 'QUANTIDADE_INTEIRA', 'quantidade', 'Use número inteiro em: Tomate (Caixa).']);
  expect(erroDe(await enviar('ana', { ...aMao('jiló'), quantidade: 2.5 }))[1]).toBe('QUANTIDADE_INTEIRA');
  for (const quantidade of [0, -1, '6', null, 100000, 0.0001]) expect([quantidade, ...erroDe(await enviar('ana', { quantidade })).slice(0, 3)]).toEqual([quantidade, 400, 'CAMPO_INVALIDO', 'quantidade']);
  expect(await quantas()).toBe(3);
});

test('3: produto sem pedido e escrito à mão; "Jiló" e "jilo" na mesma unidade somam', async () => {
  await lancar('ana', { ...aMao(' Jiló '), quantidade: 2 });
  relogio.agora += UMA_HORA;
  await lancar('caio', { ...aMao('jilo'), quantidade: 3, fornecedorId: fornecedores.Maria });
  await lancar('caio', { ...aMao('jilo', 'Kg'), quantidade: 1.5 });
  expect(await linhas()).toEqual(['jilo Caixa: 5, 2 de João + 3 de Maria', 'jilo Kg: 1.5, 1.5 de João']);
  const [caixa] = (await ver()).linhas;
  expect(caixa).toMatchObject({ tipo: 'escrito', id: caixa.lancamentos[0].id, conteudo: null, unidadeId: unidades.Caixa, aceitaFracao: false });
  expect(caixa.lancamentos).toMatchObject([{ nome: 'Jiló', unidade: 'Caixa', conteudo: null }, { nome: 'jilo', unidade: 'Caixa', conteudo: null }]);
});

test('4: opções só com o que está ativo, sem preço nem dado pessoal; id que não existe é recusado, e o desativado depois é aceito', async () => {
  const opcoes = async (quem) => certo(chamar(quem, 'get', '/coleta/opcoes'));
  const todas = await opcoes('ana');
  expect(todas).toEqual({
    produtos: [
      { id: expect.any(String), nome: 'Couve', unidades: [{ produtoUnidadeId: vinculos['Couve Molho'], nome: 'Molho', conteudo: null, aceitaFracao: false }] },
      { id: expect.any(String), nome: 'Tomate', unidades: expect.arrayContaining([{ produtoUnidadeId: vinculos['Tomate Caixa'], nome: 'Caixa', conteudo: '20 kg', aceitaFracao: false }]) },
    ],
    unidades: expect.arrayContaining([{ id: unidades.Kg, nome: 'Kg', aceitaFracao: true }]),
    fornecedores: ['João', 'Maria', 'Zé'].map((nome) => ({ id: fornecedores[nome], nome })),
  });
  expect(await opcoes('admin')).toEqual(todas);
  expect(semIds(JSON.stringify(todas))).not.toMatch(/987|preco|telefone|documento|8888|529/i);

  await sql("update fornecedores set ativo = false where nome = 'João'; update produtos set ativo = false where nome = 'Tomate'; update unidades set ativo = false where nome = 'Bandeja'; update produtos set disponivel = false where nome = 'Couve'");
  const depois = await opcoes('ana');
  expect([depois.produtos.map((p) => p.nome), depois.fornecedores.map((f) => f.nome)]).toEqual([['Couve'], ['Maria', 'Zé']]);
  expect(depois.unidades.map((u) => u.nome)).not.toContain('Bandeja');
  await lancar('ana', {});
  await lancar('ana', aMao('jiló', 'Bandeja'));
  for (const fornecedorId of [randomUUID(), 'x']) {
    expect(erroDe(await enviar('ana', { fornecedorId }))).toEqual([404, 'FORNECEDOR_NAO_ENCONTRADO', 'fornecedorId', 'Fornecedor não encontrado. Escolha outro na lista.']);
  }
  for (const produtoUnidadeId of [randomUUID(), 'x']) {
    expect(erroDe(await enviar('ana', { produtoUnidadeId }))).toEqual([404, 'ITEM_NAO_ENCONTRADO', 'produtoUnidadeId', 'Este produto não existe mais no cadastro.']);
  }
  expect(await quantas()).toBe(2);
});

test('5: o mesmo id dez vezes ao mesmo tempo grava uma linha; de outra pessoa, nada', async () => {
  const id = randomUUID();
  const res = await Promise.all(Array.from({ length: 10 }, () => enviar('ana', { id })));
  expect(res.map(({ status }) => status).sort()).toEqual([...Array(9).fill(200), 201]);
  expect(new Set(res.map(({ body }) => JSON.stringify(body.data.lancamento))).size).toBe(1);
  // O gravado volta antes de qualquer regra, mesmo que os dados não valham mais.
  expect(await certo(enviar('ana', { id, quantidade: 2.5, fornecedorId: randomUUID(), haSegundos: -1 }))).toMatchObject({ repetido: true, lancamento: { quantidade: 6 } });
  for (const quem of ['caio', 'admin']) expect(erroDe(await enviar(quem, { id }))).toEqual([409, 'ID_JA_USADO', undefined, 'Não foi possível enviar. Tente de novo.']);
  for (const pessoaId of [ids.caio, randomUUID(), 'x']) {
    expect(erroDe(await enviar('ana', { pessoaId }))).toEqual([409, 'OUTRA_PESSOA', undefined, 'A conta mudou neste aparelho. Entre de novo com a sua.']);
  }
  expect(await sql('select lancado_por, quantidade::int as qtd from coletas')).toEqual([{ lancado_por: ids.ana, qtd: 6 }]);

  const disputado = randomUUID();
  const dois = await Promise.all(['ana', 'caio'].map((quem) => enviar(quem, { id: disputado })));
  expect(dois.map(codigo).sort()).toEqual(['ID_JA_USADO', 'ok']);
  expect(await quantas()).toBe(2);
});

test('6: anular guarda autor, hora e motivo, repetir não muda, e reenviar não revive', async () => {
  const id = randomUUID();
  await lancar('ana', { id, haSegundos: 1 });
  await lancar('ana', { quantidade: 1 });
  relogio.agora += UMA_HORA;
  expect((await certo(anular('ana', id, '  Fornecedor   errado '))).lancamento).toMatchObject({ id, quantidade: 6, motivoAnulacao: 'Fornecedor errado', meu: true });
  const gravado = () => sql('select anulado_por, anulado_em, motivo_anulacao, quantidade::int as qtd from coletas where id = $1', [id]);
  const antes = await gravado();
  expect(antes).toEqual([{ anulado_por: ids.ana, anulado_em: new Date(relogio.agora), motivo_anulacao: 'Fornecedor errado', qtd: 6 }]);
  relogio.agora += UMA_HORA;
  for (const quem of ['ana', 'admin']) expect((await certo(anular(quem, id, 'Outro'))).lancamento.motivoAnulacao).toBe('Fornecedor errado');
  expect(await certo(enviar('ana', { id }))).toMatchObject({ repetido: true, lancamento: { motivoAnulacao: 'Fornecedor errado' } });
  expect(await gravado()).toEqual(antes);
  expect(await linhas()).toEqual(['Tomate Caixa: 1, 6 de João (anulado) + 1 de João']);

  const outro = await lancar('ana', { produtoUnidadeId: vinculos['Couve Molho'] });
  await Promise.all(['ana', 'admin', 'admin', 'ana'].map((quem, i) => certo(anular(quem, outro.id, `Motivo ${i}`))));
  expect((await linhas())[0]).toBe('Couve Molho: 0, 6 de João (anulado)');
  expect(await sql('select 1 from coletas k where anulado_em is not null and right(motivo_anulacao, 1)::int in (0, 3) <> (anulado_por = $1) and id = $2', [ids.ana, outro.id])).toEqual([]);

  const deCaio = await lancar('caio', {});
  for (const alvo of [deCaio.id, randomUUID(), 'x']) expect(erroDe(await anular('ana', alvo))).toEqual([404, 'LANCAMENTO_NAO_ENCONTRADO', undefined, 'Lançamento não encontrado.']);
  for (const [motivo, code] of [[' ', 'CAMPO_OBRIGATORIO'], ['x'.repeat(201), 'TEXTO_LONGO'], [undefined, 'CAMPO_OBRIGATORIO']]) {
    expect(erroDe(await pessoas.caio.chamar('post', `/coleta/lancamentos/${deCaio.id}/anular`, { motivo })).slice(1, 3)).toEqual([code, 'motivo']);
  }
  expect((await certo(anular('admin', deCaio.id))).lancamento).toMatchObject({ meu: false, lancadoPor: 'Caio' });
});

test('7: o dia é o da hora do lançamento, e o funcionário vê e anula só hoje e ontem', async () => {
  // 00:10 do dia 28: lançado às 23:50 do dia 27.
  relogio.agora = Date.parse('2026-12-28T03:10:00Z');
  const deOntem = await lancar('ana', { haSegundos: 20 * 60 });
  expect(deOntem.lancadoEm).toBe('2026-12-28T02:50:00.000Z');
  const antigo = await lancar('ana', { quantidade: 2, haSegundos: 25 * 60 * 60 });
  expect(await sql('select recebido_em, data_entrega from coletas')).toEqual(Array(2).fill({ recebido_em: new Date(relogio.agora), data_entrega: null }));
  relogio.agora = Date.parse('2026-12-28T03:30:00Z');
  expect(await ver('ana')).toEqual({ hoje: AMANHA, ontem: HOJE, data: AMANHA, linhas: [], aBuscar: [] });
  expect(await linhas('ana', HOJE)).toEqual(['Tomate Caixa: 6, 6 de João']);
  expect(erroDe(await chamar('ana', 'get', `/coleta?data=${ONTEM}`))).toEqual([400, 'DATA_INVALIDA', 'data', 'Escolha hoje ou ontem.']);
  expect(erroDe(await chamar('ana', 'get', '/coleta?data=2026-12-29'))[3]).toBe('Escolha hoje ou ontem.');
  expect(erroDe(await chamar('admin', 'get', '/coleta?data=2026-12-29'))).toEqual([400, 'DATA_INVALIDA', 'data', 'Escolha até hoje.']);
  for (const data of ['ruim', '2026-02-30', '0000-01-01', '']) expect((await chamar('admin', 'get', `/coleta?data=${data}`)).status).toBe(400);
  expect(await linhas('admin', ONTEM)).toEqual(['Tomate Caixa: 2, 2 de João']);
  expect(await linhas('admin', ANTEONTEM)).toEqual([]);

  expect(codigo(await anular('ana', antigo.id))).toBe('LANCAMENTO_NAO_ENCONTRADO');
  expect(codigo(await anular('ana', deOntem.id))).toBe('ok');
  expect(codigo(await anular('admin', antigo.id))).toBe('ok');
  for (const haSegundos of [-1, 30 * 24 * 60 * 60 + 1]) expect(erroDe(await enviar('ana', { haSegundos })).slice(0, 3)).toEqual([400, 'CAMPO_INVALIDO', 'haSegundos']);
  await lancar('ana', { haSegundos: 30 * 24 * 60 * 60 });
});

test('o lançamento guarda o nome da época, e a linha continua uma só depois de renomear', async () => {
  await lancar('ana', {});
  await sql("update produtos set nome = 'Tomate italiano' where nome = 'Tomate'");
  expect(await linhas()).toEqual(['Tomate Caixa: 6, 6 de João']);
  relogio.agora += UMA_HORA;
  await lancar('ana', { quantidade: 1 });
  expect(await linhas()).toEqual(['Tomate italiano Caixa: 7, 6 de João + 1 de João']);
  expect(await sql('select nome, unidade, conteudo from coletas order by lancado_em')).toEqual([{ nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg' }, { nome: 'Tomate italiano', unidade: 'Caixa', conteudo: '20 kg' }]);
});

test('10: sem login e cliente são recusados; dados errados e campo a mais também, sem gravar', async () => {
  const { id } = await lancar('ana', {});
  for (const [quem, status] of [['ninguem', 401], ['cliente', 403]]) {
    const res = [
      await chamar(quem, 'get', '/coleta'), await chamar(quem, 'get', '/coleta/opcoes'), await chamar(quem, 'post', '/coleta/lancamentos', corpo('ana')), await anular(quem, id),
    ];
    expect([quem, res.map((r) => r.status)]).toEqual([quem, [status, status, status, status]]);
  }
  for (const [dados, code, field] of [
    [{ id: 'x' }, 'CAMPO_INVALIDO', 'id'],
    [{ id: undefined }, 'CAMPO_OBRIGATORIO', 'id'],
    [{ pessoaId: undefined }, 'CAMPO_OBRIGATORIO', 'pessoaId'],
    [{ fornecedorId: undefined }, 'CAMPO_OBRIGATORIO', 'fornecedorId'],
    [{ quantidade: undefined }, 'CAMPO_OBRIGATORIO', 'quantidade'],
    [{ haSegundos: undefined }, 'CAMPO_OBRIGATORIO', 'haSegundos'],
    [{ haSegundos: 1.5 }, 'CAMPO_INVALIDO', 'haSegundos'],
    [{ produtoUnidadeId: undefined }, 'CAMPO_OBRIGATORIO', 'nome'],
    [{ produtoUnidadeId: undefined, nome: 'jiló' }, 'CAMPO_OBRIGATORIO', 'unidadeId'],
    [{ ...aMao('jiló'), unidadeId: randomUUID() }, 'CAMPO_INVALIDO', 'unidadeId'],
    [{ ...aMao('--') }, 'CAMPO_INVALIDO', 'nome'],
    [{ ...aMao('x'.repeat(81)) }, 'TEXTO_LONGO', 'nome'],
    [{ nome: 'jiló' }, 'CAMPO_INVALIDO', 'produtoUnidadeId'],
    [{ dataEntrega: HOJE }, 'CAMPO_DESCONHECIDO', undefined],
    [{ lancadoPor: ids.caio }, 'CAMPO_DESCONHECIDO', undefined],
  ]) expect([dados, ...erroDe(await enviar('ana', dados)).slice(1, 3)]).toEqual([dados, code, field]);
  expect(await quantas()).toBe(1);
});
