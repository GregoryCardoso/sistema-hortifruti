// A encomenda ao fornecedor (RN67) pela API, com banco de verdade: o que cada lançamento abate, a repetição, as corridas e quem vê.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar, semIds } = require('../../tests/loginApoio');
const { lerComo } = require('../config/transacao');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const SETE_HORAS = Date.parse('2026-12-28T10:00:00Z');
const HORA = 60 * 60 * 1000;
const as = (hora) => SETE_HORAS + (hora - 7) * HORA;
const relogio = { agora: SETE_HORAS };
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
  for (const [quem, dados] of [['ana', FUNCIONARIO], ['caio', { nome: 'Caio', telefone: '10900000003', papel: 'funcionario' }], ['tia', { nome: 'Tia', telefone: '10900000004', papel: 'admin' }]]) {
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(dados.telefone);
  }
  pessoas.cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000011'));
  ids.cliente = await sistema.idDe('10900000011');
  pessoas.ninguem = sistema.navegador();
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  for (const [nome, quais] of [['Tomate', { Caixa: '20 kg', Kg: null }], ['Jiló', { Kg: null }], ['Couve', { Molho: null }]]) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    for (const [unidade, conteudo] of Object.entries(quais)) {
      vinculos[`${nome} ${unidade}`] = (await sql('insert into produto_unidades (produto_id, unidade_id, conteudo) values ($1, $2, $3) returning id', [id, unidades[unidade], conteudo]))[0].id;
    }
  }
  for (const nome of ['João', 'Maria']) {
    fornecedores[nome] = (await sql("insert into fornecedores (nome, telefone, documento) values ($1, '10988887777', '529.982.247-25') returning id", [nome]))[0].id;
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = SETE_HORAS;
  await sql('truncate notas, coletas, encomendas cascade; update fornecedores set ativo = true; update produtos set ativo = true');
});

const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const codigo = ({ body }) => body.error?.code ?? 'ok';
const aMao = (nome, unidade = 'Kg') => ({ produtoUnidadeId: undefined, nome, unidadeId: unidades[unidade] });

const daEncomenda = (dados) => ({ id: randomUUID(), fornecedorId: fornecedores.João, quantidade: 10, produtoUnidadeId: vinculos['Tomate Caixa'], ...dados });
const pedirEncomenda = (dados, quem = 'admin') => chamar(quem, 'post', '/encomendas', daEncomenda(dados));
// Cada encomenda um segundo depois da outra, para a ordem ser a da criação.
async function encomendar(dados) {
  relogio.agora += 1000;
  return (await certo(pedirEncomenda(dados), 201)).encomenda.id;
}
const doLancamento = (quem, dados) => ({ id: randomUUID(), pessoaId: ids[quem], fornecedorId: fornecedores.João, quantidade: 10, haSegundos: 0, produtoUnidadeId: vinculos['Tomate Caixa'], ...dados });
const enviar = (dados, quem = 'ana') => chamar(quem, 'post', '/coleta/lancamentos', doLancamento(quem, dados));
async function lancar(dados, quem) {
  relogio.agora += 1000;
  return (await certo(enviar(dados, quem), 201)).lancamento.id;
}
// Feito às `hora` sem sinal, e chega agora.
const lancarFeitoAs = (hora, dados) => certo(enviar({ haSegundos: Math.round((relogio.agora - as(hora)) / 1000), ...dados }), 201).then(({ lancamento }) => lancamento.id);
const anular = (id, quem = 'admin', dados = {}) => chamar(quem, 'post', `/coleta/lancamentos/${id}/anular`, { motivo: 'Quantidade errada', ...dados });
const cancelar = (id, motivo = 'Não vai chegar', quem = 'admin') => chamar(quem, 'post', `/encomendas/${id}/cancelar`, { motivo });
const porPreco = (id, dados, quem = 'admin') => chamar(quem, 'post', `/encomendas/${id}/preco`, dados);
const ver = async (id) => (await certo(chamar('admin', 'get', `/encomendas/${id}`))).encomenda;
const aChegar = async (id) => (await ver(id)).aChegar;
const listar = async (situacao) => (await certo(chamar('admin', 'get', `/encomendas${situacao ? `?situacao=${situacao}` : ''}`))).encomendas;
const aBuscar = async (quem = 'ana') => (await certo(chamar(quem, 'get', '/coleta'))).aBuscar.map((b) => `${b.fornecedor}: ${b.falta} ${b.unidade} de ${b.nome}`);
const tudo = async () => Promise.all(['coletas', 'encomendas', 'encomenda_coletas', 'encomenda_precos'].map((t) => sql(`select * from ${t} order by id`)));

