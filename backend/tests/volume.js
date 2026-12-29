// Critério 25 da fatia 0.2, fora do `npm test` por ser lento. Rode na raiz: node backend/tests/volume.js
// Cria um banco temporário com um ano de uso (30 mil notas, 240 mil itens), mede as listas e o apaga.
require('./setup');
const { lerComo } = require('../src/config/transacao');
const notaModel = require('../src/models/notaModel');
const pedidoModel = require('../src/models/pedidoModel');
const { criarBanco } = require('./bancoTemporario');

const LIMITE_MS = 2000;
const HOJE = "(now() at time zone 'America/Sao_Paulo')::date";

// 100 clientes, 100 notas por dia, de 298 dias atrás até amanhã. Dois pedidos de quatro itens por nota.
const DADOS = `
  insert into clientes (nome, telefone) select 'c' || g, 'c' || g from generate_series(1, 100) g;
  insert into enderecos (cliente_id, descricao) select id, 'rua' from clientes;
  insert into perfis (nome, telefone, papel) values ('admin', 'admin', 'admin'), ('func', 'func', 'funcionario');
  insert into perfis (nome, telefone, papel, cliente_id) select nome, telefone, 'cliente', id from clientes;
  insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_por, entregue_em)
    select e.cliente_id, e.id, ${HOJE} - d, case when d > 0 then 'entregue' else 'confirmada' end::status_nota,
           case when d > 0 then f.id end, case when d > 0 then now() end
    from enderecos e cross join generate_series(-1, 298) d cross join (select id from perfis where papel = 'funcionario') f;
  -- algumas atrasadas
  update notas set status = 'em_rota', entregue_por = null, entregue_em = null where numero % 1000 = 0 and data_entrega < ${HOJE};
  insert into pedidos (nota_id, criado_por) select n.id, a.id from notas n cross join generate_series(1, 2) cross join (select id from perfis where papel = 'admin') a;
  insert into pedido_itens (pedido_id, nome_digitado, unidade_digitada_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario)
    select p.id, 'item', u.id, 'item', u.nome, 2, 2, 12.50 from pedidos p cross join generate_series(1, 4) cross join (select id, nome from unidades where nome = 'Kg') u;
  -- escritos à mão, nas notas de amanhã de vinte clientes, que ainda estão abertas
  update notas set status = 'aberta' where data_entrega = ${HOJE} + 1 and cliente_id in (select id from clientes order by nome limit 20);
  insert into pedido_itens (pedido_id, nome_digitado, unidade_digitada_id, nome, unidade, qtd_pedida, qtd_entregue, situacao)
    select p.id, 'jiló', u.id, 'jiló', u.nome, 2, 2, 'aguardando' from pedidos p join notas n on n.id = p.nota_id cross join (select id, nome from unidades where nome = 'Kg') u
    where n.status = 'aberta';
  insert into pagamentos (id, cliente_id, valor, metodo, recebido_por, recebido_em)
    select n.id, n.cliente_id, 200, 'pix', n.entregue_por, n.data_entrega from notas n where n.status = 'entregue';
  insert into pagamento_notas (pagamento_id, nota_id, valor_aplicado, aplicado_por) select id, id, 200, recebido_por from pagamentos;
`;

async function main() {
  const banco = await criarBanco();
  const { pool } = banco;
  let falhou = false;
  let db;
  try {
    db = await pool.connect();
    // Só a carga passa dos 10 s do pool. As medições usam o limite de verdade.
    await db.query('set statement_timeout = 0');
    await db.query({ text: DADOS, query_timeout: 600000 });
    const { rows } = await db.query('select (select count(*) from notas)::int as notas, (select count(*) from pedido_itens)::int as itens');
    console.log(rows[0]);

    const pessoa = async (telefone) => (await db.query('select id from perfis where telefone = $1', [telefone])).rows[0].id;
    const cliente = (await db.query("select id from clientes where nome = 'c1'")).rows[0].id;
    const pedido = (await db.query('select p.id from pedidos p join notas n on n.id = p.nota_id where n.cliente_id = $1 limit 1', [cliente])).rows[0].id;
    const LISTA = `select * from notas_resumo where data_entrega = ${HOJE}`;
    // O último de cada linha é quantas são esperadas. A consulta é um texto ou a função do model que a tela usa.
    const consultas = [
      ['lista do dia, admin', await pessoa('admin'), LISTA, 100],
      ['lista do dia, funcionário', await pessoa('func'), LISTA, 100],
      ['lista do dia, cliente', await pessoa('c1'), LISTA, 1],
      ['tudo que o funcionário vê', await pessoa('func'), 'select * from notas_resumo', 230],
      ['todas as notas do cliente', await pessoa('c1'), 'select * from notas_resumo', 300],
      ['pedidos do cliente', await pessoa('c1'), (c) => pedidoModel.listar(c, cliente), 50],
      ['próxima entrega do cliente', await pessoa('c1'), (c) => notaModel.listarProximas(c, cliente), 1],
      ['itens aguardando, admin', await pessoa('admin'), (c) => pedidoModel.listarAguardando(c), 40],
      ['um pedido do cliente', await pessoa('c1'), async (c) => [await pedidoModel.buscar(c, { id: pedido, clienteId: cliente })].filter(Boolean), 1],
    ];
    const informativas = [
      ['itens do dia, admin', await pessoa('admin'), `select i.* from pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id where n.data_entrega = ${HOJE}`, 800],
      ['resumo financeiro do mês, admin', await pessoa('admin'), `select * from resumo_financeiro(${HOJE} - 30, ${HOJE})`, 1],
    ];
    // Logo depois da carga e depois do `analyze`, que em produção roda sozinho.
    for (const momento of ['sem analyze', 'com analyze']) {
      if (momento === 'com analyze') await db.query('analyze');
      for (const [i, [nome, usuario, sql, linhas]] of [...consultas, ...informativas].entries()) {
        const tempos = [];
        let obtidas;
        try {
          for (let vez = 0; vez < 3; vez += 1) {
            const inicio = performance.now();
            obtidas = (await lerComo(pool, usuario, async (c) => (typeof sql === 'string' ? (await c.query(sql)).rows : sql(c)))).length;
            tempos.push(Math.round(performance.now() - inicio));
          }
        } catch (err) {
          obtidas = err.message;
        }
        const medida = i < consultas.length;
        const ok = obtidas === linhas && Math.max(...tempos) <= LIMITE_MS;
        if (medida && !ok) falhou = true;
        console.log(`${ok ? 'ok    ' : medida ? 'FALHOU' : 'aviso '} ${momento} | ${nome}: ${tempos.join(', ')} ms, ${obtidas} linhas (esperadas ${linhas})`);
      }
    }
  } finally {
    // Também com erro: apagar o banco espera esta conexão. Encerra, porque ela ficou com o limite de tempo mudado.
    db?.release(true);
    await banco.apagar();
  }
  if (falhou) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
