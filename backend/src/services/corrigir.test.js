// "Corrigir" (RN68) pela API, com banco de verdade: coleta, venda na pedra e perda. Os números dos testes são os critérios de aceite da 4.6.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { lerCsv } = require('../../tests/lerCsv');
const { FUNCIONARIO, ligar, semIds } = require('../../tests/loginApoio');

// 28/12/2026, no horário de São Paulo.
const as = (hora, dia = '2026-12-28') => Date.parse(`${dia}T00:00:00-03:00`) + hora * 60 * 60 * 1000;
const HOJE = '2026-12-28';
const relogio = { agora: as(8) };
const pessoas = {};
const ids = {};
const unidades = {};
const fornecedores = {};
let banco;
let sistema;
let caixa;
let kg;
let couve;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  for (const [quem, dados] of [
    ['ana', FUNCIONARIO], ['caio', { nome: 'Caio', telefone: '10900000003', papel: 'funcionario' }], ['tia', { nome: 'Tia', telefone: '10900000004', papel: 'admin' }],
  ]) {
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(dados.telefone);
  }
  for (const nome of ['João', 'Maria']) fornecedores[nome] = (await sql('insert into fornecedores (nome) values ($1) returning id', [nome]))[0].id;
  pessoas.cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000011'));
  ids.cliente = await sistema.idDe('10900000011');
  pessoas.fornecedor = await sistema.dentro({ nome: 'Seu João', telefone: '10900000012', papel: 'fornecedor', fornecedorId: fornecedores.João });
  ids.fornecedor = await sistema.idDe('10900000012');
  pessoas.ninguem = sistema.navegador();
  ids.ninguem = randomUUID();
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  const vincular = async (nome, unidade, conteudo) =>
    (await sql(
      `with p as (insert into produtos (nome) select $1::text where not exists (select 1 from produtos where nome = $1) returning id)
       insert into produto_unidades (produto_id, unidade_id, conteudo) select id, $2, $3 from (select id from p union select id from produtos where nome = $1) x returning id`,
      [nome, unidades[unidade], conteudo]
    ))[0].id;
  [caixa, kg, couve] = [await vincular('Tomate', 'Caixa', '20 kg'), await vincular('Tomate', 'Kg', null), await vincular('Couve', 'Molho', null)];
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = as(8);
  await sql("truncate coletas, encomendas, perdas, vendas_pedra, contagens, pagamentos_fornecedor cascade; update produtos set nome = 'Tomate' where nome = 'Tomate italiano'; update fornecedores set ativo = true");
});

const chamar = (quem, metodo, url, dados) => pessoas[quem].chamar(metodo, url, dados);
async function certo(res, status = 200) {
  const { status: veio, body } = await res;
  expect([veio, body.error]).toEqual([status, undefined]);
  return body.data;
}
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const contarStatus = (respostas) => respostas.map(({ status }) => status).sort();

// Um caso de cada tipo: 10 caixas de tomate, e como lançar, corrigir, anular e ler.
const COLETA = {
  tabela: 'coletas', url: '/coleta/lancamentos', nome: 'lancamento', hora: 'lancado_em', anuladoPor: 'anulado_por', autor: 'lancado_por',
  corpo: (quem, quantidade) => ({ pessoaId: ids[quem], fornecedorId: fornecedores.João, produtoUnidadeId: caixa, quantidade }),
};
const PEDRA = {
  tabela: 'vendas_pedra', url: '/vendas-pedra', nome: 'venda', hora: 'vendida_em', anuladoPor: 'anulada_por', autor: 'vendido_por',
  corpo: (quem, quantidade) => ({ pessoaId: ids[quem], pixCentavos: quantidade * 100, itens: [{ produtoUnidadeId: caixa, quantidade, precoCentavos: 100 }] }),
};
const PERDA = {
  tabela: 'perdas', url: '/perdas', nome: 'perda', hora: 'lancado_em', anuladoPor: 'anulado_por', autor: 'lancado_por',
  corpo: (quem, quantidade) => ({ produtoUnidadeId: caixa, quantidade }),
};
const TIPOS = [['coleta', COLETA], ['venda na pedra', PEDRA], ['perda', PERDA]];

