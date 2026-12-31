// Fatia 1.3b, critérios 7 a 19 e 31, conferidos por outro caminho: proteções desligadas uma a uma, contas refeitas à parte,
// servidor em outro fuso, trocas de status nas duas ordens e leitura direto no banco.
const { execFile } = require('child_process');
const { randomUUID } = require('crypto');
const path = require('path');
const { promisify } = require('util');
const env = require('../src/config/env');
const { criarExemplo } = require('../src/config/exemplo');
const { lerComo } = require('../src/config/transacao');
const enderecoModel = require('../src/models/enderecoModel');
const notaModel = require('../src/models/notaModel');
const pedidoModel = require('../src/models/pedidoModel');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, ligar } = require('./loginApoio');

const BACKEND = path.join(__dirname, '..');
// Domingo, 27/12/2026, 15:00 em São Paulo.
const INICIO = Date.parse('2026-12-27T18:00:00Z');
const AMANHA = '2026-12-28';
const LUGAR_FECHADO = [409, 'NOTA_FECHADA', 'dataEntrega'];
const relogio = { agora: INICIO };
let banco;
let sistema;
const pessoas = {};
const ids = {};
const lojas = {};
const ruas = {};
const vinculos = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco, relogio);
  pessoas.admin = await sistema.admin();
  pessoas.funcionario = await sistema.dentro(FUNCIONARIO);
  pessoas.ninguem = sistema.navegador();
  pessoas.falso = sistema.navegador();
  pessoas.falso.cookies.sessao = 'inventada';
  ids.admin = (await sql("select id from perfis where papel = 'admin'"))[0].id;
  ids.funcionario = await sistema.idDe(FUNCIONARIO.telefone);
  for (const [i, quem] of ['A', 'A2', 'B'].entries()) {
    const loja = quem[0];
    lojas[loja] ??= (await sql('insert into clientes (nome, telefone, documento) values ($1, $2, $3) returning id', [`Loja ${loja}`, `109800000${i}0`, `SEGREDO-${loja}`]))[0].id;
    const telefone = `1097000000${i}`;
    pessoas[quem] = await sistema.dentro({ nome: `Pessoa ${quem}`, telefone, papel: 'cliente', clienteId: lojas[loja] });
    ids[quem] = await sistema.idDe(telefone);
  }
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  relogio.agora = INICIO;
  await sql("truncate produtos, notas, enderecos cascade; update configuracoes set limite_dias_antes = 1, limite_hora = '18:00'");
  for (const [loja, rua] of [['A', 1], ['A', 2], ['B', 1]]) {
    ruas[loja + rua] = (await sql('insert into enderecos (cliente_id, descricao) values ($1, $2) returning id', [lojas[loja], `Rua ${rua}`]))[0].id;
  }
  await criarItem('Tomate', 'Caixa', 7500, '20 kg');
  await criarItem('Batata', 'Kg', 450);
  await criarItem('Rúcula', 'Molho', null);
});
afterEach(() => jest.restoreAllMocks());

async function criarItem(produto, unidade, centavos, conteudo = null) {
  const [{ id }] = await sql(
    `with p as (insert into produtos (nome) values ($1) returning id)
     insert into produto_unidades (produto_id, unidade_id, conteudo) select p.id, u.id, $3 from p, unidades u where u.nome = $2 returning id`,
    [produto, unidade, conteudo]
  );
  vinculos[produto] = id;
  if (centavos !== null) await precificar(produto, centavos, relogio.agora - 1000);
  return id;
}
const precificar = (produto, centavos, em = relogio.agora) =>
  sql('insert into precos (produto_unidade_id, valor, valido_desde, definido_por) values ($1, $2::numeric / 100, $3, $4)', [vinculos[produto], centavos, new Date(em), ids.admin]);
const item = (produto, quantidade, precoCentavos) => ({ produtoUnidadeId: vinculos[produto], quantidade, ...(precoCentavos !== undefined && { precoCentavos }) });
const corpo = (dados) => ({ id: randomUUID(), dataEntrega: AMANHA, enderecoId: ruas.A1, itens: [item('Tomate', 1, 7500)], ...dados });
const enviar = (dados, quem = 'A') => pessoas[quem].chamar('post', '/pedidos', dados);
const ver = (id, quem = 'A') => pessoas[quem].chamar('get', `/pedidos/${id}`);
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const codigo = ({ body }) => body.error?.code ?? 'ok';
async function pedir(dados, quem) {
  const res = await enviar(corpo(dados), quem);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data.pedido;
}
const contar = async () =>
  (await sql(`select (select count(*)::int from notas) as notas, (select count(*)::int from pedidos) as pedidos,
    (select count(*)::int from pedido_itens) as itens, (select count(*)::int from nota_historico) as historico,
    (select count(*)::int from notas n where not exists (select 1 from pedidos p where p.nota_id = n.id)) as vazias`))[0];
const NADA = { notas: 0, pedidos: 0, itens: 0, historico: 0, vazias: 0 };
const calarErros = () => jest.spyOn(console, 'error').mockImplementation(() => {});