// O que nunca pode acontecer, em qualquer ordem.
async function conferirAbatido() {
  expect(
    await sql(`select e.id from encomendas e join encomenda_coletas x on x.encomenda_id = e.id join coletas k on k.id = x.coleta_id where k.anulado_em is null group by e.id having sum(x.quantidade) > e.quantidade
      union all select k.id from coletas k join encomenda_coletas x on x.coleta_id = k.id group by k.id having sum(x.quantidade) > k.quantidade`)
  ).toEqual([]);
}

describe('abater', () => {
  test('1: 6 e 4 em uma de 10; 15 em uma de 10 e uma de 5; 12 abate 10; 0,1 e 0,2 Kg com 0,3 zeram', async () => {
    const dez = await encomendar();
    expect(await aChegar(dez)).toBe(10);
    await lancar({ quantidade: 6 });
    expect(await ver(dez)).toMatchObject({ chegou: 6, aChegar: 4, situacao: 'a_chegar' });
    await lancar({ quantidade: 4 });
    expect(await ver(dez)).toMatchObject({ chegou: 10, aChegar: 0, situacao: 'completa' });

    const [a, b] = [await encomendar(), await encomendar({ quantidade: 5 })];
    await lancar({ quantidade: 12 });
    expect([await aChegar(a), await aChegar(b)]).toEqual([0, 3]);
    const c = await encomendar({ quantidade: 5 });
    await lancar({ quantidade: 15 });
    expect([await aChegar(b), await aChegar(c)]).toEqual([0, 0]);

    const d = await encomendar();
    await lancar({ quantidade: 12 });
    expect(await ver(d)).toMatchObject({ chegou: 10, aChegar: 0 });

    const emKg = { produtoUnidadeId: vinculos['Tomate Kg'] };
    const [e, f] = [await encomendar({ ...emKg, quantidade: 0.1 }), await encomendar({ ...emKg, quantidade: 0.2 })];
    await lancar({ ...emKg, quantidade: 0.3 });
    expect([await aChegar(e), await aChegar(f)]).toEqual([0, 0]);
    expect(await listar()).toEqual([]);
  });

  test('2: outro fornecedor, outra unidade e escrito à mão contra catálogo não abatem; "Jiló" e "jilo" abatem', async () => {
    const doCatalogo = await encomendar({ produtoUnidadeId: vinculos['Jiló Kg'] });
    const escrito = await encomendar(aMao('Jiló'));
    await lancar({ produtoUnidadeId: vinculos['Jiló Kg'], fornecedorId: fornecedores.Maria });
    await lancar(aMao('Jiló', 'Caixa'));
    await lancar(aMao('Jiloeiro'));
    expect([await aChegar(doCatalogo), await aChegar(escrito)]).toEqual([10, 10]);
    await lancar({ ...aMao(' jilo '), quantidade: 3 });
    expect([await aChegar(doCatalogo), await aChegar(escrito)]).toEqual([10, 7]);
    await lancar({ produtoUnidadeId: vinculos['Jiló Kg'], quantidade: 4 });
    expect([await aChegar(doCatalogo), await aChegar(escrito)]).toEqual([6, 7]);
  });

  test('3 e 4: vale a hora em que a coleta foi feita, e o atrasado abate só o que ainda falta', async () => {
    const produto = (nome, unidade) => ({ produtoUnidadeId: vinculos[`${nome} ${unidade}`] });
    const [caixa, kg, jilo, couve] = [produto('Tomate', 'Caixa'), produto('Tomate', 'Kg'), produto('Jiló', 'Kg'), produto('Couve', 'Molho')];
    // Às 7:00 em ponto.
    const [noPrazo, cancelada, cheia] = await Promise.all([caixa, jilo, couve].map(async (dados) => (await certo(pedirEncomenda(dados), 201)).encomenda.id));
    relogio.agora = as(9);
    const depois = (await certo(pedirEncomenda(kg), 201)).encomenda.id;
    await certo(cancelar(cancelada));
    await certo(enviar(couve), 201);
    relogio.agora = as(12);
    await lancarFeitoAs(8, { ...caixa, quantidade: 4 });
    await lancarFeitoAs(8, kg);
    await lancarFeitoAs(8, { ...jilo, quantidade: 4 });
    const atrasado = await lancarFeitoAs(8, couve);
    expect(await ver(noPrazo)).toMatchObject({ chegou: 4, aChegar: 6 });
    expect(await ver(depois)).toMatchObject({ chegou: 0, aChegar: 10 });
    expect(await ver(cancelada)).toMatchObject({ chegou: 4, aChegar: 0, situacao: 'cancelada' });
    expect(await ver(cheia)).toMatchObject({ chegou: 10, aChegar: 0 });
    expect(await sql('select * from encomenda_coletas where coleta_id = $1', [atrasado])).toEqual([]);
    // Feito depois do cancelamento, não abate mais.
    await lancarFeitoAs(10, jilo);
    expect(await ver(cancelada)).toMatchObject({ chegou: 4 });
    // Na mesma hora da encomenda, abate.
    await lancarFeitoAs(9, { ...kg, quantidade: 1 });
    expect(await aChegar(depois)).toBe(9);
  });

  test('5: anular devolve à encomenda, que mostra o motivo; anular de novo não muda nada', async () => {
    const id = await encomendar();
    const lancado = await lancar({ quantidade: 6 });
    await certo(anular(lancado));
    const depois = await ver(id);
    expect(depois).toMatchObject({ chegou: 0, aChegar: 10, situacao: 'a_chegar' });
    expect(depois.chegadas).toEqual([{ lancamentoId: lancado, quantidade: 6, lancadoEm: expect.any(String), lancadoPor: 'Ana', motivoAnulacao: 'Quantidade errada' }]);
    const antes = await tudo();
    await certo(anular(lancado, 'admin', { motivo: 'Outro' }));
    expect(await tudo()).toEqual(antes);
  });
});