async function lancar(tipo, { quem = 'admin', quantidade = 10, ...mais } = {}) {
  const dados = await certo(chamar(quem, 'post', tipo.url, { id: randomUUID(), ...(tipo !== PERDA && { haSegundos: 0 }), ...tipo.corpo(quem, quantidade), ...mais }), 201);
  return dados[tipo.nome].id;
}
const tentar = (tipo, id, { quem = 'admin', quantidade = 12, ...mais } = {}) => chamar(quem, 'post', `${tipo.url}/${id}/corrigir`, { id: randomUUID(), ...tipo.corpo(quem, quantidade), ...mais });
const corrigir = async (tipo, id, dados) => (await certo(tentar(tipo, id, dados), 201))[tipo.nome];
const anular = (tipo, id, quem = 'admin') => chamar(quem, 'post', `${tipo.url}/${id}/anular`, { motivo: 'Errado' });
const linhas = (tipo) => sql(`select * from ${tipo.tabela} order by id`);
const valendo = async ({ tabela, hora, autor, anuladoPor }) =>
  sql(`select id, ${hora} as hora, ${autor} as autor, corrige_id from ${tabela} where ${anuladoPor} is null`);

const contar = (quantidade) => certo(chamar('admin', 'post', '/estoque/contagens', { id: randomUUID(), produtoUnidadeId: caixa, quantidade }), 201);
const galpao = async () => (await certo(chamar('admin', 'get', '/estoque'))).linhas.find((l) => l.nome === 'Tomate' && l.unidade === 'Caixa').galpao;
async function encomendar({ preco, ...dados } = {}) {
  const corpo = { id: randomUUID(), fornecedorId: fornecedores.João, produtoUnidadeId: caixa, quantidade: 10, ...(preco !== undefined && { precoCentavos: preco }), ...dados };
  return (await certo(chamar('admin', 'post', '/encomendas', corpo), 201)).encomenda.id;
}
const encomenda = async (id) => {
  const { chegou, aChegar } = (await certo(chamar('admin', 'get', `/encomendas/${id}`))).encomenda;
  return [chegou, aChegar];
};
const por = (lancamentoId, precoCentavos) => certo(chamar('admin', 'post', '/compras/precos', { precos: [{ lancamentoId, precoCentavos }] }));
const precoDe = (id) => sql('select (preco_unitario * 100)::int as preco, da_encomenda, definido_por from coleta_precos where coleta_id = $1 and trocado_em is null', [id]);
const resumo = (mes) => certo(chamar('admin', 'get', `/financeiro/resumo?mes=${mes}`));

