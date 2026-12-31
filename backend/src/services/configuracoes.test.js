// O horário limite pela API, com banco de verdade: quem muda, o que aceita, duas pessoas ao mesmo tempo e o efeito no pedido do cliente.
const { randomUUID } = require('crypto');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');
const { exemplosDeLimite, listarDatas } = require('./dataDeEntrega');

// Quinta, 31/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-31T18:00:00Z');
const relogio = { agora: INICIO };
const pessoas = {};
let banco;
let sistema;
let clienteId;
let enderecoId;
let produtoUnidadeId;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  pessoas.outroAdmin = await sistema.dentro({ nome: 'Sócio', telefone: '10900000009', papel: 'admin' });
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  const cliente = await sistema.comoCliente('Bia', '10900000011');
  clienteId = cliente.clienteId;
  pessoas.cliente = await sistema.dentro(cliente);
  const [{ id: fornecedorId }] = await sql("insert into fornecedores (nome) values ('João') returning id");
  pessoas.fornecedor = await sistema.dentro({ nome: 'João', telefone: '10900000012', papel: 'fornecedor', fornecedorId });
  [{ id: enderecoId }] = await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Rua 1') returning id", [clienteId]);
  await sql("insert into produtos (nome) values ('Alface')");
  [{ id: produtoUnidadeId }] = await sql("insert into produto_unidades (produto_id, unidade_id) select p.id, u.id from produtos p, unidades u where u.nome = 'Molho' returning id");
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql("truncate notas cascade; update configuracoes set limite_dias_antes = 1, limite_hora = '18:00', versao = 1");
});

const ver = async () => (await pessoas.admin.chamar('get', '/configuracoes')).body.data.configuracao;
const mudar = (dados, quem = 'admin') => pessoas[quem].chamar('put', '/configuracoes', { limiteDiasAntes: 1, limiteHora: '18:00', versao: 1, ...dados });
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const gravada = async () => (await sql('select limite_dias_antes as dias, limite_hora as hora, versao from configuracoes'))[0];
const PADRAO = { dias: 1, hora: '18:00:00', versao: 1 };

test('o admin vê, com um exemplo por escolha, e muda; os outros papéis não', async () => {
  const antes = await ver();
  expect(antes).toMatchObject({ limiteDiasAntes: 1, limiteHora: '18:00', versao: 1 });
  expect(antes.exemplos).toHaveLength(14);
  expect(antes.exemplos[1]).toEqual({ diasAntes: 1, entrega: '2027-01-02', pedirAte: '2027-01-01' });
  for (const quem of ['cliente', 'fornecedor', 'funcionario']) {
    expect([quem, erroDe(await pessoas[quem].chamar('get', '/configuracoes'))]).toEqual([quem, [403, 'SEM_PERMISSAO', undefined]]);
    expect([quem, erroDe(await mudar({ limiteHora: '06:00' }, quem))]).toEqual([quem, [403, 'SEM_PERMISSAO', undefined]]);
  }
  expect(await gravada()).toEqual(PADRAO);
  const res = await mudar({ limiteDiasAntes: 0, limiteHora: '06:30' });
  expect([res.status, res.body.data.configuracao]).toMatchObject([200, { limiteDiasAntes: 0, limiteHora: '06:30', versao: 2 }]);
  expect(await gravada()).toEqual({ dias: 0, hora: '06:30:00', versao: 2 });
});

test('recusa o que não vale e aceita os extremos', async () => {
  for (const [dados, code, field] of [
    [{ limiteDiasAntes: -1 }, 'DIAS_INVALIDOS', 'limiteDiasAntes'], [{ limiteDiasAntes: 14 }, 'DIAS_INVALIDOS', 'limiteDiasAntes'],
    [{ limiteDiasAntes: 1.5 }, 'CAMPO_INVALIDO', 'limiteDiasAntes'], [{ limiteDiasAntes: '1' }, 'CAMPO_INVALIDO', 'limiteDiasAntes'],
    [{ limiteHora: '' }, 'CAMPO_OBRIGATORIO', 'limiteHora'], [{ limiteHora: '24:00' }, 'HORA_INVALIDA', 'limiteHora'],
    [{ limiteHora: '9:00' }, 'HORA_INVALIDA', 'limiteHora'], [{ limiteHora: '18:00:00' }, 'HORA_INVALIDA', 'limiteHora'],
    [{ outra: 1 }, 'CAMPO_DESCONHECIDO', undefined],
  ]) {
    expect([dados, erroDe(await mudar(dados))]).toEqual([dados, [400, code, field]]);
  }
  expect(await gravada()).toEqual(PADRAO);
  expect((await mudar({ limiteDiasAntes: 13, limiteHora: '00:00' })).status).toBe(200);
  expect((await mudar({ limiteDiasAntes: 0, limiteHora: '23:59', versao: 2 })).status).toBe(200);
});

