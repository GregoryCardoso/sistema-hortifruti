const env = require('../env');
const { createClient } = require('../database');
const { criarExemplo } = require('../exemplo');
const { migrar } = require('../migrar');
const { lerComo } = require('../transacao');
const { MIGRATIONS } = require('.');
const { DESFAZER_V010, criarBanco } = require('../../../tests/bancoTemporario');

let banco;
beforeEach(async () => {
  banco = await criarBanco();
});
afterEach(() => banco.apagar());
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;
const marcadas = async () => (await sql('select nome from unidades where aceita_fracao order by nome')).map((u) => u.nome);

const voltarParaV006 = () =>
  sql(`${DESFAZER_V010}
    drop function e_da_equipe(uuid); drop index edicoes_por_item; alter table unidades drop column aceita_fracao; alter table pedido_itens drop column nome, drop column unidade, drop column conteudo;
    alter table pedidos drop column versao; delete from migracoes where versao >= 7`);
async function migrarAte(versao = 7) {
  const client = createClient({ ...env.db, database: banco.nome });
  await client.connect();
  try {
    return (await migrar(client, MIGRATIONS.slice(0, versao))).aplicadas;
  } finally {
    await client.end();
  }
}

test('banco novo: só a Kg é marcada, a marca segue a unidade, e unidade nova nasce sem ela', async () => {
  expect(await marcadas()).toEqual(['Kg']);
  await sql("update unidades set nome = 'Peso', ativo = false where nome = 'Kg'");
  await sql("update unidades set ativo = true where nome = 'Peso'; insert into unidades (nome) values ('Kg')");
  expect(await marcadas()).toEqual(['Peso']);
});

test('sobre a v006 com os dados de exemplo: preenche todo item e não muda mais nada', async () => {
  const config = { ...env.db, database: banco.nome };
  await criarExemplo(config);
  const itens = () => sql('select * from pedido_itens order by id');
  const comNomes = await itens();
  await voltarParaV006();
  const antes = await itens();
  const pedidos = await sql('select * from pedidos order by id');
  expect(await migrarAte()).toEqual([7]);
  // O mesmo que o exemplo grava hoje.
  expect(await itens()).toEqual(comNomes);
  const semNomes = (item) => Object.fromEntries(Object.entries(item).filter(([coluna]) => !['nome', 'unidade', 'conteudo'].includes(coluna)));
  expect((await itens()).map(semNomes)).toEqual(antes);
  expect(await sql('select * from pedidos order by id')).toEqual(pedidos.map((p) => ({ ...p, versao: 1 })));
  expect(await sql("select distinct nome, unidade, conteudo from pedido_itens where nome in ('Jiló', 'Tomate italiano') order by 1, 2")).toEqual([
    { nome: 'Jiló', unidade: 'Caixa', conteudo: null },
    { nome: 'Tomate italiano', unidade: 'Caixa', conteudo: '20 kg' },
    { nome: 'Tomate italiano', unidade: 'Kg', conteudo: null },
  ]);
  const admin = (await sql("select id from perfis where papel = 'admin'"))[0].id;
  const lidas = await lerComo(banco.pool, admin, (db) => db.query('select aceita_fracao from unidades where aceita_fracao'));
  expect(lidas.rowCount).toBe(1);
  await migrarAte(MIGRATIONS.length);
  expect((await criarExemplo(config)).notasCriadas).toBe(0);
});

test.each([['KG', ['KG']], [' Quilo ', [' Quilo ']], ['Quílos', ['Quílos']], ['Peso', []]])('a Kg que virou "%s"', async (nome, esperado) => {
  await voltarParaV006();
  await sql("update unidades set nome = $1 where nome = 'Kg'", [nome]);
  await migrarAte();
  expect(await marcadas()).toEqual(esperado);
});

test('o exemplo marca só a Kg que ele criar', async () => {
  await sql("delete from unidades where nome in ('Kg', 'Caixa')");
  await criarExemplo({ ...env.db, database: banco.nome });
  expect(await marcadas()).toEqual(['Kg']);
});