describe('a sobra de quem lançou a mesma mercadoria', () => {
  test('dois lançaram os mesmos 10 e um anula: a encomenda continua completa, pelo lançamento que vale', async () => {
    const id = await encomendar();
    const [daAna, doCaio] = [await lancar(), await lancar({}, 'caio')];
    await certo(anular(daAna, 'ana'));
    const depois = await ver(id);
    expect(depois).toMatchObject({ chegou: 10, aChegar: 0, situacao: 'completa' });
    expect(depois.chegadas.map((c) => [c.lancamentoId, c.quantidade, c.motivoAnulacao !== null])).toEqual([[daAna, 10, true], [doCaio, 10, false]]);
    await certo(anular(doCaio, 'caio'));
    expect(await aChegar(id)).toBe(10);
  });

  test('quem já tinha abatido uma parte abate o resto, na mesma linha; e a sobra não passa do que falta', async () => {
    const id = await encomendar();
    const [seis, quinze] = [await lancar({ quantidade: 6 }), await lancar({ quantidade: 15 }, 'caio')];
    await certo(anular(seis));
    expect(await ver(id)).toMatchObject({ chegou: 10, aChegar: 0 });
    expect((await sql('select quantidade::float as q from encomenda_coletas where coleta_id = $1', [quinze])).map(({ q }) => q)).toEqual([10]);
    await conferirAbatido();
  });

  test('do lançamento mais antigo para o mais novo, da encomenda mais antiga para a mais nova', async () => {
    const [a, b] = [await encomendar({ quantidade: 6 }), await encomendar({ quantidade: 6 })];
    const doze = await lancar({ quantidade: 12 });
    const [quatro, cinco] = [await lancar({ quantidade: 4 }), await lancar({ quantidade: 5 })];
    await certo(anular(doze));
    const de = async (id) => (await ver(id)).chegadas.filter((c) => !c.motivoAnulacao).map((c) => [c.lancamentoId, c.quantidade]);
    expect(await de(a)).toEqual([[quatro, 4], [cinco, 2]]);
    expect(await de(b)).toEqual([[cinco, 3]]);
  });

  test('coleta de antes da encomenda, de outro fornecedor ou já anulada não passa; a marcação antiga se anula como antes', async () => {
    const [antes, outro, anulada] = [await lancar(), await lancar({ fornecedorId: fornecedores.Maria }), await lancar()];
    await certo(anular(anulada));
    const id = await encomendar();
    const certa = await lancar({ quantidade: 7 });
    const semValer = await lancar();
    await certo(anular(semValer));
    await certo(anular(certa));
    expect(await aChegar(id)).toBe(10);
    expect((await sql('select coleta_id from encomenda_coletas')).map((x) => x.coleta_id).filter((x) => [antes, outro, anulada].includes(x))).toEqual([]);
    const [{ id: antiga }] = await sql(
      "insert into coletas (produto_unidade_id, nome, unidade, quantidade, data_entrega, lancado_por, lancado_em) values ($1, 'Tomate', 'Caixa', 3, '2026-12-28', $2, $3) returning id",
      [vinculos['Tomate Caixa'], ids.ana, new Date(relogio.agora)]
    );
    await certo(anular(antiga));
    expect(await aChegar(id)).toBe(10);
  });
});