test('nenhuma escolha deixa o cliente sem data para pedir, e o exemplo dos dias é o da regra', () => {
  for (const agora of [INICIO, Date.parse('2027-01-01T02:59:59Z'), Date.parse('2027-01-01T03:00:00Z')].map((em) => new Date(em))) {
    for (const { diasAntes: limiteDiasAntes, entrega } of exemplosDeLimite(agora)) {
      for (const limiteHora of ['00:00', '23:59']) {
        expect(listarDatas({ limiteDiasAntes, limiteHora }, agora).map(({ data }) => data)).toContain(entrega);
      }
    }
  }
});

test('dois admins: o segundo é avisado, também ao mesmo tempo, e nada dele é gravado', async () => {
  expect((await mudar({ limiteHora: '17:00' })).status).toBe(200);
  expect(erroDe(await mudar({ limiteHora: '10:00' }, 'outroAdmin'))).toEqual([409, 'CONFIGURACAO_MUDOU', undefined]);
  expect(await gravada()).toEqual({ dias: 1, hora: '17:00:00', versao: 2 });
  const juntos = await Promise.all([mudar({ limiteHora: '11:00', versao: 2 }), mudar({ limiteHora: '12:00', versao: 2 }, 'outroAdmin')]);
  expect(juntos.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect((await gravada()).versao).toBe(3);
});

test('quem deixou de ser admin enquanto esperava a vez não grava', async () => {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query("update perfis set papel = 'funcionario' where telefone = '10900000009'");
    // A mesma trava de quem mexe em pessoas.
    await db.query('select pg_advisory_xact_lock(20261229)');
    const envio = mudar({ limiteHora: '10:00' }, 'outroAdmin');
    for (let i = 0; i < 200; i += 1) {
      const { length } = await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
      if (length > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await db.query('commit');
    expect(erroDe(await envio)).toEqual([403, 'SEM_PERMISSAO', undefined]);
  } finally {
    db.release();
    await sql("update perfis set papel = 'admin' where telefone = '10900000009'");
  }
  expect(await gravada()).toEqual(PADRAO);
});

test('depois de salvar, o cliente pede e muda pelo horário novo, e a equipe continua sem limite', async () => {
  const corpo = (dataEntrega) => ({ id: randomUUID(), dataEntrega, enderecoId, itens: [{ produtoUnidadeId, quantidade: 1 }] });
  const pedir = (dia) => pessoas.cliente.chamar('post', '/pedidos', corpo(dia));
  const datas = async () => (await pessoas.cliente.chamar('get', '/opcoes-de-entrega')).body.data.datas;
  const feito = await pedir('2027-01-01');
  expect(feito.status).toBe(201);
  const { id } = feito.body.data.pedido;
  expect((await datas())[0].data).toBe('2027-01-01');

  // São 15:00: o de amanhã acabou às 14:00.
  await mudar({ limiteHora: '14:00' });
  expect((await datas())[0]).toEqual({ data: '2027-01-02', pedirAte: '2027-01-01T17:00:00.000Z' });
  expect(erroDe(await pedir('2027-01-01'))).toEqual([409, 'HORARIO_LIMITE', 'dataEntrega']);
  expect((await pessoas.cliente.chamar('get', `/pedidos/${id}`)).body.data.pedido).toMatchObject({ podeAlterar: false, alterarAte: '2026-12-31T17:00:00.000Z' });
  expect((await pessoas.cliente.chamar('post', `/pedidos/${id}/cancelar`)).status).toBe(409);
  for (const quem of ['funcionario', 'admin']) {
    expect([quem, (await pessoas[quem].chamar('post', `/pedir-para/${clienteId}/pedidos`, corpo('2026-12-31'))).status]).toEqual([quem, 201]);
  }

  // Até no próprio dia.
  await mudar({ limiteDiasAntes: 0, limiteHora: '15:01', versao: 2 });
  expect((await pedir('2026-12-31')).status).toBe(201);
  relogio.agora += 60_000;
  expect(erroDe(await pedir('2026-12-31'))).toEqual([409, 'HORARIO_LIMITE', 'dataEntrega']);
});
