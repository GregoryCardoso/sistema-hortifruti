const env = require('./env');
const { criarExemplo } = require('./exemplo');
const { escrever } = require('./transacao');
const perfilModel = require('../models/perfilModel');
const { abrirConvite, usarConvite } = require('../services/conviteService');
const perfilService = require('../services/perfilService');
const { criarBanco } = require('../../tests/bancoTemporario');

const hoje = () => new Date('2026-12-26T15:00:00Z');
const amanha = () => new Date('2026-12-27T15:00:00Z');
const TABELAS = ['clientes', 'perfis', 'enderecos', 'produtos', 'produto_unidades', 'precos', 'notas', 'pedidos', 'pedido_itens',
  'nota_historico', 'pagamentos', 'pagamento_notas', 'vendas_pedra', 'venda_pedra_itens', 'lancamentos', 'credenciais', 'unidades'];

let banco;
let config;
beforeEach(async () => {
  banco = await criarBanco();
  config = { ...env.db, database: banco.nome };
});
afterEach(() => banco.apagar());

async function contagens() {
  const partes = TABELAS.map((t) => `(select count(*)::int from ${t}) as ${t}`);
  return (await banco.pool.query(`select ${partes.join(', ')}`)).rows[0];
}
const situacoes = async () =>
  (await banco.pool.query('select status, situacao_pagamento as s from notas_resumo order by data_entrega desc, status')).rows.map((r) => [r.status, r.s]);

test('cria os dados descritos e nenhuma credencial', async () => {
  const { notasCriadas, links } = await criarExemplo(config, { now: hoje });
  expect(notasCriadas).toBe(7);
  expect(links.map((p) => p.papel)).toEqual(['admin', 'funcionario', 'funcionario', 'cliente', 'cliente']);
  expect(await contagens()).toMatchObject({
    clientes: 2, perfis: 5, enderecos: 3, produtos: 5, produto_unidades: 6, precos: 6, notas: 7,
    pagamentos: 3, pagamento_notas: 3, vendas_pedra: 1, venda_pedra_itens: 2, lancamentos: 3, credenciais: 0, unidades: 7,
  });
  expect((await banco.pool.query('select nome, unidade, conteudo from venda_pedra_itens order by nome')).rows).toEqual([
    { nome: 'Alface crespa', unidade: 'Molho', conteudo: null },
    { nome: 'Tomate italiano', unidade: 'Caixa', conteudo: '20 kg' },
  ]);
  expect(await situacoes()).toEqual([
    ['aberta', 'a_confirmar'],
    ['confirmada', 'pendente'],
    ['em_rota', 'pendente'],
    ['entregue', 'pago'],
    ['cancelada', null],
    ['entregue', 'parcial'],
    ['entregue', 'pendente'],
  ]);
});

test('repetir no mesmo dia não duplica nem desfaz edição; em outro dia, acrescenta notas', async () => {
  await criarExemplo(config, { now: hoje });
  await banco.pool.query("update clientes set nome = 'Editado ' || telefone; update unidades set nome = nome || ' 2'; update categorias_financeiras set nome = nome || ' 2'");
  const antes = await contagens();
  expect((await criarExemplo(config, { now: hoje })).notasCriadas).toBe(0);
  expect(await contagens()).toEqual(antes);
  expect((await banco.pool.query('select nome from clientes order by nome')).rows).toEqual([{ nome: 'Editado 10900000004' }, { nome: 'Editado 10900000005' }]);

  expect((await criarExemplo(config, { now: amanha })).notasCriadas).toBe(7);
  expect(await contagens()).toMatchObject({ notas: 14, pagamentos: 6, clientes: 2, vendas_pedra: 1, lancamentos: 3 });
});

test('os links funcionam, repetir preserva quem já tem senha e "para todas" atinge as cinco', async () => {
  const contexto = { pool: banco.pool, now: hoje };
  const tokenDe = ({ caminho }) => caminho.split('#')[1];
  const nomes = (links) => links.map((link) => link.nome);
  const senhas = async () => (await banco.pool.query('select * from credenciais order by perfil_id')).rows;
  const sessoes = async () => (await banco.pool.query('select 1 from sessoes where revogada_em is null')).rowCount;

  const { links } = await criarExemplo(config, { now: hoje });
  // Um de cada papel: admin, funcionário e cliente.
  const usados = [links[0], links[1], links[3]];
  for (const link of usados) {
    const { usuario } = await usarConvite(contexto, { token: tokenDe(link), senha: 'tomate da feira' });
    expect([usuario.nome, usuario.papel]).toEqual([link.nome, link.papel]);
  }
  const antes = await senhas();

  const repetido = await criarExemplo(config, { now: hoje });
  expect(nomes(repetido.links)).toEqual(nomes([links[2], links[4]]));
  expect(await senhas()).toEqual(antes);
  expect(await sessoes()).toBe(3);
  await expect(abrirConvite(contexto, tokenDe(links[2]))).rejects.toMatchObject({ code: 'CONVITE_INVALIDO' });

  const todas = await criarExemplo(config, { now: hoje, linksParaTodas: true });
  expect(nomes(todas.links)).toEqual(nomes(links));
  expect(await senhas()).toEqual(antes);
  expect(await sessoes()).toBe(0);
  const abertos = [];
  for (const link of todas.links) abertos.push((await abrirConvite(contexto, tokenDe(link))).trocaDeSenha);
  expect(abertos).toEqual([true, true, false, true, false]);
});