describe('repetição e uso simultâneo', () => {
  test('6: o mesmo lançamento dez vezes ao mesmo tempo abate uma vez, e reenviar o anulado não abate', async () => {
    const id = await encomendar({ quantidade: 100 });
    const corpo = { id: randomUUID(), quantidade: 6 };
    relogio.agora += 1000;
    const res = await Promise.all(Array.from({ length: 10 }, () => enviar(corpo)));
    expect(res.map(({ status }) => status).sort()).toEqual([...Array(9).fill(200), 201]);
    expect(await aChegar(id)).toBe(94);
    await certo(anular(corpo.id));
    await certo(enviar(corpo));
    expect(await aChegar(id)).toBe(100);
  });

  test('7: vinte lançamentos de 1, juntos, em encomendas de 10 e 5 abatem 15', async () => {
    for (let vez = 0; vez < 10; vez += 1) {
      await sql('truncate coletas, encomendas cascade');
      const [a, b] = [await encomendar(), await encomendar({ quantidade: 5 })];
      const res = await Promise.all(Array.from({ length: 20 }, (_, i) => enviar({ quantidade: 1 }, i % 2 ? 'ana' : 'caio')));
      expect(res.map(({ status }) => status)).toEqual(Array(20).fill(201));
      expect([await aChegar(a), await aChegar(b)]).toEqual([0, 0]);
      expect((await sql('select sum(quantidade)::float as soma from encomenda_coletas'))[0].soma).toBe(15);
    }
  });

  test('8: lançar, anular, cancelar e pôr preço ao mesmo tempo, cruzados, por 100 rodadas: nenhum impasse e nunca a mais', async () => {
    const produtos = ['Tomate Caixa', 'Jiló Kg'].map((v) => ({ produtoUnidadeId: vinculos[v] }));
    const sortear = (lista) => lista[Math.floor(Math.random() * lista.length)];
    for (let rodada = 0; rodada < 100; rodada += 1) {
      const encomendas = [];
      const lancados = [];
      for (const dados of [...produtos, ...produtos]) encomendas.push(await encomendar({ ...dados, quantidade: 5 + (rodada % 4) }));
      for (const dados of [...produtos, ...produtos]) lancados.push(await lancar({ ...dados, quantidade: 4 + (rodada % 5) }));
      relogio.agora += 1000;
      const res = await Promise.all(
        [
          ...lancados.map((id) => () => anular(id, sortear(['admin', 'tia']))),
          () => anular(lancados[0]),
          ...produtos.flatMap((dados) => [1, 2, 3].map((q) => () => enviar({ ...dados, quantidade: q }, sortear(['ana', 'caio'])))),
          () => cancelar(encomendas[rodada % 4]),
          ...encomendas.map((id, i) => () => porPreco(id, { precoCentavos: 100 + i })),
        ].sort(() => Math.random() - 0.5).map((fazer) => fazer())
      );
      expect(res.filter(({ status }) => status >= 500)).toEqual([]);
      await conferirAbatido();
    }
  }, 120000);

  test('duas anulações e um lançamento, juntos: a sobra que vale nunca é contada duas vezes e nada fica esperando à toa', async () => {
    for (let vez = 0; vez < 40; vez += 1) {
      await sql('truncate coletas, encomendas cascade');
      const [a, b] = [await encomendar(), await encomendar()];
      const [um, dois] = [await lancar(), await lancar()];
      // Este sobrou inteiro. Quando os dois saem, só ele e o novo valem: 12 e 3 para 20.
      const sobra = await lancar({ quantidade: 12 }, 'caio');
      relogio.agora += 1000;
      await Promise.all([certo(anular(um)), certo(anular(dois, 'tia')), certo(enviar({ quantidade: 3 }), 201)]);
      await conferirAbatido();
      expect((await aChegar(a)) + (await aChegar(b))).toBe(5);
      expect((await sql('select sum(quantidade)::float as soma from encomenda_coletas where coleta_id = $1', [sobra]))[0].soma).toBe(12);
    }
  }, 60000);

  test('9: cancelar junto com a chegada que completa termina completa ou cancelada, com zero a chegar', async () => {
    const finais = new Set();
    for (let vez = 0; vez < 30; vez += 1) {
      const id = await encomendar();
      relogio.agora += 1000;
      const [chegada, cancelamento] = await Promise.all(vez % 2 ? [enviar({}), cancelar(id)] : [cancelar(id), enviar({})].reverse());
      expect(chegada.status).toBe(201);
      expect(['ok', 'ENCOMENDA_COMPLETA']).toContain(codigo(cancelamento));
      const { aChegar: falta, situacao } = await ver(id);
      expect(falta).toBe(0);
      expect(['completa', 'cancelada']).toContain(situacao);
      if (codigo(cancelamento) === 'ENCOMENDA_COMPLETA') expect(situacao).toBe('completa');
      finais.add(situacao);
    }
    expect(finais.size).toBeGreaterThan(0);
  });

  test('10: a mesma encomenda dez vezes grava uma, com um preço; de outro admin, `ID_JA_USADO`; o repetido vem antes das regras', async () => {
    const corpo = daEncomenda({ precoCentavos: 3800 });
    const res = await Promise.all(Array.from({ length: 10 }, () => chamar('admin', 'post', '/encomendas', corpo)));
    expect(res.map(({ status }) => status).sort()).toEqual([...Array(9).fill(200), 201]);
    for (const { body } of res) expect(body.data.encomenda).toMatchObject({ id: corpo.id, precoCentavos: 3800, encomendadoPor: 'Tio' });
    expect(await sql('select preco_unitario from encomenda_precos')).toHaveLength(1);
    expect(erroDe(await pedirEncomenda(corpo, 'tia'))).toEqual([409, 'ID_JA_USADO', undefined]);
    await sql('update fornecedores set ativo = false');
    expect((await certo(pedirEncomenda({ ...corpo, quantidade: 99, fornecedorId: 'x' }))).encomenda.quantidade).toBe(10);
    expect(await sql('select 1 from encomendas')).toHaveLength(1);
  });

  test('11: dois admins mudam o preço juntos: um grava e o outro recebe `PRECO_JA_MUDOU`; o anterior fica guardado', async () => {
    const id = await encomendar({ precoCentavos: 3800 });
    const res = await Promise.all([porPreco(id, { precoCentavos: 4000, vistoCentavos: 3800 }), porPreco(id, { precoCentavos: 4100, vistoCentavos: 3800 }, 'tia')]);
    expect(res.map(codigo).sort()).toEqual(['PRECO_JA_MUDOU', 'ok']);
    const { precoCentavos, precosAnteriores } = await ver(id);
    expect(precoCentavos).toBe(codigo(res[0]) === 'ok' ? 4000 : 4100);
    expect(precosAnteriores).toEqual([{ precoCentavos: 3800, por: 'Tio', em: expect.any(String) }]);
  });
});