describe.each(TIPOS)('%s', (_, tipo) => {
  test('1: 10 às 8h, contagem de 12 às 9h e corrigida para 12 às 10h: o galpão mostra 12', async () => {
    const errado = await lancar(tipo);
    relogio.agora = as(9);
    await contar(12);
    relogio.agora = as(10);
    await corrigir(tipo, errado);
    expect(await galpao()).toBe(12);
  });

  test('a hora e o autor são os do errado, e o errado continua guardado com quem corrigiu', async () => {
    const quem = tipo === PERDA ? 'tia' : 'ana';
    const errado = await lancar(tipo, { quem });
    const [antes] = await linhas(tipo);
    relogio.agora = as(10, '2026-12-30');
    const novo = await corrigir(tipo, errado);
    expect(await valendo(tipo)).toEqual([{ id: novo.id, hora: new Date(as(8)), autor: ids[quem], corrige_id: errado }]);
    const [anulado] = await sql(`select * from ${tipo.tabela} where id = $1`, [errado]);
    const quando = tipo === PEDRA ? { anulada_em: new Date(relogio.agora) } : { anulado_em: new Date(relogio.agora) };
    expect(anulado).toEqual({ ...antes, ...quando, [tipo.anuladoPor]: ids.admin, motivo_anulacao: 'Corrigido' });
  });

  test('8: o mesmo envio dez vezes ao mesmo tempo, e depois, grava uma vez', async () => {
    const errado = await lancar(tipo);
    const id = randomUUID();
    const respostas = await Promise.all(Array.from({ length: 10 }, () => tentar(tipo, errado, { id })));
    expect(contarStatus(respostas)).toEqual([...Array(9).fill(200), 201]);
    expect(respostas.map(({ body }) => body.data[tipo.nome].id)).toEqual(Array(10).fill(id));
    // O endereço com o id em maiúsculas é o mesmo lançamento.
    expect(await certo(tentar(tipo, errado.toUpperCase(), { id, quantidade: 99 }))).toMatchObject({ repetido: true });
    expect(await linhas(tipo)).toHaveLength(2);
  });

  test('8: corrigir e anular ao mesmo tempo, ou duas correções diferentes: só um vale', async () => {
    for (let vez = 0; vez < 6; vez += 1) {
      const errado = await lancar(tipo);
      const acoes = [() => tentar(tipo, errado), () => (vez % 2 ? tentar(tipo, errado, { quem: 'tia', quantidade: 7 }) : anular(tipo, errado, 'tia'))];
      if (vez > 2) acoes.reverse();
      const respostas = await Promise.all(acoes.map((agir) => agir()));
      const gravou = respostas.filter(({ status }) => status === 201).length;
      for (const res of respostas.filter(({ status }) => status >= 300)) expect(erroDe(res)).toEqual([409, 'JA_ANULADO', undefined]);
      const [{ motivo_anulacao: motivo }] = await sql(`select motivo_anulacao from ${tipo.tabela} where id = $1`, [errado]);
      expect([motivo, gravou]).toEqual(motivo === 'Errado' ? ['Errado', 0] : ['Corrigido', 1]);
      expect(await sql(`select 1 from ${tipo.tabela} where corrige_id = $1`, [errado])).toHaveLength(gravou);
    }
  });

  test('8: o mesmo id novo para dois errados ao mesmo tempo: um vale, e o outro errado continua valendo', async () => {
    const errados = [await lancar(tipo), await lancar(tipo)];
    const id = randomUUID();
    const respostas = await Promise.all(errados.map((errado) => tentar(tipo, errado, { id })));
    expect(respostas.map(({ status, body }) => body.error?.code ?? status).sort()).toEqual([201, 'ID_JA_USADO']);
    expect(await valendo(tipo)).toHaveLength(2);
  });

  test('9: corrigida três vezes, só a última vale, com a hora da primeira', async () => {
    const primeiro = await lancar(tipo);
    let atual = primeiro;
    for (const [i, quantidade] of [11, 12, 13].entries()) {
      relogio.agora = as(9 + i);
      atual = (await corrigir(tipo, atual, { quantidade })).id;
    }
    expect(await valendo(tipo)).toMatchObject([{ id: atual, hora: new Date(as(8)) }]);
    expect(await linhas(tipo)).toHaveLength(4);
    const res = await tentar(tipo, primeiro);
    expect(erroDe(res)).toEqual([409, 'JA_ANULADO', undefined]);
    expect(res.body.error.message).toMatch(/já foi anulad[oa] ou corrigid[oa]\. Confira na lista\.$/);
  });

  test('10: o que não vale é recusado, e nada muda', async () => {
    const [errado, outro] = [await lancar(tipo), await lancar(tipo)];
    const antes = await linhas(tipo);
    const naoEncontrado = { coletas: 'LANCAMENTO_NAO_ENCONTRADO', vendas_pedra: 'VENDA_NAO_ENCONTRADA', perdas: 'PERDA_NAO_ENCONTRADA' }[tipo.tabela];
    const comQuantidade = (quantidade) => (tipo === PEDRA ? { itens: [{ produtoUnidadeId: caixa, quantidade, precoCentavos: 100 }] } : { quantidade });
    for (const [id, dados, esperado] of [
      [errado, { quantidade: 10 }, [400, 'NADA_MUDOU', undefined]],
      [errado, { quantidade: 10, ...(tipo !== PEDRA && { produtoUnidadeId: caixa.toUpperCase() }) }, [400, 'NADA_MUDOU', undefined]],
      [errado, comQuantidade(2.5), [400, 'QUANTIDADE_INTEIRA', tipo === PEDRA ? 'itens' : 'quantidade']],
      [errado, comQuantidade(0), [400, 'CAMPO_INVALIDO', tipo === PEDRA ? 'itens' : 'quantidade']],
      [errado, { id: 'x' }, [400, 'CAMPO_INVALIDO', 'id']],
      [errado, { id: errado }, [409, 'ID_JA_USADO', undefined]],
      [errado, { id: outro }, [409, 'ID_JA_USADO', undefined]],
      [errado, { haSegundos: 0 }, [400, 'CAMPO_DESCONHECIDO', undefined]],
      [errado, { precoCentavos: 100 }, [400, 'CAMPO_DESCONHECIDO', undefined]],
      [randomUUID(), {}, [404, naoEncontrado, undefined]],
      ['x', {}, [404, naoEncontrado, undefined]],
      ...(tipo === PERDA ? [] : [[errado, { pessoaId: ids.tia }, [409, 'OUTRA_PESSOA', undefined]]]),
    ]) expect([dados, ...erroDe(await tentar(tipo, id, dados))]).toEqual([dados, ...esperado]);
    expect(await linhas(tipo)).toEqual(antes);
  });

  test('o id de uma correção só serve para repetir quem a fez', async () => {
    const errado = await lancar(tipo);
    const { id } = await corrigir(tipo, errado);
    expect(erroDe(await tentar(tipo, errado, { id, quem: 'tia' }))).toEqual([409, 'ID_JA_USADO', undefined]);
  });

  test('7: quem não pode recebe 401 ou 403, e nada muda', async () => {
    const errado = await lancar(tipo);
    const antes = await linhas(tipo);
    for (const [quem, status] of [['ninguem', 401], ['cliente', 403], ['fornecedor', 403], ...(tipo === COLETA ? [] : [['ana', 403]])]) {
      expect([quem, (await tentar(tipo, errado, { quem })).status]).toEqual([quem, status]);
    }
    expect(await linhas(tipo)).toEqual(antes);
  });

  test('o mesmo produto fica com o nome e o conteúdo da época', async () => {
    const errado = await lancar(tipo);
    await sql("update produtos set nome = 'Tomate italiano' where nome = 'Tomate'; update produto_unidades set conteudo = '22 kg' where conteudo = '20 kg'");
    const novo = await corrigir(tipo, errado);
    await sql("update produto_unidades set conteudo = '20 kg' where conteudo = '22 kg'");
    expect(tipo === PEDRA ? novo.itens[0] : novo).toMatchObject({ nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', quantidade: 12 });
  });
});

describe('coleta', () => {
  test('2: corrigida depois de uma encomenda das 18h, não a abate nem pega o preço dela', async () => {
    const errado = await lancar(COLETA);
    relogio.agora = as(18);
    const e = await encomendar({ preco: 3800 });
    relogio.agora = as(19);
    const { id } = await corrigir(COLETA, errado);
    expect([await encomenda(e), await precoDe(id)]).toEqual([[0, 10], []]);
  });

  test('3: corrigida de 10 para 6, chegaram 6; trocando o fornecedor, a encomenda volta inteira a esperar', async () => {
    relogio.agora = as(7);
    const [e, daMaria] = [await encomendar({ preco: 3800 }), await encomendar({ fornecedorId: fornecedores.Maria, quantidade: 4, preco: 4200 })];
    relogio.agora = as(8);
    const errado = await lancar(COLETA);
    relogio.agora = as(10);
    const seis = await corrigir(COLETA, errado, { quantidade: 6 });
    expect([await encomenda(e), await encomenda(daMaria)]).toEqual([[6, 4], [0, 4]]);
    expect(await precoDe(seis.id)).toMatchObject([{ preco: 3800, da_encomenda: true }]);
    const trocado = await corrigir(COLETA, seis.id, { quantidade: 6, fornecedorId: fornecedores.Maria });
    expect([await encomenda(e), await encomenda(daMaria)]).toEqual([[0, 10], [4, 0]]);
    expect(await precoDe(trocado.id)).toMatchObject([{ preco: 4200, da_encomenda: true }]);
  });

  test('3: corrigida para menos, a sobra de outro lançamento passa a abater e recebe o preço', async () => {
    relogio.agora = as(7);
    const e = await encomendar({ preco: 3800 });
    relogio.agora = as(8);
    const errado = await lancar(COLETA);
    relogio.agora = as(9);
    const outro = await lancar(COLETA, { quantidade: 3 });
    expect(await precoDe(outro)).toEqual([]);
    await corrigir(COLETA, errado, { quantidade: 6 });
    expect([await encomenda(e), (await precoDe(outro))[0].preco]).toEqual([[9, 1], 3800]);
  });

  test('4: compra de 31/12 corrigida em 02/01 continua em dezembro, no resumo e no arquivo, e janeiro não muda', async () => {
    relogio.agora = as(23.5, '2026-12-31');
    const errado = await lancar(COLETA);
    const venda = await lancar(PEDRA);
    await por(errado, 3800);
    relogio.agora = as(9, '2027-01-02');
    const janeiro = await resumo('2027-01');
    await corrigir(COLETA, errado);
    await corrigir(PEDRA, venda);
    // O "anterior" de janeiro é dezembro.
    const depois = await resumo('2027-01');
    expect(depois.atual).toEqual(janeiro.atual);
    expect([janeiro, depois].map(({ anterior }) => [anterior.comprasCentavos, anterior.pedraCentavos])).toEqual([[38000, 1000], [45600, 1200]]);
    const arquivos = async (mes) => (await certo(chamar('admin', 'get', `/financeiro/exportar?mes=${mes}`))).arquivos.map(({ conteudo }) => lerCsv(conteudo));
    const dezembro = JSON.stringify(await arquivos('2026-12'));
    expect([dezembro.includes('456,00'), dezembro.includes('380,00'), dezembro.includes('12,00')]).toEqual([true, false, true]);
    expect((await arquivos('2027-01')).flat()).toEqual([]);
  });

  test('5: o preço fica com o mesmo fornecedor, produto e unidade; some se um deles mudou; o funcionário nunca o recebe', async () => {
    const aMao = (nome, unidade = 'Kg') => ({ produtoUnidadeId: undefined, nome, unidadeId: unidades[unidade] });
    for (const [antes, depois, fica] of [
      [{}, {}, true],
      [{}, { fornecedorId: fornecedores.Maria }, false],
      [{}, { produtoUnidadeId: couve }, false],
      [{}, { produtoUnidadeId: kg }, false],
      [{}, aMao('Tomate', 'Caixa'), false],
      [aMao('Jilo'), aMao('Jiló'), true],
      [aMao('Jilo'), aMao('Jilo', 'Caixa'), false],
      [aMao('Jilo'), aMao('Quiabo'), false],
    ]) {
      const errado = await lancar(COLETA, { quem: 'ana', ...antes });
      await por(errado, 3877);
      const res = await tentar(COLETA, errado, { quem: 'ana', quantidade: 10, ...(depois.fornecedorId || depois.produtoUnidadeId || depois.nome ? {} : { quantidade: 12 }), ...depois });
      const { lancamento } = await certo(res, 201);
      expect(semIds(res.text)).not.toMatch(/3877|38[.,]77|preco/i);
      expect([depois, await precoDe(lancamento.id)]).toEqual([depois, fica ? [{ preco: 3877, da_encomenda: false, definido_por: ids.admin }] : []]);
    }
  });

  test('5: sem preço, o mesmo produto continua sem, mesmo que a encomenda tenha ganhado um depois; o outro que recebe a sobra herda, e trocar o produto também', async () => {
    relogio.agora = as(7);
    const e = await encomendar({ quantidade: 20 });
    const deCouve = await encomendar({ produtoUnidadeId: couve, quantidade: 20 });
    relogio.agora = as(8);
    const errado = await lancar(COLETA);
    relogio.agora = as(9);
    for (const id of [e, deCouve]) await certo(chamar('admin', 'post', `/encomendas/${id}/preco`, { precoCentavos: 3800 }));
    relogio.agora = as(10);
    const nove = await corrigir(COLETA, errado, { quantidade: 9 });
    expect([await encomenda(e), await precoDe(nove.id)]).toEqual([[9, 11], []]);
    // 11 abatem, e 4 sobram: a correção para menos passa 2 da sobra.
    const outro = await lancar(COLETA, { quantidade: 15 });
    await sql('delete from coleta_precos where coleta_id = $1', [outro]);
    const sete = await corrigir(COLETA, nove.id, { quantidade: 7 });
    expect([await encomenda(e), await precoDe(sete.id), (await precoDe(outro))[0].preco]).toEqual([[20, 0], [], 3800]);
    const trocado = await corrigir(COLETA, sete.id, { quantidade: 7, produtoUnidadeId: couve });
    expect([await encomenda(deCouve), (await precoDe(trocado.id))[0].preco]).toEqual([[7, 13], 3800]);
  });

  test('a linha mostra o nome do que vale, e o errado vem antes do certo, seja qual for o id', async () => {
    const aMao = (nome) => ({ produtoUnidadeId: undefined, nome, unidadeId: unidades.Kg });
    for (let vez = 0; vez < 16; vez += 1) {
      await sql('truncate coletas cascade');
      // Metade com o id do errado menor que o do certo, e metade ao contrário.
      const comecos = vez % 2 ? ['0', 'f'] : ['f', '0'];
      const [idErrado, idCerto] = comecos.map((c) => c + randomUUID().slice(1));
      await lancar(COLETA, { id: idErrado, ...aMao('Jilo') });
      await corrigir(COLETA, idErrado, { id: idCerto, quantidade: 10, ...aMao('Jiló') });
      const { linhas: naTela } = await certo(chamar('admin', 'get', '/coleta'));
      expect(naTela.map((l) => [l.nome, l.lancamentos.map(({ id }) => id)])).toEqual([['Jiló', [idErrado, idCerto]]]);
      const { entregas } = await certo(chamar('fornecedor', 'get', '/minhas-entregas'));
      expect(entregas.map(({ id }) => id)).toEqual([idCerto, idErrado]);
    }
  });

  test('já pago ao fornecedor: pode, e o saldo se recalcula', async () => {
    const errado = await lancar(COLETA);
    await por(errado, 1000);
    await certo(chamar('admin', 'post', `/fornecedores/${fornecedores.João}/pagamentos`, { id: randomUUID(), valorCentavos: 10000, metodo: 'pix', pagoEm: HOJE }), 201);
    await corrigir(COLETA, errado);
    const [{ falta }] = await sql('select falta_pagar::float8 as falta from fornecedores_resumo where id = $1', [fornecedores.João]);
    expect(falta).toBe(20);
  });

  test('6 e 7: o funcionário corrige só o próprio, de hoje ou ontem, e também o que o admin corrigiu por ele', async () => {
    const naoAchou = [404, 'LANCAMENTO_NAO_ENCONTRADO', undefined];
    const meu = await lancar(COLETA, { quem: 'ana' });
    expect(erroDe(await tentar(COLETA, meu, { quem: 'caio' }))).toEqual(naoAchou);
    const doAdmin = await corrigir(COLETA, meu);
    expect(doAdmin).toMatchObject({ meu: false, lancadoPor: 'Ana' });
    relogio.agora = as(23, '2026-12-29');
    const denovo = await corrigir(COLETA, doAdmin.id, { quem: 'ana', quantidade: 5 });
    expect(denovo).toEqual({ id: denovo.id, nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', fornecedor: 'João', quantidade: 5, lancadoEm: new Date(as(8)).toISOString(), meu: true, motivoAnulacao: null });
    relogio.agora = as(0, '2026-12-30');
    expect(erroDe(await tentar(COLETA, denovo.id, { quem: 'ana' }))).toEqual(naoAchou);
  });

  test('fornecedor desativado continua valendo; marcação antiga é recusada', async () => {
    const errado = await lancar(COLETA);
    await sql('update fornecedores set ativo = false');
    await corrigir(COLETA, errado);
    const [{ id: antiga }] = await sql(
      "insert into coletas (produto_unidade_id, nome, unidade, quantidade, data_entrega, lancado_por) values ($1, 'Tomate', 'Caixa', 3, '2026-12-28', $2) returning id",
      [caixa, ids.admin]
    );
    const res = await tentar(COLETA, antiga);
    expect([...erroDe(res), res.body.error.message]).toEqual([409, 'LANCAMENTO_ANTIGO', undefined, 'Este lançamento é antigo. Anule e lance de novo.']);
  });

  test('8: correções cruzadas de dois produtos, com lançamentos, anulações e preços no meio: sem impasse, e nada é abatido a mais', async () => {
    for (let vez = 0; vez < 5; vez += 1) {
      relogio.agora = as(7) + vez * 1000;
      for (const produtoUnidadeId of [caixa, couve]) await encomendar({ produtoUnidadeId, preco: 3800 });
      const deTomate = [];
      const deCouve = [];
      for (let i = 0; i < 3; i += 1) {
        deTomate.push(await lancar(COLETA, { quantidade: 4 }));
        deCouve.push(await lancar(COLETA, { quantidade: 4, produtoUnidadeId: couve }));
      }
      const respostas = await Promise.all([
        ...[0, 1].flatMap((i) => [tentar(COLETA, deTomate[i], { produtoUnidadeId: couve, quem: 'tia' }), tentar(COLETA, deCouve[i])]),
        ...[caixa, couve].map((produtoUnidadeId) => chamar('ana', 'post', COLETA.url, { id: randomUUID(), haSegundos: 0, ...COLETA.corpo('ana', 5), produtoUnidadeId })),
        anular(COLETA, deTomate[2]), anular(COLETA, deCouve[2], 'tia'),
        chamar('admin', 'post', '/compras/precos', { precos: [deTomate[2], deCouve[2]].map((lancamentoId) => ({ lancamentoId, precoCentavos: 100 })) }),
      ]);
      expect(contarStatus(respostas.slice(0, 8))).toEqual([200, 200, 201, 201, 201, 201, 201, 201]);
      expect([200, 409]).toContain(respostas[8].status);
    }
    expect(
      await sql(`select e.id from encomendas e join encomenda_coletas x on x.encomenda_id = e.id join coletas k on k.id = x.coleta_id where k.anulado_em is null group by e.id, e.quantidade having sum(x.quantidade) > e.quantidade
        union all select k.id from coletas k join encomenda_coletas x on x.coleta_id = k.id group by k.id having sum(x.quantidade) > k.quantidade`)
    ).toEqual([]);
  });

  test('sem impasse com quem desativa a pessoa: cada correção vale inteira ou nem começa', async () => {
    for (let vez = 0; vez < 5; vez += 1) {
      const errados = [];
      for (let i = 0; i < 6; i += 1) errados.push(await lancar(COLETA, { quem: i % 2 ? 'caio' : 'tia' }));
      const mudar = (quem, ativo) => chamar('admin', 'patch', `/perfis/${ids[quem]}`, { ativo });
      const respostas = await Promise.all([
        ...errados.slice(0, 3).map((errado) => tentar(COLETA, errado, { quem: 'tia' })),
        mudar('tia', false), mudar('caio', false),
        ...errados.slice(3).map((errado) => tentar(COLETA, errado)),
      ]);
      const correcoes = [...respostas.slice(0, 3), ...respostas.slice(5)];
      for (const { status } of correcoes) expect([201, 401]).toContain(status);
      expect([respostas[3].status, respostas[4].status]).toEqual([200, 200]);
      const gravadas = correcoes.filter(({ status }) => status === 201).length;
      expect(await sql('select 1 from coletas where corrige_id = any($1::uuid[])', [errados])).toHaveLength(gravadas);
      expect(await sql('select 1 from coletas where anulado_em is not null and id = any($1::uuid[])', [errados])).toHaveLength(gravadas);
      await mudar('tia', true);
      await mudar('caio', true);
      await pessoas.tia.entrar('10900000004');
      await pessoas.caio.entrar('10900000003');
    }
  });
});

describe('venda na pedra', () => {
  test('6: "Recebido por pessoa" continua com quem recebeu, no dia dela', async () => {
    const errada = await lancar(PEDRA, { quem: 'ana' });
    relogio.agora = as(9, '2026-12-30');
    const nova = await corrigir(PEDRA, errada);
    expect(nova).toMatchObject({ data: HOJE, minha: false, vendidoPor: 'Ana', totalCentavos: 1200 });
    const { pessoas: quem } = await certo(chamar('admin', 'get', `/financeiro/recebido?inicio=${HOJE}&fim=${HOJE}`));
    expect(quem.map(({ nome }) => nome)).toEqual(['Ana']);
    expect((await certo(chamar('admin', 'get', `/vendas-pedra?data=${HOJE}`))).totais.totalCentavos).toBe(1200);
  });

  test('10: soma diferente, sem valor e lista vazia são recusadas; a ordem dos itens não é mudança; muda de com itens para só o total e volta', async () => {
    const itens = [{ produtoUnidadeId: caixa, quantidade: 1, precoCentavos: 100 }, { nome: 'Jiló', unidadeId: unidades.Kg, quantidade: 0.5, precoCentavos: 200 }];
    const errada = await lancar(PEDRA, { pixCentavos: 200, itens });
    const antes = [await linhas(PEDRA), await sql('select * from venda_pedra_itens order by id')];
    for (const [dados, codigo, campo] of [
      [{ pixCentavos: 300, itens }, 'SOMA_DIFERENTE', 'formas'],
      [{ pixCentavos: 0, itens: undefined }, 'SEM_VALOR', 'formas'],
      [{ pixCentavos: 200, itens: [] }, 'SEM_ITENS', 'itens'],
      [{ pixCentavos: 200, itens: [...itens].reverse() }, 'NADA_MUDOU', undefined],
    ]) expect(erroDe(await tentar(PEDRA, errada, dados))).toEqual([400, codigo, campo]);
    expect([await linhas(PEDRA), await sql('select * from venda_pedra_itens order by id')]).toEqual(antes);
    const soTotal = await corrigir(PEDRA, errada, { pixCentavos: 200, itens: undefined });
    expect(soTotal.itens).toEqual([]);
    const outraForma = await corrigir(PEDRA, soTotal.id, { pixCentavos: undefined, dinheiroCentavos: 200, itens: undefined });
    expect(outraForma).toMatchObject({ pixCentavos: 0, dinheiroCentavos: 200 });
    expect((await corrigir(PEDRA, outraForma.id, { pixCentavos: 200, itens })).itens).toHaveLength(2);
  });
});

test('perda: a que vale vem antes das erradas, seja qual for o id', async () => {
  for (const [umId, outroId] of [['0', 'f'], ['f', '0']].map((comecos) => comecos.map((c) => c + randomUUID().slice(1)))) {
    await sql('truncate perdas');
    await lancar(PERDA, { id: umId });
    await corrigir(PERDA, umId, { id: outroId });
    expect((await certo(chamar('admin', 'get', '/perdas'))).perdas.map(({ id }) => id)).toEqual([outroId, umId]);
  }
});

test('perda: mudar só o motivo também é corrigir', async () => {
  const errada = await lancar(PERDA, { motivo: 'Caiu' });
  expect(erroDe(await tentar(PERDA, errada, { quantidade: 10, motivo: ' Caiu ' }))).toEqual([400, 'NADA_MUDOU', undefined]);
  expect(await corrigir(PERDA, errada, { quantidade: 10, motivo: 'Estragou' })).toMatchObject({ motivo: 'Estragou', quantidade: 10, anulacao: null });
});

test('coleta: "Jiló" e "jilo" na mesma linha: cada um volta com o próprio nome, reenviá-lo sem mudança é recusado, e mudar a quantidade não troca o nome', async () => {
  const aMao = (nome) => ({ produtoUnidadeId: undefined, nome, unidadeId: unidades.Caixa });
  const primeiro = await lancar(COLETA, aMao('Jiló'));
  relogio.agora = as(9);
  await lancar(COLETA, aMao('jilo'));
  const [linha, ...outras] = (await certo(chamar('admin', 'get', '/coleta'))).linhas;
  expect([linha.nome, outras.length]).toEqual(['jilo', 0]);
  const { nome } = linha.lancamentos.find(({ id }) => id === primeiro);
  expect(nome).toBe('Jiló');
  expect(erroDe(await tentar(COLETA, primeiro, { ...aMao(nome), quantidade: 10 }))[1]).toBe('NADA_MUDOU');
  expect(await corrigir(COLETA, primeiro, { ...aMao(nome), quantidade: 12 })).toMatchObject({ nome: 'Jiló', quantidade: 12 });
});