async function esperarPresos(quantos) {
  const fim = Date.now() + 5000;
  while (Date.now() < fim) {
    const presos = await sql('select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0');
    if (presos.length >= quantos) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantos} à espera.`);
}
// Uma transação de fora, como a que a 1.6 fará para mudar a nota.
async function deFora(fn) {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    const resultado = await fn(db);
    await db.query('commit');
    return resultado;
  } finally {
    db.release(true);
  }
}
const mudarPara = (status) =>
  `update notas set status = '${status}'${status === 'cancelada' ? ", motivo_cancelamento = 'x'" : ''}${status === 'entregue' ? `, entregue_por = '${ids.admin}', entregue_em = now()` : ''}`;
// Solta todos quando `quantos` chegaram.
function encontro(quantos) {
  let chegaram = 0;
  let soltar;
  const todos = new Promise((resolve) => (soltar = resolve));
  return () => {
    if ((chegaram += 1) >= quantos) soltar();
    return todos;
  };
}

describe('nota única, com as proteções desligadas uma a uma', () => {
  const semTrava = () =>
    jest.spyOn(enderecoModel, 'travarParaPedido').mockImplementation(async (db, { id }) =>
      (await db.query('select e.id, e.ativo, true as "clienteAtivo" from enderecos e where id = $1', [id])).rows[0]);
  // Os dois procuram a nota antes de qualquer um criar: o pior caso, sem depender de sorte.
  function procurarJuntos() {
    const original = notaModel.travarDoDia;
    const chegar = encontro(2);
    jest.spyOn(notaModel, 'travarDoDia').mockImplementation(async (...args) => {
      const notas = await original(...args);
      await chegar();
      return notas;
    });
  }
  async function semIndice(fn) {
    const [{ indexdef }] = await sql("select indexdef from pg_indexes where indexname = 'nota_unica_do_dia'");
    await sql('drop index nota_unica_do_dia');
    try {
      return await fn();
    } finally {
      await sql('truncate notas cascade');
      await sql(indexdef);
    }
  }
  const dois = () => Promise.all([enviar(corpo()), enviar(corpo(), 'A2')]);
  const vinte = () => Promise.all(Array.from({ length: 20 }, (_, i) => enviar(corpo({ dataEntrega: i % 4 < 2 ? AMANHA : '2026-12-29' }), i % 2 ? 'A' : 'A2')));

  test('sem a trava, o índice segura; sem o índice, a trava segura; sem os dois, o teste acusa duas notas', async () => {
    semTrava();
    procurarJuntos();
    expect((await dois()).map(codigo)).toEqual(['ok', 'ok']);
    expect(await contar()).toEqual({ notas: 1, pedidos: 2, itens: 2, historico: 1, vazias: 0 });

    jest.restoreAllMocks();
    await sql('truncate notas cascade');
    await semIndice(async () => {
      expect((await vinte()).map(codigo)).toEqual(Array(20).fill('ok'));
      // Duas datas misturadas: uma nota para cada, com dez pedidos.
      expect(await contar()).toEqual({ notas: 2, pedidos: 20, itens: 20, historico: 2, vazias: 0 });
      expect((await sql('select count(*)::int as n from pedidos group by nota_id')).map((l) => l.n)).toEqual([10, 10]);

      await sql('truncate notas cascade');
      semTrava();
      procurarJuntos();
      expect((await dois()).map(codigo)).toEqual(['ok', 'ok']);
      expect((await contar()).notas).toBe(2);
    });
  });

  test('sem a procura pelo id, dez envios iguais dão erro, e a chave ainda impede o segundo pedido', async () => {
    calarErros();
    const dados = corpo();
    jest.spyOn(pedidoModel, 'buscarAutor').mockResolvedValue(undefined);
    const res = await Promise.all(Array.from({ length: 10 }, () => enviar(dados)));
    expect(res.map((r) => r.status).sort()).toEqual([201, ...Array(9).fill(500)]);
    expect(await contar()).toEqual({ notas: 1, pedidos: 1, itens: 1, historico: 1, vazias: 0 });
    // De volta, o reenvio devolve o gravado.
    jest.restoreAllMocks();
    expect((await enviar(dados)).body.data.repetido).toBe(true);
  });

  test('sem travar a nota, o pedido entraria em nota que está sendo fechada; com a trava, é recusado', async () => {
    const fechandoDuranteOEnvio = (presos) =>
      deFora(async (db) => {
        await db.query(mudarPara('confirmada'));
        const envio = enviar(corpo()).then((r) => r);
        if (presos) await esperarPresos(1);
        else await envio;
        return { envio };
      }).then(({ envio }) => envio);
    await pedir();
    expect(erroDe(await fechandoDuranteOEnvio(true))).toEqual(LUGAR_FECHADO);
    expect((await contar()).pedidos).toBe(1);

    await sql(mudarPara('aberta'));
    jest.spyOn(notaModel, 'travarDoDia').mockImplementation(async (db, { clienteId }) => (await db.query('select id, status from notas where cliente_id = $1', [clienteId])).rows);
    expect(codigo(await fechandoDuranteOEnvio(false))).toBe('ok');
    expect(await sql('select status, (select count(*)::int from pedidos) as pedidos from notas')).toEqual([{ status: 'confirmada', pedidos: 2 }]);
  });

  test.each(['em_rota', 'entregue'])('se a procura não visse nota %s, nasceria uma segunda: o índice não cobre', async (status) => {
    await pedir();
    await sql(mudarPara(status));
    expect(erroDe(await enviar(corpo()))).toEqual(LUGAR_FECHADO);
    const original = notaModel.travarDoDia;
    jest.spyOn(notaModel, 'travarDoDia').mockImplementation(async (...args) => (await original(...args)).filter((n) => n.status !== status));
    expect(codigo(await enviar(corpo()))).toBe('ok');
    expect((await contar()).notas).toBe(2);
  });
});

describe('status mudando ao mesmo tempo que o pedido', () => {
  // A outra ordem (nota primeiro, pedido esperando) está acima e em pedidos.test.js.
  test.each([['confirmada', LUGAR_FECHADO], ['em_rota', LUGAR_FECHADO], ['entregue', LUGAR_FECHADO], ['cancelada', [201, undefined, undefined]]])(
    'o pedido chega primeiro: quem muda para %s espera e já vê o pedido inteiro; o próximo segue a regra', async (status, depois) => {
      const { notaNumero } = await pedir();
      const original = pedidoModel.criarItens;
      let chegou;
      let soltar;
      const noMeio = new Promise((resolve) => (chegou = resolve));
      const portao = new Promise((resolve) => (soltar = resolve));
      jest.spyOn(pedidoModel, 'criarItens').mockImplementationOnce(async (...args) => {
        await original(...args);
        chegou();
        await portao;
      });
      const envio = enviar(corpo(), 'A2').then((r) => r);
      await noMeio;
      const mudanca = deFora(async (db) => {
        await db.query('select 1 from notas for update');
        const { rows } = await db.query('select count(distinct p.id)::int as pedidos, count(i.id)::int as itens from pedidos p left join pedido_itens i on i.pedido_id = p.id');
        await db.query(mudarPara(status));
        return rows[0];
      });
      await esperarPresos(1);
      soltar();
      const gravado = (await envio).body.data.pedido;
      expect(gravado.notaNumero).toBe(notaNumero);
      expect(await mudanca).toEqual({ pedidos: 2, itens: 2 });
      expect((await ver(gravado.id)).body.data.pedido.situacao).toBe(status === 'cancelada' ? 'cancelado' : status);
      expect(erroDe(await enviar(corpo()))).toEqual(depois);
      expect(await contar()).toMatchObject({ notas: status === 'cancelada' ? 2 : 1, vazias: 0 });
    }
  );

  test('endereço desativado e produto em falta enquanto o pedido espera: recusado, sem nota vazia', async () => {
    for (const [mudanca, esperado] of [
      ['update enderecos set ativo = false', [409, 'ENDERECO_INATIVO', 'enderecoId']],
      ["update enderecos set ativo = true; update produtos set disponivel = false where nome = 'Tomate'", [409, 'PRODUTO_INDISPONIVEL', 'itens']],
    ]) {
      const { envio } = await deFora(async (db) => {
        await db.query('select 1 from enderecos for update');
        const pendente = enviar(corpo()).then((r) => r);
        await esperarPresos(1);
        await db.query(mudanca);
        return { envio: pendente };
      });
      expect(erroDe(await envio)).toEqual(esperado);
      expect(await contar()).toEqual(NADA);
    }
  });

  test('40 pedidos com o admin mexendo no cliente, no endereço e no produto: nenhum erro do servidor nem trava cruzada', async () => {
    const versaoDe = async (tabela, id) => (await sql(`select versao from ${tabela} where id = $1`, [id]))[0].versao;
    const produtoId = (await sql("select id from produtos where nome = 'Batata'"))[0].id;
    const admin = async (i) => {
      const { chamar } = pessoas.admin;
      const caminho = `/clientes/${lojas.A}`;
      return [
        await chamar('put', caminho, { nome: `Loja A ${i}`, telefone: '10980000000', versao: await versaoDe('clientes', lojas.A) }),
        await chamar('put', `${caminho}/enderecos/${ruas.A1}`, { descricao: `Rua 1 ${i}`, versao: await versaoDe('enderecos', ruas.A1) }),
        await chamar('patch', `${caminho}/enderecos/${ruas.A2}`, { ativo: true }),
        await chamar('patch', caminho, { ativo: true }),
        await chamar('patch', `/produtos/${produtoId}`, { ativo: true }),
      ].map((r) => r.status);
    };
    const [envios, ...mudancas] = await Promise.all([
      Promise.all(Array.from({ length: 40 }, (_, i) => enviar(corpo({ enderecoId: i % 4 < 2 ? ruas.A1 : ruas.A2 }), i % 2 ? 'A' : 'A2'))),
      ...Array.from({ length: 4 }, (_, i) => admin(i)),
    ]);
    expect(envios.map((r) => r.status)).toEqual(Array(40).fill(201));
    // Dois admins com a mesma versão: um deles recebe 409, que é a regra.
    expect(mudancas.flat().filter((status) => ![200, 409].includes(status))).toEqual([]);
    expect(await contar()).toEqual({ notas: 2, pedidos: 40, itens: 40, historico: 2, vazias: 0 });
  });
});

describe('mesmo id', () => {
  test('ao mesmo tempo, de duas pessoas da mesma loja e de outra loja: só a primeira grava, e as outras não veem nada dela', async () => {
    for (let vez = 0; vez < 8; vez += 1) {
      await sql('truncate notas cascade');
      const dados = corpo({ observacao: 'segredo' });
      const envios = [['A', ruas.A1], ['A2', ruas.A1], ['A2', ruas.A2], ['B', ruas.B1], ['A', ruas.A2]];
      const res = await Promise.all(envios.map(([quem, enderecoId]) => enviar({ ...dados, enderecoId, observacao: `segredo de ${quem}` }, quem)));
      expect(await contar()).toEqual({ notas: 1, pedidos: 1, itens: 1, historico: 1, vazias: 0 });
      const [{ criado_por: dono }] = await sql('select criado_por from pedidos');
      const quemGravou = Object.keys(ids).find((quem) => ids[quem] === dono);
      expect(res.filter((r) => r.status === 201)).toHaveLength(1);
      for (const [i, r] of res.entries()) {
        const [quem] = envios[i];
        if (quem === quemGravou) expect([[200, 201].includes(r.status), r.body.data?.pedido.observacao]).toEqual([true, `segredo de ${quem}`]);
        else {
          expect([quem, ...erroDe(r)]).toEqual([quem, 409, 'ID_JA_USADO', undefined]);
          expect(r.text).not.toContain('segredo');
        }
      }
    }
  });

  test('fila presa por mais de 10 s: dá erro, nada é gravado, e tentar de novo não duplica', async () => {
    calarErros();
    const dados = corpo();
    const res = await deFora(async (db) => {
      await db.query('select 1 from enderecos for update');
      return enviar(dados);
    });
    expect([res.status, res.body]).toEqual([500, { success: false, error: { code: 'ERRO_INTERNO', message: 'Algo deu errado. Tente de novo.' } }]);
    expect(await contar()).toEqual(NADA);
    expect((await enviar(dados)).body.data.repetido).toBe(false);
    expect((await enviar(dados)).body.data.repetido).toBe(true);
    expect((await contar()).pedidos).toBe(1);
  }, 30000);
});

describe('datas, com o servidor e o banco em outro fuso', () => {
  // Roda o service em outro processo, porque o fuso do Node é lido ao iniciar.
  const PROGRAMA = `
    const { createPool } = require('./src/config/database');
    const service = require('./src/services/pedidoService');
    const { quem, corpo, casos } = JSON.parse(process.argv[1]);
    const pool = createPool(require('./src/config/env').db);
    (async () => {
      const saida = [];
      for (const { em, data } of casos) {
        const contexto = { pool, now: () => new Date(em) };
        try {
          if (data) saida.push(['ok', (await service.criar(contexto, quem, { ...corpo, id: crypto.randomUUID(), dataEntrega: data })).pedido.dataEntrega]);
          else saida.push((await service.opcoesDeEntrega(contexto, quem)).datas);
        } catch (err) { saida.push([err.code, err.message]); }
      }
      console.log(JSON.stringify({ fuso: new Date(casos[0].em).getTimezoneOffset(), banco: (await pool.query('show timezone')).rows[0].TimeZone, saida }));
      await pool.end();
    })();`;
  async function rodar(TZ, casos) {
    const entrada = JSON.stringify({ quem: { usuarioId: ids.A, clienteId: lojas.A }, corpo: { enderecoId: ruas.A1, itens: [item('Tomate', 1, 7500)] }, casos });
    const { stdout } = await promisify(execFile)(process.execPath, ['-e', PROGRAMA, entrada], { cwd: BACKEND, env: { ...process.env, TZ, PGDATABASE: banco.nome } });
    return JSON.parse(stdout);
  }
  // Conta à parte, só com UTC: São Paulo está sempre 3 horas atrás.
  const TRES_HORAS = 3 * 60 * 60 * 1000;
  const UM_DIA = 24 * 60 * 60 * 1000;
  const comoData = (ms) => new Date(ms).toISOString().slice(0, 10);
  function esperadas(em, dias, hora) {
    const hoje = Math.floor((Date.parse(em) - TRES_HORAS) / UM_DIA) * UM_DIA;
    const [h, m] = hora.split(':').map(Number);
    return Array.from({ length: 15 }, (_, i) => hoje + i * UM_DIA)
      .map((dia) => ({ data: comoData(dia), pedirAte: new Date(dia - dias * UM_DIA + (h * 60 + m) * 60000 + TRES_HORAS).toISOString() }))
      .filter(({ pedirAte }) => Date.parse(em) < Date.parse(pedirAte));
  }

  test.each([['Pacific/Kiritimati', -840], ['Pacific/Pago_Pago', 660]])('em %s: limite no segundo certo, 14 dias, virada de mês, de ano e 29 de fevereiro', async (fuso, diferenca) => {
    await sql(`alter database "${banco.nome}" set timezone = '${fuso}'`);
    try {
      const instantes = [
        '2026-12-27T17:59:59.999-03:00', '2026-12-27T18:00:00-03:00', '2026-12-31T17:59:59-03:00', '2026-12-31T18:00:00-03:00', '2026-12-31T23:59:59-03:00',
        '2027-01-01T00:00:00-03:00', '2027-01-31T17:59:59-03:00', '2027-02-14T12:00:00-03:00', '2027-04-30T23:30:00-03:00', '2028-02-28T17:59:59-03:00', '2028-02-28T18:00:00-03:00',
      ];
      for (const [dias, hora] of [[1, '18:00'], [0, '06:30'], [2, '23:59']]) {
        await sql('update configuracoes set limite_dias_antes = $1, limite_hora = $2', [dias, hora]);
        const { saida, ...onde } = await rodar(fuso, instantes.map((em) => ({ em })));
        expect(onde).toEqual({ fuso: diferenca, banco: fuso });
        expect(saida).toEqual(instantes.map((em) => esperadas(em, dias, hora)));
      }
      await sql("update configuracoes set limite_dias_antes = 1, limite_hora = '18:00'");
      const { saida } = await rodar(fuso, [
        { em: '2026-12-31T17:59:59.999-03:00', data: '2027-01-01' }, { em: '2026-12-31T18:00:00-03:00', data: '2027-01-01' },
        { em: '2026-12-31T23:59:59-03:00', data: '2027-01-14' }, { em: '2026-12-31T23:59:59-03:00', data: '2027-01-15' },
        { em: '2027-01-01T00:00:00-03:00', data: '2027-01-15' }, { em: '2028-02-28T17:59:59-03:00', data: '2028-02-29' },
        { em: '2028-02-28T18:00:00-03:00', data: '2028-02-29' }, { em: '2027-02-28T10:00:00-03:00', data: '2027-02-28' }, { em: '2027-02-28T10:00:00-03:00', data: '2027-02-27' },
        { em: '2027-02-20T10:00:00-03:00', data: '2027-02-29' },
      ]);
      const acabou = (dia) => ['HORARIO_LIMITE', `O horário para pedir para ${dia} acabou. Escolha outra data.`];
      expect(saida).toEqual([
        ['ok', '2027-01-01'], acabou('01/01'), ['ok', '2027-01-14'], ['DATA_INVALIDA', 'Escolha uma data até 14/01.'], ['ok', '2027-01-15'],
        ['ok', '2028-02-29'], acabou('29/02'), acabou('28/02'), acabou('27/02'), ['CAMPO_INVALIDO', 'Os dados enviados estão com erro.'],
      ]);
      expect((await sql('select distinct data_entrega::text as d from notas order by 1')).map((n) => n.d)).toEqual(['2027-01-01', '2027-01-14', '2027-01-15', '2028-02-29']);
    } finally {
      await sql(`alter database "${banco.nome}" reset timezone`);
    }
  }, 30000);
});

describe('preço, quantidade e total', () => {
  test('preço que subiu, desceu, passou a existir ou virou zero: recusa uma vez, e reenviar o mesmo pedido grava o do banco', async () => {
    for (const [produto, visto, novo] of [['Tomate', 7500, 8000], ['Batata', 450, 449], ['Rúcula', undefined, 300], ['Rúcula', 300, 0]]) {
      relogio.agora += 60_000;
      await precificar(produto, novo);
      const dados = corpo({ itens: [item(produto, 2, visto)] });
      const antes = await contar();
      for (let vez = 0; vez < 2; vez += 1) {
        const res = await enviar(dados);
        expect([...erroDe(res), res.body.error.message]).toEqual([409, 'PRECO_MUDOU', 'itens', `O preço mudou: ${produto}. Confira o valor e envie de novo.`]);
      }
      expect(await contar()).toEqual(antes);
      const res = await enviar({ ...dados, itens: [item(produto, 2, novo)] });
      expect([res.status, res.body.data.repetido, res.body.data.pedido.totalCentavos, res.body.data.pedido.itensSemPreco]).toEqual([201, false, novo * 2, 0]);
      expect(await sql('select preco_unitario from pedido_itens where pedido_id = $1', [dados.id])).toEqual([{ preco_unitario: (novo / 100).toFixed(2) }]);
    }
  });

  test('preço do futuro não vale antes da hora e vale no instante marcado', async () => {
    await precificar('Tomate', 9000, INICIO + 60_000);
    relogio.agora = INICIO + 59_999;
    expect(codigo(await enviar(corpo()))).toBe('ok');
    relogio.agora = INICIO + 60_000;
    expect(codigo(await enviar(corpo()))).toBe('PRECO_MUDOU');
    expect(codigo(await enviar(corpo({ itens: [item('Tomate', 1, 9000)] })))).toBe('ok');
  });

  test('RN57: todas as unidades, inclusive uma nova e uma com nome parecido, recusam quebrada; só a marcada aceita', async () => {
    expect((await pessoas.admin.chamar('post', '/unidades', { nome: 'Kg novo', aceitaFracao: true })).body.error.code).toBe('CAMPO_DESCONHECIDO');
    expect((await pessoas.admin.chamar('post', '/unidades', { nome: 'Quilograma' })).status).toBe(201);
    const unidades = await sql('select nome, aceita_fracao from unidades order by nome');
    try {
      expect(unidades.filter((u) => u.aceita_fracao).map((u) => u.nome)).toEqual(['Kg']);
      expect(unidades.length).toBeGreaterThanOrEqual(8);
      for (const { nome } of unidades) {
        await criarItem(`Em ${nome}`, nome, 100);
        const res = await enviar(corpo({ itens: [item(`Em ${nome}`, 2.5, 100)] }));
        if (nome === 'Kg') expect(res.body.data.pedido.itens[0].quantidade).toBe(2.5);
        else expect([...erroDe(res), res.body.error?.message]).toEqual([400, 'QUANTIDADE_INTEIRA', 'itens', `Use número inteiro em: Em ${nome} (${nome}).`]);
        expect(codigo(await enviar(corpo({ itens: [item(`Em ${nome}`, 2, 100)] })))).toBe('ok');
      }
    } finally {
      await sql("truncate produtos, notas cascade; delete from unidades where nome = 'Quilograma'");
    }
  });

  test('números que o JSON deixa passar: 1e999, muito pequeno, 4 casas, lista e verdadeiro são recusados', async () => {
    const cru = (quantidade) =>
      pessoas.A.chamar('post', '/pedidos', JSON.stringify(corpo({ itens: [item('Batata', 'QTD', 450)] })).replace('"QTD"', quantidade), { 'Content-Type': 'application/json' });
    for (const quantidade of ['1e999', '-0', '0.0001', '0.0005', '1.0001', '99999.9991', '100000', '[2]', 'true', '{}', 'null', '"2"']) {
      expect([quantidade, ...erroDe(await cru(quantidade))]).toEqual([quantidade, 400, 'CAMPO_INVALIDO', 'itens']);
    }
    expect(await contar()).toEqual(NADA);
    for (const [quantidade, gravada] of [['0.001', '0.001'], ['99999.999', '99999.999'], ['1.10', '1.100'], ['25e-1', '2.500']]) {
      const res = await cru(quantidade);
      expect([quantidade, res.status]).toEqual([quantidade, 201]);
      expect(await sql('select qtd_pedida, qtd_entregue from pedido_itens where pedido_id = $1', [res.body.data.pedido.id])).toEqual([{ qtd_pedida: gravada, qtd_entregue: gravada }]);
    }
  });

  test('dois pedidos de 300 itens sorteados: envio, consulta, lista e notas_resumo iguais a uma conta feita com inteiros', async () => {
    let semente = 20261227;
    const sortear = (n) => (semente = (semente * 48271) % 2147483647) % n;
    const linhas = Array.from({ length: 300 }, (_, i) => ({ nome: `Sorteado ${i}`, centavos: i % 10 === 0 ? null : [0, 1, 99, 300, 333, 7510, 100001][sortear(7)] + sortear(3) }));
    const vinculados = await sql(
      `with p as (insert into produtos (nome) select unnest($1::text[]) returning id, nome)
       insert into produto_unidades (produto_id, unidade_id) select p.id, u.id from p, unidades u where u.nome = 'Kg'
       returning id, (select nome from p where p.id = produto_id) as nome`,
      [linhas.map((l) => l.nome)]
    );
    const idDe = new Map(vinculados.map((v) => [v.nome, v.id]));
    await sql(
      'insert into precos (produto_unidade_id, valor, valido_desde, definido_por) select v, c::numeric / 100, $3, $4 from unnest($1::uuid[], $2::bigint[]) as t(v, c)',
      [linhas.filter((l) => l.centavos !== null).map((l) => idDe.get(l.nome)), linhas.filter((l) => l.centavos !== null).map((l) => l.centavos), new Date(INICIO - 1000), ids.admin]
    );
    // Milésimos inteiros; meio centavo para cima.
    const conta = ({ milesimos, centavos }) => Number((BigInt(milesimos) * BigInt(centavos) + 500n) / 1000n);
    const totais = [];
    let meios = 0;
    for (let vez = 0; vez < 2; vez += 1) {
      const itens = linhas.map((l) => ({ ...l, milesimos: [125, 500, 5, 1005, 2500][sortear(5)] + (sortear(2) ? 0 : sortear(90000)) }));
      meios += itens.filter((l) => l.centavos !== null && (l.milesimos * l.centavos) % 1000 === 500).length;
      const pedido = await pedir({ itens: itens.map((l) => ({ produtoUnidadeId: idDe.get(l.nome), quantidade: l.milesimos / 1000, ...(l.centavos !== null && { precoCentavos: l.centavos }) })) });
      const comPreco = itens.filter((l) => l.centavos !== null);
      const total = comPreco.reduce((soma, l) => soma + conta(l), 0);
      totais.push(total);
      expect([pedido.quantosItens, pedido.totalCentavos, pedido.itensSemPreco]).toEqual([300, total, 30]);
      const porNome = Object.fromEntries(pedido.itens.map((i) => [i.nome, [i.quantidade, i.precoCentavos, i.subtotalCentavos]]));
      expect(porNome).toEqual(Object.fromEntries(itens.map((l) => [l.nome, [l.milesimos / 1000, l.centavos, l.centavos === null ? null : conta(l)]])));
      expect((await ver(pedido.id)).body.data.pedido.totalCentavos).toBe(total);
      expect((await pessoas.A2.chamar('get', '/pedidos')).body.data.pedidos.find((p) => p.id === pedido.id)).toMatchObject({ totalCentavos: total, itensSemPreco: 30, quantosItens: 300 });
    }
    // O sorteio passou por meio centavo, onde o arredondamento erra.
    expect(meios).toBeGreaterThan(20);
    const [resumo] = await sql("select (total * 100)::bigint::text as total, (saldo * 100)::bigint::text as saldo, pendencias::int, situacao_pagamento from notas_resumo");
    expect(resumo).toEqual({ total: String(totais[0] + totais[1]), saldo: String(totais[0] + totais[1]), pendencias: 60, situacao_pagamento: 'a_confirmar' });
  });
});

test('RN53 e RN55: mudar produto, unidade, conteúdo e preço não altera o pedido; o endereço segue o cadastro, e o próximo pedido usa o de agora na mesma nota', async () => {
  const antigo = await pedir({ itens: [item('Tomate', 2, 7500), item('Batata', 1.5, 450)] });
  await sql(`update produtos set nome = 'Tomate especial' where nome = 'Tomate'; update unidades set nome = 'Engradado' where nome = 'Caixa';
    update unidades set nome = 'Quilo' where nome = 'Kg'; update produto_unidades set conteudo = '22 kg'; update enderecos set descricao = 'Rua Nova' where descricao = 'Rua 1'`);
  try {
    await precificar('Tomate', 9900);
    await sql("update produtos set ativo = false where nome = 'Batata'");
    expect((await ver(antigo.id)).body.data.pedido).toEqual({ ...antigo, endereco: 'Rua Nova' });
    const novo = await pedir({ itens: [item('Tomate', 1, 9900)] });
    expect(novo.itens[0]).toMatchObject({ nome: 'Tomate especial', unidade: 'Engradado', conteudo: '22 kg', precoCentavos: 9900 });
    expect(novo.notaNumero).toBe(antigo.notaNumero);
    expect((await ver(antigo.id)).body.data.pedido.totalCentavos).toBe(15675);
  } finally {
    await sql("update unidades set nome = 'Caixa' where nome = 'Engradado'; update unidades set nome = 'Kg' where nome = 'Quilo'");
  }
});

describe('quem pode', () => {
  test('todas as rotas: sem sessão e cookie inventado, 401; equipe, 403; e não há outra forma de mexer em pedido', async () => {
    const { id, versao, itens } = await pedir({ observacao: 'segredo' });
    const antes = await contar();
    const mudar = [['put', `/pedidos/${id}`, { versao, itens: [{ id: itens[0].id, quantidade: 9 }] }], ['post', `/pedidos/${id}/cancelar`]];
    const rotas = [...mudar, ['get', '/inicio'], ['get', '/opcoes-de-entrega'], ['get', '/pedidos'], ['get', `/pedidos/${id}`], ['post', '/pedidos', corpo()], ['get', `/pedidos?clienteId=${lojas.A}`]];
    for (const [quem, esperado] of [['ninguem', [401, 'SEM_SESSAO', undefined]], ['falso', [401, 'SEM_SESSAO', undefined]], ['funcionario', [403, 'SEM_PERMISSAO', undefined]], ['admin', [403, 'SEM_PERMISSAO', undefined]]]) {
      for (const [metodo, url, dados] of rotas) {
        const res = await pessoas[quem].chamar(metodo, url, dados);
        expect([quem, metodo, url, ...erroDe(res)]).toEqual([quem, metodo, url, ...esperado]);
        expect(res.text).not.toMatch(/segredo|Rua|Tomate/);
      }
    }
    for (const [metodo, url] of [['put', '/pedidos'], ...['patch', 'delete'].flatMap((m) => [[m, '/pedidos'], [m, `/pedidos/${id}`]])]) {
      expect([metodo, url, (await pessoas.A.chamar(metodo, url, {})).status]).toEqual([metodo, url, 404]);
    }
    for (const Origin of ['', 'http://outro.exemplo', 'null']) expect(erroDe(await pessoas.A.chamar('post', '/pedidos', corpo(), { Origin }))).toEqual([403, 'ORIGEM_RECUSADA', undefined]);
    expect(await contar()).toEqual(antes);
  });

  test('B não alcança nada de A pela API nem pelo banco; cada barreira segura sozinha', async () => {
    const deA = await pedir({ observacao: 'segredo de A' });
    const deB = await pedir({ enderecoId: ruas.B1 }, 'B');
    const lidos = async (usuario) => {
      const tabelas = ['notas', 'notas_resumo', 'pedidos', 'pedido_itens', 'nota_historico', 'enderecos', 'clientes'];
      const contas = [];
      for (const tabela of tabelas) contas.push((await lerComo(banco.pool, usuario, (db) => db.query(`select count(*)::int as n from ${tabela}`))).rows[0].n);
      return contas;
    };
    expect(await lidos(ids.A)).toEqual([1, 1, 1, 1, 1, 2, 1]);
    expect(await lidos(ids.A2)).toEqual([1, 1, 1, 1, 1, 2, 1]);
    expect(await lidos(ids.B)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(await lidos(randomUUID())).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(await lidos(ids.admin)).toEqual([2, 2, 2, 2, 2, 3, 2]);
    for (const comando of ['update pedidos set observacao = null', 'delete from pedido_itens', 'delete from notas', "insert into pedidos (nota_id, criado_por) select id, id from notas"]) {
      await expect(lerComo(banco.pool, ids.A, (db) => db.query(comando))).rejects.toMatchObject({ code: expect.stringMatching(/^(42501|25006)$/) });
    }

    // Só o RLS: a consulta pedindo a loja errada.
    const errada = { clienteId: lojas.A };
    expect(await lerComo(banco.pool, ids.B, (db) => pedidoModel.buscar(db, { id: deA.id, ...errada }))).toBeFalsy();
    expect(await lerComo(banco.pool, ids.B, (db) => pedidoModel.listar(db, lojas.A))).toEqual([]);
    // Só a consulta: as políticas abertas.
    const politicas = await sql("select tablename, qual from pg_policies where policyname = 'ler' and tablename in ('notas', 'pedidos', 'pedido_itens', 'enderecos')");
    expect(politicas).toHaveLength(4);
    try {
      for (const { tablename } of politicas) await sql(`alter policy ler on ${tablename} using (true)`);
      expect(erroDe(await ver(deA.id, 'B'))).toEqual([404, 'PEDIDO_NAO_ENCONTRADO', undefined]);
      expect((await pessoas.B.chamar('get', '/pedidos')).body.data.pedidos.map((p) => p.id)).toEqual([deB.id]);
      expect((await pessoas.B.chamar('get', '/opcoes-de-entrega')).body.data.enderecos.map((e) => e.id)).toEqual([ruas.B1]);
    } finally {
      for (const { tablename, qual } of politicas) await sql(`alter policy ler on ${tablename} using (${qual})`);
    }
    expect(await lidos(ids.B)).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });

  test('nenhuma resposta, de sucesso ou de erro, traz documento, telefone, loja ou quem é a pessoa', async () => {
    const dados = corpo({ itens: [item('Tomate', 1, 7500), item('Rúcula', 1)] });
    const respostas = [
      await enviar(dados), await enviar(dados), await ver(dados.id, 'A2'), await pessoas.A2.chamar('get', '/pedidos'), await pessoas.A.chamar('get', '/opcoes-de-entrega'),
      await enviar(dados, 'B'), await enviar(corpo({ enderecoId: ruas.B1 })), await enviar(corpo({ itens: [item('Tomate', 1, 1)] })), await ver(dados.id, 'B'),
    ];
    expect(respostas.map((r) => r.status)).toEqual([201, 200, 200, 200, 200, 409, 404, 409, 404]);
    const campos = new Set();
    const andar = (valor) => {
      if (Array.isArray(valor)) valor.forEach(andar);
      else if (valor && typeof valor === 'object') for (const [campo, dentro] of Object.entries(valor)) andar((campos.add(campo), dentro));
    };
    respostas.forEach((r) => andar(r.body));
    expect([...campos].sort()).toEqual([
      'aceitaFracao', 'alterarAte', 'code', 'conteudo', 'criadoEm', 'data', 'dataEntrega', 'dataMudou', 'datas', 'descricao', 'editado', 'endereco', 'enderecos', 'entregueEm', 'error', 'field', 'fotos', 'id', 'itens', 'itensSemPreco', 'message',
      'motivoCancelamento', 'motivoDaRecusa', 'mudancas', 'nome', 'nomeDigitado', 'notaId', 'notaNumero', 'observacao', 'outrosPedidos', 'pedido', 'pedidos', 'pedirAte', 'pelaEquipe', 'podeAlterar', 'precoCentavos', 'produtoUnidadeId', 'quantidade', 'quantidadePedida', 'quantosItens', 'referencia', 'repetido',
      'situacao', 'subtotalCentavos', 'success', 'totalCentavos', 'unidade', 'versao',
    ]);
    for (const r of respostas) {
      expect(r.headers['cache-control']).toBe('no-store');
      for (const segredo of ['SEGREDO', 'Loja', 'Pessoa', '1098', '1097', ...Object.values(lojas), ...Object.values(ids)]) expect(r.text).not.toContain(segredo);
    }
  });

  test('pessoa desativada perde os pedidos na chamada seguinte; reativada, volta a ver', async () => {
    const { id } = await pedir({}, 'A2');
    await sql('update perfis set ativo = false where id = $1', [ids.A2]);
    try {
      for (const res of [await ver(id, 'A2'), await enviar(corpo(), 'A2')]) expect(erroDe(res)).toEqual([401, 'SEM_SESSAO', undefined]);
      expect((await ver(id)).status).toBe(200);
    } finally {
      await sql('update perfis set ativo = true where id = $1', [ids.A2]);
    }
    expect((await pessoas.A2.entrar('10970000001')).status).toBe(200);
    expect((await ver(id, 'A2')).status).toBe(200);
  });
});

test('31: com os dados de exemplo repetidos, cada cliente vê os próprios pedidos com o total da nota, e pede de novo', async () => {
  const outro = await criarBanco();
  let outroSistema;
  try {
    const config = { ...env.db, database: outro.nome };
    await criarExemplo(config);
    const { links } = await criarExemplo(config, { linksParaTodas: true });
    outroSistema = await ligar(outro);
    const daNota = new Map((await outro.pool.query('select numero::int, status, (total * 100)::bigint::int as total, pendencias::int from notas_resumo')).rows.map((n) => [n.numero, n]));
    let vistos = 0;
    for (const link of links.filter((l) => l.papel === 'cliente')) {
      const aparelho = outroSistema.navegador();
      expect((await aparelho.usar(link)).status).toBe(200);
      const { pedidos } = (await aparelho.chamar('get', '/pedidos')).body.data;
      vistos += pedidos.length;
      const somas = new Map();
      for (const { id, notaNumero, situacao, totalCentavos, itensSemPreco } of pedidos) {
        const { pedido } = (await aparelho.chamar('get', `/pedidos/${id}`)).body.data;
        expect(pedido.itens.every((i) => i.nome && i.unidade)).toBe(true);
        expect(pedido.itens.reduce((s, i) => s + (i.subtotalCentavos ?? 0), 0)).toBe(totalCentavos);
        const soma = somas.get(notaNumero) ?? { total: 0, pendencias: 0 };
        if (situacao !== 'cancelado') somas.set(notaNumero, { total: soma.total + totalCentavos, pendencias: soma.pendencias + itensSemPreco });
      }
      for (const [numero, soma] of somas) expect([numero, soma]).toEqual([numero, { total: daNota.get(numero).total, pendencias: daNota.get(numero).pendencias }]);

      const { datas, enderecos } = (await aparelho.chamar('get', '/opcoes-de-entrega')).body.data;
      const { produtoUnidadeId, precoCentavos } = (await aparelho.chamar('get', '/catalogo')).body.data.produtos.find((p) => p.disponivel).unidades[0];
      const novo = await aparelho.chamar('post', '/pedidos', {
        id: randomUUID(), dataEntrega: datas.at(-1).data, enderecoId: enderecos[0].id, itens: [{ produtoUnidadeId, quantidade: 1, ...(precoCentavos !== null && { precoCentavos }) }],
      });
      expect([novo.status, novo.body.error]).toEqual([201, undefined]);
    }
    expect(vistos).toBeGreaterThan(3);
  } finally {
    await outroSistema?.desligar();
    await outro.apagar();
  }
}, 30000);