describe('criar, preço e cancelar', () => {
  test('a resposta inteira, com a hora do servidor e os textos da época', async () => {
    const { encomenda, repetido } = await certo(pedirEncomenda({ precoCentavos: 3850 }), 201);
    expect(repetido).toBe(false);
    const daLista = {
      id: encomenda.id, fornecedor: 'João', fornecedorAtivo: true, nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', quantidade: 10, chegou: 0, aChegar: 10,
      situacao: 'a_chegar', precoCentavos: 3850, encomendadoEm: new Date(SETE_HORAS).toISOString(),
    };
    expect(encomenda).toEqual({ ...daLista, encomendadoPor: 'Tio', cancelamento: null, chegadas: [], precosAnteriores: [] });
    expect(await certo(chamar('admin', 'get', '/encomendas'))).toEqual({ hoje: '2026-12-28', encomendas: [daLista] });
  });

  test('dados errados, fornecedor desativado e produto desativado', async () => {
    const recusas = [
      [{ id: 'x' }, 400, 'CAMPO_INVALIDO', 'id'],
      [{ quantidade: 0 }, 400, 'CAMPO_INVALIDO', 'quantidade'],
      [{ quantidade: 1.5 }, 400, 'QUANTIDADE_INTEIRA', 'quantidade'],
      [{ fornecedorId: randomUUID() }, 404, 'FORNECEDOR_NAO_ENCONTRADO', 'fornecedorId'],
      [{ produtoUnidadeId: randomUUID() }, 404, 'ITEM_NAO_ENCONTRADO', 'produtoUnidadeId'],
      [{ nome: 'Jiló', unidadeId: unidades.Kg }, 400, 'CAMPO_INVALIDO', 'produtoUnidadeId'],
      [{ ...aMao('---') }, 400, 'CAMPO_INVALIDO', 'nome'],
      [{ ...aMao('Jiló'), unidadeId: undefined }, 400, 'CAMPO_OBRIGATORIO', 'unidadeId'],
      [{ precoCentavos: -1 }, 400, 'PRECO_INVALIDO', 'precoCentavos'],
      [{ precoCentavos: 10000000 }, 400, 'PRECO_INVALIDO', 'precoCentavos'],
    ];
    for (const [dados, ...erro] of recusas) expect([dados, ...erroDe(await pedirEncomenda(dados))]).toEqual([dados, ...erro]);
    await sql("update fornecedores set ativo = false where nome = 'João'; update produtos set ativo = false");
    expect(erroDe(await pedirEncomenda({}))).toEqual([409, 'FORNECEDOR_DESATIVADO', 'fornecedorId']);
    expect(await sql('select 1 from encomendas')).toEqual([]);
    await certo(pedirEncomenda({ fornecedorId: fornecedores.Maria }), 201);
    expect(erroDe(await chamar('admin', 'get', '/encomendas?situacao=x'))).toEqual([400, 'CAMPO_INVALIDO', 'situacao']);
    for (const id of ['x', randomUUID()]) {
      for (const res of [await chamar('admin', 'get', `/encomendas/${id}`), await cancelar(id), await porPreco(id, { precoCentavos: 1 })]) expect(erroDe(res).slice(0, 2)).toEqual([404, 'ENCOMENDA_NAO_ENCONTRADA']);
    }
  });

  test('preço: igual não grava, sem dizer o visto é recusado se já havia, e só com algo a chegar', async () => {
    const id = await encomendar();
    expect((await certo(porPreco(id, { precoCentavos: 0 }))).encomenda.precoCentavos).toBe(0);
    await certo(porPreco(id, { precoCentavos: 0 }));
    expect(await sql('select 1 from encomenda_precos')).toHaveLength(1);
    expect(erroDe(await porPreco(id, { precoCentavos: 100 }))).toEqual([409, 'PRECO_JA_MUDOU', 'precoCentavos']);
    expect(erroDe(await porPreco(id, { precoCentavos: 10000000, vistoCentavos: 0 }))).toEqual([400, 'PRECO_INVALIDO', 'precoCentavos']);
    await lancar();
    expect(erroDe(await porPreco(id, { precoCentavos: 100, vistoCentavos: 0 }))).toEqual([409, 'ENCOMENDA_COMPLETA', undefined]);
    const outra = await encomendar();
    await certo(cancelar(outra));
    expect(erroDe(await porPreco(outra, { precoCentavos: 100 }))).toEqual([409, 'ENCOMENDA_CANCELADA', undefined]);
  });

  test('18: cancelar exige motivo, tira só o que falta, guarda quem, quando e por quê, e repetir não muda', async () => {
    const id = await encomendar();
    await lancar({ quantidade: 4 });
    expect(erroDe(await cancelar(id, ' '))).toEqual([400, 'CAMPO_OBRIGATORIO', 'motivo']);
    const { encomenda } = await certo(cancelar(id));
    expect(encomenda).toMatchObject({ quantidade: 10, chegou: 4, aChegar: 0, situacao: 'cancelada', cancelamento: { por: 'Tio', em: new Date(relogio.agora).toISOString(), motivo: 'Não vai chegar' } });
    const antes = await tudo();
    relogio.agora += HORA;
    expect((await certo(cancelar(id, 'Lancei errado', 'tia'))).encomenda).toEqual(encomenda);
    expect(await tudo()).toEqual(antes);
    const cheia = await encomendar();
    await lancar();
    expect(erroDe(await cancelar(cheia))).toEqual([409, 'ENCOMENDA_COMPLETA', undefined]);
    // As abertas da mais antiga para a mais nova, e as encerradas ao contrário.
    const [x, y] = [await encomendar(), await encomendar()];
    expect((await listar()).map((e) => e.id)).toEqual([x, y]);
    expect((await listar('encerradas')).map((e) => [e.id, e.situacao])).toEqual([[cheia, 'completa'], [id, 'cancelada']]);
  });
});

