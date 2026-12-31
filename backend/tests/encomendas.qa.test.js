// 1.10d, além de `encomendas.test.js`: o que falta chegar contra uma conta à parte, em sorteios e com tudo ao mesmo tempo, dois admins juntos,
// o que o funcionário e o cliente conseguem descobrir, e a v013 sobre um banco com coletas.
const { randomUUID } = require('crypto');
const env = require('../src/config/env');
const { createClient } = require('../src/config/database');
const { migrar } = require('../src/config/migrar');
const { MIGRATIONS } = require('../src/config/migrations');
const { escrever, lerComo } = require('../src/config/transacao');
const { DESFAZER_V013, criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, ligar, semIds } = require('./loginApoio');

// Segunda, 28/12/2026, 07:00 em São Paulo.
const INICIO = Date.parse('2026-12-28T10:00:00Z');
const relogio = { agora: INICIO };
let banco, sistema;
const pessoas = {}, ids = {}, unidades = {}, vinculos = {}, fornecedores = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  ids.admin = (await sql('select id from perfis'))[0].id;
  const EQUIPE = [['ana', FUNCIONARIO], ['caio', { nome: 'Caio', telefone: '10900000003', papel: 'funcionario' }], ['tia', { nome: 'Tia', telefone: '10900000004', papel: 'admin' }]];
  for (const [quem, dados] of EQUIPE) {
    pessoas[quem] = await sistema.dentro(dados);
    ids[quem] = await sistema.idDe(dados.telefone);
  }
  const bia = await sistema.comoCliente('Bia', '10900000011');
  pessoas.cliente = await sistema.dentro(bia);
  ids.cliente = await sistema.idDe('10900000011');
  for (const { id, nome } of await sql('select id, nome from unidades')) unidades[nome] = id;
  for (const [nome, quais] of [['Tomate', ['Caixa', 'Kg']], ['Couve', ['Molho']]]) {
    const [{ id }] = await sql('insert into produtos (nome) values ($1) returning id', [nome]);
    for (const unidade of quais) vinculos[`${nome} ${unidade}`] = (await sql('insert into produto_unidades (produto_id, unidade_id) values ($1, $2) returning id', [id, unidades[unidade]]))[0].id;
  }
  for (const nome of ['João', 'Maria']) fornecedores[nome] = (await sql("insert into fornecedores (nome, telefone, documento) values ($1, '10988887777', '529.982.247-25') returning id", [nome]))[0].id;
  // Um pedido com tudo, para Somar por produto sempre ter as linhas.
  await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Rua 1')", [bia.clienteId]);
  await sql("insert into notas (cliente_id, endereco_id, data_entrega) select cliente_id, id, '2026-12-29' from enderecos");
  await sql('insert into pedidos (nota_id, criado_por) select id, $1 from notas', [ids.admin]);
  await sql("insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue) select p.id, v.id, 'x', 'x', 1, 1 from pedidos p, produto_unidades v");
  await sql("insert into pedido_itens (pedido_id, nome_digitado, unidade_digitada_id, nome, unidade, qtd_pedida, qtd_entregue) select id, 'jiló', $1, 'jiló', 'Kg', 1, 1 from pedidos", [unidades.Kg]);
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
// Erro 500 e impasse (40P01) passam por `console.error`: nenhum teste pode terminar com um.
let erros;
beforeEach(async () => {
  relogio.agora = INICIO;
  erros = jest.spyOn(console, 'error').mockImplementation(() => {});
  await sql('truncate coletas, encomendas cascade; update fornecedores set ativo = true');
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
const sortear = (lista) => lista[Math.floor(Math.random() * lista.length)];
const inteiro = (de, ate) => de + Math.floor(Math.random() * (ate - de + 1));
// Começam em ordem sorteada, e as respostas voltam na ordem de `fazeres`.
const juntos = async (fazeres) => {
  const res = [];
  await Promise.all(embaralhar(fazeres.map((fazer, i) => async () => void (res[i] = await fazer()))).map((f) => f()));
  return res;
};
const embaralhar = (lista) => lista.map((v) => [Math.random(), v]).sort(([a], [b]) => a - b).map(([, v]) => v);

// Os produtos do sorteio. `chave` é o que casa. O catálogo e o escrito nunca se misturam, nem com o mesmo nome e unidade.
const PRODUTOS = [
  { chave: 'Tomate Caixa', corpo: () => ({ produtoUnidadeId: vinculos['Tomate Caixa'] }) },
  { chave: 'Tomate Kg', kg: true, corpo: () => ({ produtoUnidadeId: vinculos['Tomate Kg'] }) },
  { chave: 'escrito tomate Kg', kg: true, corpo: () => ({ nome: sortear(['Tomate', 'tomate', ' TOMATE ']), unidadeId: unidades.Kg }) },
  { chave: 'escrito jilo Kg', kg: true, corpo: () => ({ nome: sortear(['Jiló', 'jilo', 'JILÓ', ' jiló ']), unidadeId: unidades.Kg }) },
];
const novaEncomenda = (dados) => ({ id: randomUUID(), fornecedorId: fornecedores.João, quantidade: 10, produtoUnidadeId: vinculos['Tomate Caixa'], ...dados });
const pedirEncomenda = (dados, quem = 'admin') => chamar(quem, 'post', '/encomendas', novaEncomenda(dados));
const encomendar = async (dados) => (await certo(pedirEncomenda(dados), 201)).encomenda.id;
const novoLancamento = (quem, dados) => ({ id: randomUUID(), pessoaId: ids[quem], fornecedorId: fornecedores.João, quantidade: 10, haSegundos: 0, produtoUnidadeId: vinculos['Tomate Caixa'], ...dados });
const enviar = (dados, quem = 'ana') => chamar(quem, 'post', '/coleta/lancamentos', novoLancamento(quem, dados));
const anular = (id, quem = 'admin', dados = {}) => chamar(quem, 'post', `/coleta/lancamentos/${id}/anular`, { motivo: 'Quantidade errada', ...dados });
const cancelar = (id, quem = 'admin', motivo = 'Não vai chegar') => chamar(quem, 'post', `/encomendas/${id}/cancelar`, { motivo });
const porPreco = (id, dados, quem = 'admin') => chamar(quem, 'post', `/encomendas/${id}/preco`, dados);
const ver = async (id) => (await certo(chamar('admin', 'get', `/encomendas/${id}`))).encomenda;

// A conta à parte: décimo por décimo, em caixinhas. Cada uma guarda de que lançamento veio, sem copiar o cálculo do sistema.
function criarConta() {
  const encomendas = [], coletas = [];
  const emOrdem = (lista) => [...lista].sort((a, b) => a.quando - b.quando || (a.id < b.id ? -1 : 1));
  function encaixar(coleta) {
    const doMesmo = emOrdem(encomendas).filter((e) => e.chave === coleta.chave && e.quando <= coleta.quando && (e.canceladaEm === null || e.canceladaEm > coleta.quando));
    while (coleta.livres > 0) {
      const alvo = doMesmo.find((e) => e.caixinhas.includes(null));
      if (!alvo) return;
      alvo.caixinhas[alvo.caixinhas.indexOf(null)] = coleta.id;
      coleta.livres -= 1;
    }
  }
  const chegou = (e) => e.caixinhas.filter(Boolean).length;
  return {
    encomendas, coletas, chegou,
    encomendar: (id, chave, decimos, quando) => encomendas.push({ id, chave, quando, canceladaEm: null, caixinhas: Array(decimos).fill(null) }),
    lancar(id, chave, decimos, quando) {
      const coleta = { id, chave, quando, livres: decimos, anulada: false };
      coletas.push(coleta);
      encaixar(coleta);
    },
    anular(id) {
      const coleta = coletas.find((c) => c.id === id);
      if (coleta.anulada) return;
      coleta.anulada = true;
      for (const { caixinhas } of encomendas) caixinhas.forEach((de, i) => de === id && (caixinhas[i] = null));
      for (const outra of emOrdem(coletas)) if (outra.chave === coleta.chave && !outra.anulada) encaixar(outra);
    },
    falta: (e) => (e.canceladaEm === null ? e.caixinhas.length - chegou(e) : 0),
  };
}
const decimos = (q) => Math.round(Number(q) * 10);

// O que está no banco, somado aqui, e o que cada tela recebe, contra a conta.
async function conferirConta(conta, onde) {
  const linhas = await sql('select x.encomenda_id as e, x.coleta_id as k, x.quantidade from encomenda_coletas x join coletas k on k.id = x.coleta_id where k.anulado_em is null');
  const doBanco = Object.fromEntries(linhas.map(({ e, k, quantidade }) => [`${e} ${k}`, decimos(quantidade)]));
  const daConta = {};
  for (const e of conta.encomendas) for (const de of e.caixinhas) if (de) daConta[`${e.id} ${de}`] = (daConta[`${e.id} ${de}`] ?? 0) + 1;
  expect([onde, doBanco]).toEqual([onde, daConta]);
}
async function conferirTelas(conta) {
  const listas = await Promise.all(['abertas', 'encerradas'].map((s) => certo(chamar('admin', 'get', `/encomendas?situacao=${s}`))));
  const vistas = Object.fromEntries(listas.flatMap((l) => l.encomendas).map((e) => [e.id, [decimos(e.chegou), decimos(e.aChegar), e.situacao]]));
  const situacao = (e) => (conta.chegou(e) === e.caixinhas.length ? 'completa' : e.canceladaEm === null ? 'a_chegar' : 'cancelada');
  expect(vistas).toEqual(Object.fromEntries(conta.encomendas.map((e) => [e.id, [conta.chegou(e), conta.falta(e), situacao(e)]])));
  const somar = (chaveDe) => {
    const soma = {};
    for (const e of conta.encomendas) if (conta.falta(e) > 0) soma[chaveDe(e.chave)] = (soma[chaveDe(e.chave)] ?? 0) + conta.falta(e);
    return soma;
  };
  const semAcento = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  // Quem coleta: por fornecedor. O nome não diz se é do catálogo, então os dois tomates em Kg se juntam aqui.
  const juntar = (chave) => semAcento(chave.replace('escrito ', ''));
  const { aBuscar } = await certo(chamar('ana', 'get', '/coleta'));
  const buscar = {};
  for (const b of aBuscar) buscar[juntar(`${b.fornecedor} ${b.nome.trim()} ${b.unidade}`)] = (buscar[juntar(`${b.fornecedor} ${b.nome.trim()} ${b.unidade}`)] ?? 0) + decimos(b.falta);
  expect(buscar).toEqual(somar(juntar));
  // Somar por produto: de todos os fornecedores. O pedido tem o catálogo todo e o "jiló" escrito.
  const { linhas } = await certo(chamar('admin', 'get', '/painel/pedidos/por-produto'));
  const porProduto = somar((chave) => chave.replace(/^\S+ /, ''));
  for (const [chave, { tipo, id }] of [['Tomate Caixa', { tipo: 'produto', id: vinculos['Tomate Caixa'] }], ['Tomate Kg', { tipo: 'produto', id: vinculos['Tomate Kg'] }], ['escrito jilo Kg', { tipo: 'escrito' }]]) {
    const linha = linhas.find((l) => l.tipo === tipo && (!id || l.id === id));
    expect([chave, decimos(linha.aChegar)]).toEqual([chave, porProduto[chave] ?? 0]);
  }
}

test('60 sorteios de 25 passos: encomendar, lançar atrasado ou na hora, anular, cancelar e reenviar dão sempre a conta feita à parte', async () => {
  const feitos = {};
  for (let sorteio = 0; sorteio < 60; sorteio += 1) {
    await sql('truncate coletas, encomendas cascade');
    relogio.agora = INICIO + 3 * 3_600_000;
    const conta = criarConta();
    const corpos = new Map();
    const passos = [];
    const qual = () => {
      // Um sim, um não, tudo do mesmo produto e fornecedor: é onde várias sobras disputam a mesma encomenda.
      const [fornecedor, produto] = sorteio % 2 ? [sortear(['João', 'João', 'Maria']), sortear(PRODUTOS.slice(0, 2 + (sorteio % 3)))] : ['João', PRODUTOS[(sorteio / 2) % 4]];
      const d = produto.kg ? inteiro(1, 60) : inteiro(1, 6) * 10;
      return { chave: `${fornecedor} ${produto.chave}`, d, corpo: { produtoUnidadeId: undefined, ...produto.corpo(), fornecedorId: fornecedores[fornecedor], quantidade: d / 10 } };
    };
    for (let passo = 0; passo < 25; passo += 1) {
      // Às vezes no mesmo instante do passo anterior.
      relogio.agora += sortear([0, 1, 60, 600]) * 1000;
      const acao = sortear(['encomendar', 'encomendar', 'lancar', 'lancar', 'lancar', 'anular', 'anular', 'cancelar', 'reenviar', 'preco']);
      const [umaColeta, umaEncomenda] = [sortear(conta.coletas), sortear(conta.encomendas)];
      if (acao === 'encomendar') {
        const { chave, d, corpo } = qual();
        const id = await encomendar(corpo);
        conta.encomendar(id, chave, d, relogio.agora);
      } else if (acao === 'lancar') {
        const { chave, d, corpo } = qual();
        const [quem, haSegundos] = [sortear(['ana', 'caio', 'admin']), sortear([0, 0, 1, 60, inteiro(0, 7200)])];
        const inteiroDoCorpo = novoLancamento(quem, { ...corpo, haSegundos });
        const { lancamento: { id } } = await certo(chamar(quem, 'post', '/coleta/lancamentos', inteiroDoCorpo), 201);
        corpos.set(id, [quem, inteiroDoCorpo]);
        conta.lancar(id, chave, d, relogio.agora - haSegundos * 1000);
      } else if (acao === 'anular' && umaColeta) {
        await certo(anular(umaColeta.id, sortear(['admin', 'tia'])));
        conta.anular(umaColeta.id);
      } else if (acao === 'cancelar' && umaEncomenda) {
        const res = await cancelar(umaEncomenda.id);
        const completa = umaEncomenda.canceladaEm === null && conta.falta(umaEncomenda) === 0;
        expect(codigo(res)).toBe(completa ? 'ENCOMENDA_COMPLETA' : 'ok');
        if (!completa) umaEncomenda.canceladaEm ??= relogio.agora;
      } else if (acao === 'reenviar' && umaColeta) {
        const [quem, corpo] = corpos.get(umaColeta.id);
        // Também com outro corpo: vale o gravado.
        await certo(chamar(quem, 'post', '/coleta/lancamentos', sortear([corpo, { ...corpo, quantidade: 5, haSegundos: 0 }])));
      } else if (acao === 'preco' && umaEncomenda) {
        const { status } = await porPreco(umaEncomenda.id, { precoCentavos: inteiro(0, 9999) });
        expect([200, 409]).toContain(status);
      } else continue;
      feitos[acao] = (feitos[acao] ?? 0) + 1;
      passos.push(acao);
      await conferirConta(conta, `sorteio ${sorteio}: ${passos.join(', ')}`);
    }
    await conferirTelas(conta);
  }
  for (const acao of ['encomendar', 'lancar', 'anular', 'cancelar', 'reenviar', 'preco']) expect(feitos[acao]).toBeGreaterThan(40);
}, 180_000);

// O que vale para qualquer ordem em que as operações juntas tenham entrado. Conferido aqui, e não em SQL.
async function conferirSemOrdem(onde) {
  const encomendas = await sql('select *, chave_do_nome(nome) as chave from encomendas');
  const coletas = await sql('select *, chave_do_nome(nome) as chave from coletas where anulado_em is null');
  const linhas = await sql('select x.* from encomenda_coletas x join coletas k on k.id = x.coleta_id where k.anulado_em is null');
  const mil = (q) => Math.round(Number(q) * 1000);
  const livre = (dono, coluna) => mil(dono.quantidade) - linhas.filter((x) => x[coluna] === dono.id).reduce((soma, x) => soma + mil(x.quantidade), 0);
  const serve = (e, k) =>
    e.fornecedor_id === k.fornecedor_id && e.produto_unidade_id === k.produto_unidade_id && e.unidade_digitada_id === k.unidade_digitada_id && (e.produto_unidade_id !== null || e.chave === k.chave) &&
    e.encomendado_em <= k.lancado_em && (e.cancelado_em === null || e.cancelado_em > k.lancado_em);
  const problemas = [];
  for (const e of encomendas) if (livre(e, 'encomenda_id') < 0) problemas.push(`encomenda ${e.id} abatida a mais`);
  for (const k of coletas) if (livre(k, 'coleta_id') < 0) problemas.push(`lançamento ${k.id} abateu mais do que tem`);
  for (const x of linhas) if (!serve(encomendas.find((e) => e.id === x.encomenda_id), coletas.find((k) => k.id === x.coleta_id))) problemas.push(`abateu a errada: ${x.id}`);
  // A menos: um lançamento com sobra e uma encomenda dele que ainda espera.
  for (const k of coletas) {
    if (livre(k, 'coleta_id') === 0) continue;
    for (const e of encomendas) if (serve(e, k) && livre(e, 'encomenda_id') > 0) problemas.push(`${k.id} tem sobra e ${e.id} ainda espera`);
  }
  expect([onde, problemas]).toEqual([onde, []]);
}

test('tudo ao mesmo tempo, em 80 lotes sorteados: nunca a mais, duas vezes, na errada nem a menos, e nenhum impasse', async () => {
  const quantas = { lancar: 0, anular: 0, cancelar: 0 };
  for (let sorteio = 0; sorteio < 20; sorteio += 1) {
    await sql('truncate coletas, encomendas cascade');
    relogio.agora = INICIO + 3 * 3_600_000;
    const encomendas = [], enviados = [];
    const corpoDe = () => {
      const produto = sortear(PRODUTOS.slice(0, 1 + (sorteio % 3)));
      return { produtoUnidadeId: undefined, ...produto.corpo(), fornecedorId: fornecedores[sortear(['João', 'João', 'Maria'])], quantidade: produto.kg ? inteiro(1, 9000) / 1000 : inteiro(1, 9) };
    };
    for (let i = 0; i < 6; i += 1) encomendas.push(await encomendar(corpoDe()));
    for (let lote = 0; lote < 4; lote += 1) {
      relogio.agora += 10_000;
      // Um segundo antes: a encomenda do mesmo lote é sempre de depois, e não depende de qual entrou primeiro.
      const novos = Array.from({ length: 8 }, () => {
        const quem = sortear(['ana', 'caio', 'tia']);
        return [quem, novoLancamento(quem, { ...corpoDe(), haSegundos: sortear([1, 1, 2, inteiro(1, 40)]) })];
      });
      const lancar = ([quem, corpo]) => () => chamar(quem, 'post', '/coleta/lancamentos', corpo);
      const daVez = novaEncomenda(corpoDe());
      const antigos = embaralhar(enviados).slice(0, 5);
      const operacoes = [
        ...novos.map(lancar), ...novos.slice(0, 3).map(lancar), ...antigos.slice(0, 2).map(lancar),
        ...antigos.map(([, { id }]) => () => anular(id, sortear(['admin', 'tia']))), ...antigos.slice(0, 2).map(([, { id }]) => () => anular(id)),
        ...embaralhar(encomendas).slice(0, 2).flatMap((id) => [() => cancelar(id), () => cancelar(id, 'tia')]),
        () => chamar('admin', 'post', '/encomendas', daVez), () => chamar('admin', 'post', '/encomendas', daVez),
        () => porPreco(sortear(encomendas), { precoCentavos: 100 }),
      ];
      const res = await Promise.all(embaralhar(operacoes).map((fazer) => fazer()));
      expect(res.filter(({ status }) => ![200, 201, 409].includes(status)).map(codigo)).toEqual([]);
      enviados.push(...novos);
      encomendas.push(daVez.id);
      quantas.lancar += 13;
      quantas.anular += antigos.length;
      quantas.cancelar += 4;
      await conferirSemOrdem(`sorteio ${sorteio}, lote ${lote}`);
    }
    expect((await sql('select count(*)::int as n from coletas'))[0].n).toBe(32);
    expect((await sql('select count(*)::int as n from encomendas'))[0].n).toBe(10);
  }
  expect(quantas.anular).toBeGreaterThan(200);
}, 180_000);

test('o lançamento que acaba de ser anulado e o reenvio dele, junto com outro que sobra: a encomenda termina com o que vale', async () => {
  for (let vez = 0; vez < 40; vez += 1) {
    await sql('truncate coletas, encomendas cascade');
    relogio.agora += 1000;
    const id = await encomendar();
    relogio.agora += 1000;
    const corpo = novoLancamento('ana', {});
    await certo(chamar('ana', 'post', '/coleta/lancamentos', corpo), 201);
    const res = await Promise.all(embaralhar([() => chamar('ana', 'post', '/coleta/lancamentos', corpo), () => anular(corpo.id, 'ana'), () => anular(corpo.id), () => enviar({ quantidade: 7 }, 'caio')]).map((f) => f()));
    expect(res.map(codigo)).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(await ver(id)).toMatchObject({ chegou: 7, aChegar: 3 });
  }
}, 60_000);

test('P1 com atraso: a sobra que passa respeita a hora da encomenda e a do cancelamento, e não a da anulação', async () => {
  const as = (h) => INICIO + (h - 7) * 3_600_000;
  const feitoAs = async (h, quantidade, quem) => (await certo(enviar({ quantidade, haSegundos: (relogio.agora - as(h)) / 1000 }, quem), 201)).lancamento.id;
  relogio.agora = as(7);
  const cancelada = await encomendar({ quantidade: 5 });
  relogio.agora = as(9);
  await certo(cancelar(cancelada));
  relogio.agora = as(10);
  const aberta = await encomendar({ quantidade: 8 });
  relogio.agora = as(12);
  const primeiro = await feitoAs(8, 5);
  const depoisDoCancelamento = await feitoAs(9.5, 5, 'caio');
  const antesDoCancelamento = await feitoAs(8.5, 4, 'caio');
  const daAberta = await feitoAs(11, 8);
  const sobra = await feitoAs(11.5, 6, 'caio');
  expect([await ver(cancelada), await ver(aberta)]).toMatchObject([{ chegou: 5, aChegar: 0, situacao: 'completa' }, { chegou: 8, aChegar: 0 }]);
  await certo(anular(primeiro));
  await certo(anular(daAberta));
  const valem = async (id) => (await ver(id)).chegadas.filter((c) => c.motivoAnulacao === null).map((c) => [c.lancamentoId, c.quantidade]);
  expect(await valem(cancelada)).toEqual([[antesDoCancelamento, 4]]);
  expect(await ver(cancelada)).toMatchObject({ situacao: 'cancelada', aChegar: 0 });
  expect(await valem(aberta)).toEqual([[sobra, 6]]);
  expect(await ver(aberta)).toMatchObject({ situacao: 'a_chegar', aChegar: 2 });
  expect(await sql('select 1 from encomenda_coletas where coleta_id = $1', [depoisDoCancelamento])).toEqual([]);
});

describe('dois admins ao mesmo tempo', () => {
  test('o primeiro preço: um vale e o outro é recusado; o mesmo preço vale para os dois, com uma linha só', async () => {
    for (let vez = 0; vez < 15; vez += 1) {
      const [um, dois] = [await encomendar(), await encomendar()];
      const diferentes = await Promise.all([porPreco(um, { precoCentavos: 4000 }), porPreco(um, { precoCentavos: 4100 }, 'tia')]);
      expect(diferentes.map(codigo).sort()).toEqual(['PRECO_JA_MUDOU', 'ok']);
      expect((await ver(um)).precoCentavos).toBe(codigo(diferentes[0]) === 'ok' ? 4000 : 4100);
      const iguais = await Promise.all([porPreco(dois, { precoCentavos: 0 }), porPreco(dois, { precoCentavos: 0 }, 'tia'), porPreco(dois, { precoCentavos: 0 })]);
      expect(iguais.map(codigo)).toEqual(['ok', 'ok', 'ok']);
      expect(await sql('select trocado_em from encomenda_precos where encomenda_id = $1', [dois])).toEqual([{ trocado_em: null }]);
    }
  });

  test('cancelar junto: vale o primeiro motivo, e os dois recebem o mesmo; preço junto com o cancelamento nunca fica pela metade', async () => {
    for (let vez = 0; vez < 15; vez += 1) {
      const id = await encomendar({ precoCentavos: 3800 });
      const [a, b, c] = await juntos([() => cancelar(id, 'admin', 'Um'), () => cancelar(id, 'tia', 'Dois'), () => porPreco(id, { precoCentavos: 5000, vistoCentavos: 3800 })]);
      expect([codigo(a), codigo(b)]).toEqual(['ok', 'ok']);
      expect(a.body.data.encomenda.cancelamento).toEqual(b.body.data.encomenda.cancelamento);
      const { cancelamento, precoCentavos, precosAnteriores } = await ver(id);
      expect([['Tio', 'Um'], ['Tia', 'Dois']]).toContainEqual([cancelamento.por, cancelamento.motivo]);
      expect(['ok', 'ENCOMENDA_CANCELADA']).toContain(codigo(c));
      expect([precoCentavos, precosAnteriores.length]).toEqual(codigo(c) === 'ok' ? [5000, 1] : [3800, 0]);
    }
  });

  test('o mesmo `id` dos dois, várias vezes: uma encomenda, com o preço de quem gravou, e o outro recebe `ID_JA_USADO` sem saber de quem é', async () => {
    for (let vez = 0; vez < 10; vez += 1) {
      const id = randomUUID();
      const envios = embaralhar(['admin', 'admin', 'admin', 'tia', 'tia', 'tia']);
      const res = await Promise.all(envios.map((quem) => pedirEncomenda({ id, precoCentavos: quem === 'admin' ? 1000 : 2000, quantidade: quem === 'admin' ? 1 : 2 }, quem)));
      const gravada = await ver(id);
      const dono = gravada.encomendadoPor === 'Tio' ? 'admin' : 'tia';
      expect([gravada.quantidade, gravada.precoCentavos]).toEqual(dono === 'admin' ? [1, 1000] : [2, 2000]);
      expect(res.map(codigo)).toEqual(envios.map((quem) => (quem === dono ? 'ok' : 'ID_JA_USADO')));
      expect(res.filter(({ status }) => status === 201)).toHaveLength(1);
      expect(await sql('select 1 from encomenda_precos where encomenda_id = $1', [id])).toHaveLength(1);
      for (const { status, text } of res) if (status === 409) expect(semIds(text)).not.toMatch(/Tio|Tia|Tomate|João|\d{4}/);
    }
  });

  test('corpo errado é 400, e nunca 500', async () => {
    const id = await encomendar();
    const recusas = [
      pedirEncomenda({ precoCentavos: null }), pedirEncomenda({ precoCentavos: 10.5 }), pedirEncomenda({ precoCentavos: '38' }), pedirEncomenda({ quantidade: '10' }), pedirEncomenda({ quantidade: 100000 }),
      pedirEncomenda({ quantidade: 0.0001 }), pedirEncomenda({ encomendadoEm: '2020-01-01' }), pedirEncomenda({ produtoUnidadeId: undefined, nome: 'a'.repeat(81), unidadeId: unidades.Kg }),
      pedirEncomenda({ produtoUnidadeId: undefined, nome: 'ab\u0000c', unidadeId: unidades.Kg }), porPreco(id, {}), porPreco(id, { precoCentavos: 1, vistoCentavos: null }), porPreco(id, { precoCentavos: -1 }),
      cancelar(id, 'admin', 'a'.repeat(201)), cancelar(id, 'admin', '\u0000'), chamar('admin', 'get', '/encomendas?situacao=abertas&situacao=encerradas'), chamar('admin', 'get', '/encomendas?data=x'),
    ];
    expect((await Promise.all(recusas)).map(({ status }) => status)).toEqual(Array(recusas.length).fill(400));
    expect(await sql('select 1 from encomendas')).toHaveLength(1);
  });
});

describe('o que quem não é admin consegue descobrir', () => {
  // Tudo que a pessoa alcança, certo e errado: status, corpo e tamanho.
  async function tudoDe(quem, idDaEncomenda) {
    const lancado = novoLancamento('ana', { quantidade: 1 });
    const pedidos = [
      ['get', '/coleta'], ['get', '/coleta/opcoes'], ['get', '/coleta?data=2026-12-27'], ['get', '/painel'], ['get', '/painel/pedidos/por-produto'], ['get', '/painel/pedidos'], ['get', '/fornecedores'], ['get', '/precos'],
      ['get', '/encomendas'], ['get', '/ENCOMENDAS/'], ['get', '/encomendas?situacao=encerradas'], ['get', '/encomendas?situacao=x'], ['get', `/encomendas/${idDaEncomenda}`], ['get', `/encomendas/${idDaEncomenda}/preco`],
      ['post', '/encomendas', novaEncomenda({ id: idDaEncomenda })], ['post', '/encomendas', { x: 1 }], ['post', `/encomendas/${idDaEncomenda}/preco`, { precoCentavos: 1 }], ['post', `/encomendas/${idDaEncomenda}/cancelar`, { motivo: 'x' }],
      ['put', `/encomendas/${idDaEncomenda}`, {}], ['patch', `/encomendas/${idDaEncomenda}`, {}], ['delete', `/encomendas/${idDaEncomenda}`],
      ['post', '/coleta/lancamentos', { ...lancado, quantidade: 1.5 }], ['post', '/coleta/lancamentos', { ...lancado, id: idDaEncomenda, fornecedorId: 'x' }], ['post', `/coleta/lancamentos/${idDaEncomenda}/anular`, { motivo: 'x' }],
      ['post', '/coleta/lancamentos', lancado], ['post', '/coleta/lancamentos', lancado], ['post', `/coleta/lancamentos/${lancado.id}/anular`, { motivo: 'x' }],
    ];
    const respostas = [];
    for (const [metodo, url, corpo] of pedidos) {
      const { status, text, headers } = await chamar(quem, metodo, url, corpo);
      respostas.push(`${metodo} ${semIds(url)} ${status} ${headers['content-length']} ${semIds(text)}`);
    }
    return respostas;
  }

  test('sem preço, com preço, com o preço trocado e com outro autor: cada rota responde exatamente o mesmo, ao funcionário e ao cliente', async () => {
    for (const quem of ['ana', 'cliente']) {
      const vistos = [];
      for (const preparar of [
        () => encomendar(),
        () => encomendar({ precoCentavos: 98765 }),
        async () => {
          const id = await encomendar({ precoCentavos: 1 });
          await certo(porPreco(id, { precoCentavos: 98765, vistoCentavos: 1 }));
          return id;
        },
        async () => (await certo(pedirEncomenda({ precoCentavos: 0 }, 'tia'), 201)).encomenda.id,
      ]) {
        relogio.agora = INICIO;
        await sql('truncate coletas, encomendas cascade');
        vistos.push(await tudoDe(quem, await preparar()));
      }
      for (const outros of vistos.slice(1)) expect(outros).toEqual(vistos[0]);
      const nasEncomendas = vistos[0].filter((r) => /^\w+ \/encomendas|ENCOMENDAS/.test(r));
      // Existir ou não, certo ou errado: a mesma recusa. O método que a API não tem é 404 para todos.
      expect(new Set(nasEncomendas.filter((r) => !/^(put|patch|delete) |\/preco 404/.test(r) && !/^get \S+\/preco/.test(r)).map((r) => r.replace(/^\w+ \S+ /, ''))).size).toBe(1);
      for (const r of nasEncomendas) expect(r).toMatch(/ (403|404) \d+ /);
      expect(vistos[0].join('\n').replace(/^\w+ \S+/gm, '')).not.toMatch(/preco|centavos|encomenda|987|R\$|Tio|Tia/i);
    }
  });

  test('cancelar e completar também não deixam rastro: a coleta volta a ser a de quem nunca teve encomenda', async () => {
    const semNada = (await chamar('ana', 'get', '/coleta')).text;
    const id = await encomendar({ precoCentavos: 98765 });
    expect((await chamar('ana', 'get', '/coleta')).text).not.toBe(semNada);
    await certo(cancelar(id, 'admin', 'Preço alto demais'));
    expect((await chamar('ana', 'get', '/coleta')).text).toBe(semNada);
  });

  test('direto no banco: nem as linhas, nem a contagem, nem as estatísticas, nem escrever; a função não serve ao cliente, ao desativado nem a ninguém', async () => {
    for (let i = 0; i < 20; i += 1) await encomendar({ precoCentavos: 98765 });
    await certo(enviar({ quantidade: 3 }), 201);
    await sql('analyze encomendas, encomenda_coletas, encomenda_precos');
    pessoas.davi = await sistema.dentro({ nome: 'Davi', telefone: '10900000009', papel: 'funcionario' });
    ids.davi = await sistema.idDe('10900000009');
    await sql("update perfis set ativo = false where nome = 'Davi'");
    const ler = (id, texto) => lerComo(banco.pool, id, async (db) => (await db.query(texto)).rows);
    const TABELAS = ['encomendas', 'encomenda_coletas', 'encomenda_precos'];
    const consultas = [
      ...TABELAS.map((t) => `select * from ${t}`),
      ...TABELAS.map((t) => `select * from pg_stats where tablename = '${t}'`),
      'select k.id from coletas k join encomenda_coletas x on x.coleta_id = k.id',
      'select p.preco_unitario from encomenda_precos p join encomendas e on e.id = p.encomenda_id',
    ];
    for (const quem of ['ana', 'cliente', 'davi']) {
      for (const texto of consultas) expect([quem, texto, await ler(ids[quem], texto)]).toEqual([quem, texto, []]);
      for (const t of TABELAS) expect(await ler(ids[quem], `select count(*)::int as n from ${t}`)).toEqual([{ n: 0 }]);
    }
    const FUNCAO = 'select * from encomendas_a_buscar()';
    for (const id of [ids.cliente, ids.davi, randomUUID()]) expect(await ler(id, FUNCAO)).toEqual([]);
    const [linha, ...mais] = await ler(ids.ana, FUNCAO);
    expect([Object.keys(linha), linha.falta, mais.length]).toEqual([['fornecedor', 'produto_unidade_id', 'unidade_digitada_id', 'nome', 'unidade', 'conteudo', 'falta'], '197.000', 0]);
    // O admin lê, para o teste não passar com as tabelas vazias.
    expect(await ler(ids.admin, 'select 1 from encomenda_precos')).toHaveLength(20);

    const comoLeitura = (id, texto) =>
      escrever(banco.pool, async (db) => {
        await db.query('set local role app_leitura');
        await db.query("select set_config('app.usuario_id', $1, true)", [id]);
        await db.query(texto);
      });
    for (const quem of ['ana', 'cliente', 'admin']) {
      for (const t of TABELAS) {
        for (const texto of [`delete from ${t}`, `update ${t} set id = id`, `insert into ${t} (id) values (gen_random_uuid())`, `truncate ${t} cascade`, `select * from ${t} for update`]) {
          await expect(comoLeitura(ids[quem], texto)).rejects.toMatchObject({ code: '42501' });
        }
      }
    }
  });
});

test('v013 que falha no meio não deixa nada para trás; depois ela entra, as coletas de antes não abatem, e anulá-las funciona', async () => {
  const antigo = await criarBanco();
  const client = createClient({ ...env.db, database: antigo.nome });
  let outro;
  try {
    await client.connect();
    const la = async (texto, valores) => (await client.query(texto, valores)).rows;
    // Antes de voltar o banco: o login de hoje precisa das colunas de hoje.
    outro = await ligar(antigo, relogio);
    const admin = await outro.admin();
    await la(`${DESFAZER_V013} delete from migracoes where versao >= 13`);
    await la(`
      insert into fornecedores (nome) values ('João'), ('Maria');
      insert into produtos (nome) values ('Tomate');
      insert into produto_unidades (produto_id, unidade_id) select p.id, u.id from produtos p, unidades u where u.nome in ('Caixa', 'Kg')`);
    // Lançadas, anuladas, escritas e a marcação antiga, sem fornecedor.
    await la(
      `insert into coletas (produto_unidade_id, unidade_digitada_id, nome, unidade, quantidade, fornecedor_id, lancado_por, lancado_em, data_entrega, anulado_por, anulado_em, motivo_anulacao)
       select case when g % 3 > 0 then v.id end, case when g % 3 = 0 then v.unidade_id end, 'Tomate', 'Caixa', 1 + g % 7, case when g % 11 > 0 or g % 3 = 0 then f.id end, p.id, $1::timestamptz - g * interval '1 minute',
              case when g % 11 = 0 and g % 3 > 0 then '2026-12-28'::date end, case when g % 5 = 0 then p.id end, case when g % 5 = 0 then $1::timestamptz end, case when g % 5 = 0 then 'x' end
       from generate_series(1, 500) g, perfis p, fornecedores f, produto_unidades v join unidades u on u.id = v.unidade_id where u.nome = 'Caixa' and f.nome = 'João'`,
      [new Date(INICIO)]
    );
    const coletas = () => la('select * from coletas order by id');
    const antes = await coletas();
    expect(antes).toHaveLength(500);

    await la('create table encomenda_precos (x int)');
    await expect(migrar(client, MIGRATIONS.slice(0, 13))).rejects.toThrow();
    expect(await la("select to_regclass('encomendas') as a, to_regclass('encomenda_coletas') as b, (select max(versao) from migracoes) as versao")).toEqual([{ a: null, b: null, versao: 12 }]);
    await la('drop table encomenda_precos');
    expect((await migrar(client, MIGRATIONS.slice(0, 13))).aplicadas).toEqual([13]);
    expect(await coletas()).toEqual(antes);
    // As rotas são as de hoje.
    await migrar(client);

    const [{ v }] = await la("select v.id as v from produto_unidades v join unidades u on u.id = v.unidade_id where u.nome = 'Caixa'");
    const [{ f }] = await la("select id as f from fornecedores where nome = 'João'");
    const criada = await certo(admin.chamar('post', '/encomendas', { id: randomUUID(), fornecedorId: f, produtoUnidadeId: v, quantidade: 10 }), 201);
    expect(criada.encomenda.aChegar).toBe(10);
    for (const { id } of [antes.find((k) => k.fornecedor_id && k.produto_unidade_id && !k.anulado_em), antes.find((k) => !k.fornecedor_id && !k.anulado_em), antes.find((k) => k.anulado_em)]) {
      await certo(admin.chamar('post', `/coleta/lancamentos/${id}/anular`, { motivo: 'Produto errado' }));
    }
    expect(await la('select 1 from encomenda_coletas')).toEqual([]);
    expect((await certo(admin.chamar('get', '/encomendas'))).encomendas).toMatchObject([{ chegou: 0, aChegar: 10 }]);
  } finally {
    await client.end();
    await outro?.desligar();
    await antigo.apagar();
  }
}, 60_000);