test('duas execuções ao mesmo tempo criam uma vez só', async () => {
  const resultados = await Promise.all([criarExemplo(config, { now: hoje }), criarExemplo(config, { now: hoje })]);
  expect(resultados.map((r) => r.notasCriadas).sort()).toEqual([0, 7]);
});

test.each([
  ['produção', {}, 'production', 'produção'],
  ['outro endereço', { host: 'banco.exemplo.com' }, 'test', 'deste computador'],
  ['outro banco', { database: 'loja' }, 'test', 'só roda nos bancos'],
])('recusa %s', async (_nome, mudanca, nodeEnv, mensagem) => {
  await expect(criarExemplo({ ...config, ...mudanca }, { nodeEnv })).rejects.toThrow(mensagem);
});

test('gerar os links enquanto o admin muda o próprio telefone: um espera o outro, sem deadlock', async () => {
  await criarExemplo(config, { now: hoje });
  const { pool } = banco;
  // Por último na ordem dos links: quando chega a vez dele, os outros já foram criados em nome dele.
  await pool.query("update perfis set telefone = '99999999998' where papel = 'admin'");
  const { rows } = await pool.query('select id, nome, telefone, versao from perfis order by telefone');
  const { id, ...dados } = rows.at(-1);
  const esperar = async (quantos) => {
    const limite = Date.now() + 5000;
    while (Date.now() < limite) {
      const { rowCount } = await pool.query('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
      if (rowCount >= quantos) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`Não chegaram ${quantos} à fila.`);
  };
  let feitos;
  await escrever(pool, async (db) => {
    await perfilModel.travarTelefone(db, rows[1].telefone);
    const links = criarExemplo(config, { now: hoje, linksParaTodas: true });
    feitos = Promise.allSettled([links]);
    await esperar(1);
    const edicao = perfilService.alterar({ pool, now: hoje }, id, id, { ...dados, telefone: '99999999999' });
    feitos = Promise.allSettled([links, edicao]);
    await esperar(2);
  });
  const [links, edicao] = await feitos;
  expect([links.reason, edicao.reason]).toEqual([undefined, undefined]);
  expect(links.value.links).toHaveLength(5);
  expect(edicao.value).toMatchObject({ telefone: '99999999999', linkAte: null });
});

test('recusa banco com pessoas que não são de exemplo, sem gravar', async () => {
  await banco.pool.query("insert into clientes (nome, telefone) values ('Real', '11999999999')");
  const antes = await contagens();
  await expect(criarExemplo(config)).rejects.toThrow('não são de exemplo');
  expect(await contagens()).toEqual(antes);
});

test('recusa migração pendente', async () => {
  await banco.pool.query('delete from migracoes where versao = 3');
  await expect(criarExemplo(config)).rejects.toThrow('npm run migrar');
});

test('cliente de exemplo desativado fica sem link, e os outros recebem o deles', async () => {
  await criarExemplo(config, { now: hoje });
  await banco.pool.query("update clientes set ativo = false where telefone = '10900000004'");
  const { links } = await criarExemplo(config, { now: hoje, linksParaTodas: true });
  expect(links.map((link) => link.telefone)).toEqual(['10900000001', '10900000002', '10900000003', '10900000005']);
});

test('unidade com outra escrita é aproveitada, e os produtos ficam sem foto', async () => {
  await banco.pool.query("update unidades set nome = 'CAIXA' where nome = 'Caixa'");
  await criarExemplo(config, { now: hoje });
  await criarExemplo(config, { now: hoje });
  expect(await contagens()).toMatchObject({ produtos: 5, produto_unidades: 6, unidades: 7 });
  expect((await banco.pool.query('select 1 from produtos where foto_path is not null')).rowCount).toBe(0);
});