describe('quem vê', () => {
  test('12: funcionário e cliente não alcançam as rotas, nem as tabelas pelo banco; a função dá só sete colunas à equipe', async () => {
    const id = await encomendar({ precoCentavos: 98765 });
    await lancar({ quantidade: 1 });
    for (const [quem, status] of [['ana', 403], ['cliente', 403], ['ninguem', 401]]) {
      const res = [await chamar(quem, 'get', '/encomendas'), await chamar(quem, 'get', `/encomendas/${id}`), await pedirEncomenda({}, quem), await porPreco(id, { precoCentavos: 1 }, quem), await cancelar(id, 'x', quem)];
      expect([quem, res.map((r) => r.status)]).toEqual([quem, Array(5).fill(status)]);
    }
    const doBanco = (quem, texto) => lerComo(banco.pool, ids[quem], async (db) => (await db.query(texto)).rows);
    for (const quem of ['ana', 'cliente']) {
      for (const tabela of ['encomendas', 'encomenda_coletas', 'encomenda_precos']) expect([quem, tabela, await doBanco(quem, `select * from ${tabela}`)]).toEqual([quem, tabela, []]);
    }
    expect(await doBanco('ana', 'select * from encomendas_a_buscar()')).toEqual([
      { fornecedor: 'João', produto_unidade_id: vinculos['Tomate Caixa'], unidade_digitada_id: null, nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', falta: '9.000' },
    ]);
    expect(await doBanco('cliente', 'select * from encomendas_a_buscar()')).toEqual([]);
  });

  test('13: com encomenda com e sem preço, o funcionário recebe a mesma resposta, sem "preco", "encomenda" nem "centavos"', async () => {
    const respostas = [];
    for (const preco of [{}, { precoCentavos: 98765 }]) {
      relogio.agora = SETE_HORAS;
      await sql('truncate coletas, encomendas cascade');
      await encomendar(preco);
      const { body: lancado } = await enviar({ quantidade: 4 });
      const { body: lista } = await chamar('ana', 'get', '/coleta');
      const { body: anulado } = await anular(lancado.data.lancamento.id, 'ana');
      respostas.push(semIds(JSON.stringify([lancado, lista, anulado])));
    }
    expect(respostas[0]).toBe(respostas[1]);
    expect(respostas[0]).not.toMatch(/preco|encomenda|centavos|987/i);
    expect(respostas[0]).toContain('"falta":6');
    // E a de lançar e a de anular são as mesmas de quando não há encomenda.
    await sql('truncate coletas, encomendas cascade');
    const { body: lancado } = await enviar({ quantidade: 4 });
    const { body: anulado } = await anular(lancado.data.lancamento.id, 'ana');
    const [comLancar, , comAnular] = JSON.parse(respostas[1]);
    expect(JSON.parse(semIds(JSON.stringify([lancado, anulado])))).toEqual([comLancar, comAnular]);
  });

  test('o que há a buscar soma as iguais do mesmo fornecedor, em ordem, só hoje, e some quando chega ou é cancelado', async () => {
    await encomendar({ fornecedorId: fornecedores.Maria, quantidade: 2 });
    await encomendar({ quantidade: 3 });
    await encomendar({ quantidade: 4 });
    const kg = await encomendar({ produtoUnidadeId: vinculos['Tomate Kg'], quantidade: 1.5 });
    await encomendar({ ...aMao('Pepino'), quantidade: 5 });
    await encomendar({ ...aMao('pepíno'), quantidade: 5 });
    const tudoABuscar = ['João: 10 Kg de pepíno', 'João: 7 Caixa de Tomate', 'João: 1.5 Kg de Tomate', 'Maria: 2 Caixa de Tomate'];
    expect(await aBuscar()).toEqual(tudoABuscar);
    expect(await aBuscar('admin')).toEqual(tudoABuscar);
    expect((await certo(chamar('ana', 'get', '/coleta?data=2026-12-27'))).aBuscar).toEqual([]);
    await lancar({ quantidade: 5 });
    await certo(cancelar(kg));
    expect(await aBuscar()).toEqual(['João: 10 Kg de pepíno', 'João: 2 Caixa de Tomate', 'Maria: 2 Caixa de Tomate']);
    // De ontem também: a encomenda espera até chegar.
    relogio.agora += 24 * HORA;
    pessoas.ana = sistema.navegador();
    await pessoas.ana.entrar(FUNCIONARIO.telefone);
    expect(await aBuscar()).toHaveLength(3);
  });

  test('15: anular com a conta de outra pessoa é recusado antes de tudo, também para o admin; sem dizer, funciona', async () => {
    const id = await lancar();
    const antes = await tudo();
    for (const [quem, dequem] of [['ana', 'caio'], ['admin', 'ana'], ['admin', 'tia']]) expect(erroDe(await anular(id, quem, { pessoaId: ids[dequem] }))).toEqual([409, 'OUTRA_PESSOA', undefined]);
    expect(erroDe(await anular('x', 'ana', { pessoaId: ids.caio, motivo: '' })).slice(0, 2)).toEqual([400, 'CAMPO_OBRIGATORIO']);
    expect(await tudo()).toEqual(antes);
    await certo(anular(id, 'ana', { pessoaId: ids.ana }));
    await certo(anular(await lancar(), 'ana'));
  });
});

test('Somar por produto traz o que está a chegar, de todos os fornecedores, do catálogo e do escrito à mão', async () => {
  const { rows: [{ id: enderecoId, cliente_id: clienteId }] } = await banco.pool.query("insert into enderecos (cliente_id, descricao) select id, 'Rua 1' from clientes returning id, cliente_id");
  await sql("insert into notas (cliente_id, endereco_id, data_entrega) values ($1, $2, '2026-12-29')", [clienteId, enderecoId]);
  await sql('insert into pedidos (nota_id, criado_por) select id, $1 from notas', [ids.admin]);
  await sql("insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue) select id, $1, 'Tomate', 'Caixa', 2, 2 from pedidos", [vinculos['Tomate Caixa']]);
  await sql("insert into pedido_itens (pedido_id, nome_digitado, unidade_digitada_id, nome, unidade, qtd_pedida, qtd_entregue) select id, 'jiló', $1, 'jiló', 'Kg', 3, 3 from pedidos", [unidades.Kg]);
  await encomendar();
  await encomendar({ fornecedorId: fornecedores.Maria, quantidade: 5 });
  await encomendar({ ...aMao('JILO'), quantidade: 0.5 });
  await encomendar({ produtoUnidadeId: vinculos['Jiló Kg'], quantidade: 50 });
  await lancar({ quantidade: 4 });
  const { linhas } = await certo(chamar('admin', 'get', '/painel/pedidos/por-produto'));
  expect(linhas.map((l) => [l.tipo, l.nome, l.total, l.aChegar, l.unidadeId])).toEqual([['escrito', 'jiló', 3, 0.5, unidades.Kg], ['produto', 'Tomate', 2, 11, unidades.Caixa]]);
});
