// O catálogo do cliente pela API, com banco de verdade: o que aparece, em que ordem e com qual preço.
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');

let banco;
let sistema;
let admin;
let adminId;
const relogio = { agora: Date.now() };
const pessoas = {};
const lojas = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  admin = await sistema.admin();
  adminId = (await sql('select id from perfis'))[0].id;
  for (const [nome, telefone] of [['A', '10900000011'], ['B', '10900000012']]) {
    const dados = await sistema.comoCliente(nome, telefone);
    lojas[nome] = dados.clienteId;
    pessoas[nome] = await sistema.dentro(dados);
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(() => banco.pool.query('truncate produtos cascade; delete from unidades'));

const criar = async (tabela, linha) => {
  const colunas = Object.keys(linha);
  const valores = colunas.map((_, i) => `$${i + 1}`);
  return (await sql(`insert into ${tabela} (${colunas}) values (${valores}) returning id`, Object.values(linha)))[0].id;
};
const criarUnidade = (nome, dados) => criar('unidades', { nome, ...dados });
const vincular = (produto_id, unidade_id, dados) => criar('produto_unidades', { produto_id, unidade_id, ...dados });
const ver = async (pessoa) => {
  const res = await pessoa.chamar('get', '/catalogo');
  expect(res.status).toBe(200);
  return res.body.data.produtos;
};
const DIA = 24 * 60 * 60 * 1000;
const precificar = (vinculo, valor, { loja = null, dias = -1 } = {}) =>
  criar('precos', { produto_unidade_id: vinculo, cliente_id: loja, valor, valido_desde: new Date(relogio.agora + dias * DIA), definido_por: adminId });

test('só ativos, em ordem do português, com a principal primeiro e só os campos da tela', async () => {
  const [caixa, kg, agua, velha] = [
    await criarUnidade('Caixa'), await criarUnidade('Kg', { aceita_fracao: true }), await criarUnidade('Água'), await criarUnidade('Velha', { ativo: false }),
  ];
  const tomate = await criar('produtos', { nome: 'Tomate', categoria: 'Legumes', foto_path: 'produtos/x.jpg' });
  const doKg = await vincular(tomate, kg, { principal: true });
  const daCaixa = await vincular(tomate, caixa, { conteudo: '20 kg' });
  const daAgua = await vincular(tomate, agua);
  await vincular(tomate, velha);
  const abacate = await criar('produtos', { nome: 'Ábaco', disponivel: false });
  const doAbaco = await vincular(abacate, kg, { principal: true });
  await vincular(abacate, caixa, { ativo: false });
  await vincular(await criar('produtos', { nome: 'Desativado', ativo: false }), kg, { principal: true });
  await vincular(await criar('produtos', { nome: 'Sem unidade ativa' }), velha, { principal: true });
  await vincular(await criar('produtos', { nome: 'Batata' }), kg, { principal: true });
  await precificar(daCaixa, '75.10');

  const produtos = await ver(pessoas.A);
  expect(produtos.map((p) => p.nome)).toEqual(['Ábaco', 'Batata', 'Tomate']);
  expect(produtos[0]).toEqual({
    id: abacate, nome: 'Ábaco', categoria: null, fotoUrl: null, disponivel: false,
    unidades: [{ produtoUnidadeId: doAbaco, nome: 'Kg', conteudo: null, aceitaFracao: true, precoCentavos: null }],
  });
  expect(produtos[2]).toEqual({
    id: tomate, nome: 'Tomate', categoria: 'Legumes', fotoUrl: '/api/fotos/produtos/x.jpg', disponivel: true,
    unidades: [
      { produtoUnidadeId: doKg, nome: 'Kg', conteudo: null, aceitaFracao: true, precoCentavos: null },
      { produtoUnidadeId: daAgua, nome: 'Água', conteudo: null, aceitaFracao: false, precoCentavos: null },
      { produtoUnidadeId: daCaixa, nome: 'Caixa', conteudo: '20 kg', aceitaFracao: false, precoCentavos: 7510 },
    ],
  });
});

describe('preço', () => {
  let vinculo;
  beforeEach(async () => {
    vinculo = await vincular(await criar('produtos', { nome: 'Tomate' }), await criarUnidade('Caixa'), { principal: true });
  });
  const precos = async () => {
    const lidos = [];
    for (const quem of ['A', 'B']) lidos.push((await ver(pessoas[quem]))[0].unidades[0].precoCentavos);
    return lidos;
  };

  test('o do cliente vence o geral mesmo sendo mais antigo, e o de um nunca chega ao outro', async () => {
    expect(await precos()).toEqual([null, null]);
    await precificar(vinculo, '70.00', { loja: lojas.A, dias: -10 });
    expect(await precos()).toEqual([7000, null]);
    await precificar(vinculo, '75.00');
    expect(await precos()).toEqual([7000, 7500]);
    await precificar(vinculo, '0', { loja: lojas.B, dias: -5 });
    expect(await precos()).toEqual([7000, 0]);
  });

  test('vale o último que já começou, e o do futuro só quando chega a hora', async () => {
    await precificar(vinculo, '3.00', { dias: -3 });
    await precificar(vinculo, '2.00', { dias: -2 });
    await precificar(vinculo, '9999999999.99', { dias: 1 });
    await precificar(vinculo, '1.29', { loja: lojas.A, dias: 2 });
    expect(await precos()).toEqual([200, 200]);
    const antes = relogio.agora;
    try {
      relogio.agora = antes + DIA - 1;
      expect(await precos()).toEqual([200, 200]);
      relogio.agora = antes + DIA;
      expect(await precos()).toEqual([999999999999, 999999999999]);
      relogio.agora = antes + 2 * DIA;
      expect(await precos()).toEqual([129, 999999999999]);
    } finally {
      relogio.agora = antes;
    }
  });

  test('a consulta separa os clientes sozinha, mesmo com quem vê todos os preços', async () => {
    const { listar } = require('../models/catalogoModel');
    await precificar(vinculo, '70.00', { loja: lojas.A });
    const como = async (clienteId) => (await listar(banco.pool, { clienteId, agora: new Date(relogio.agora) }))[0].unidades[0].precoCentavos;
    expect([await como(lojas.A), await como(lojas.B)]).toEqual([7000, null]);
  });
});

test('só cliente usa, o cliente vem da sessão, e a leitura passa pelo RLS', async () => {
  const vinculo = await vincular(await criar('produtos', { nome: 'Tomate' }), await criarUnidade('Caixa'), { principal: true });
  await precificar(vinculo, '70.00', { loja: lojas.A });
  for (const [pessoa, status] of [[sistema.navegador(), 401], [await sistema.dentro(FUNCIONARIO), 403], [admin, 403]]) {
    expect((await pessoa.chamar('get', '/catalogo')).status).toBe(status);
  }
  const res = await pessoas.B.chamar('get', `/catalogo?clienteId=${lojas.A}&cliente_id=${lojas.A}`);
  expect(res.body.data.produtos[0].unidades[0].precoCentavos).toBeNull();
  await sql('drop policy ler on produtos');
  try {
    expect(await ver(pessoas.A)).toEqual([]);
  } finally {
    await sql('create policy ler on produtos for select using ((select meu_papel()) is not null)');
  }
});
