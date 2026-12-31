// Critério 25 da fatia 0.2, fora do `npm test` por ser lento. Rode na raiz: node backend/tests/volume.js
// Cria um banco temporário com um ano de uso (30 mil notas, 240 mil itens), mede as listas e o apaga.
require('./setup');
const { lerComo } = require('../src/config/transacao');
const notaModel = require('../src/models/notaModel');
const pedidoModel = require('../src/models/pedidoModel');
const coletaService = require('../src/services/coletaService');
const compraService = require('../src/services/compraService');
const entregaService = require('../src/services/entregaService');
const encomendaService = require('../src/services/encomendaService');
const exportacaoService = require('../src/services/exportacaoService');
const financeiroService = require('../src/services/financeiroService');
const fornecedorService = require('../src/services/fornecedorService');
const minhasEntregasService = require('../src/services/minhasEntregasService');
const minhasNotasService = require('../src/services/minhasNotasService');
const notaService = require('../src/services/notaService');
const pagamentoFornecedorService = require('../src/services/pagamentoFornecedorService');
const estoqueService = require('../src/services/estoqueService');
const pagamentoService = require('../src/services/pagamentoService');
const painelService = require('../src/services/painelService');
const precoService = require('../src/services/precoService');
const vendaPedraService = require('../src/services/vendaPedraService');
const { criarBanco } = require('./bancoTemporario');

const LIMITE_MS = 2000;
const LIMITE_DA_EXPORTACAO_MS = 5000;
const HOJE = "(now() at time zone 'America/Sao_Paulo')::date";

// 100 clientes, 100 notas por dia, de 298 dias atrás até amanhã. Dois pedidos de quatro itens por nota.
// 200 produtos em duas unidades, com um preço geral por dia no último ano, e vinte clientes com preço próprio em alguns.
const DADOS = `
  insert into clientes (nome, telefone) select 'c' || g, 'c' || g from generate_series(1, 100) g;
  insert into enderecos (cliente_id, descricao) select id, 'rua' from clientes;
  insert into perfis (nome, telefone, papel) values ('admin', 'admin', 'admin'), ('func', 'func', 'funcionario');
  insert into perfis (nome, telefone, papel, cliente_id) select nome, telefone, 'cliente', id from clientes;
  insert into notas (cliente_id, endereco_id, data_entrega, status, entregue_por, entregue_em)
    select e.cliente_id, e.id, ${HOJE} - d, case when d > 0 then 'entregue' else 'confirmada' end::status_nota,
           case when d > 0 then f.id end, case when d > 0 then (${HOJE} - d + time '09:00') at time zone 'America/Sao_Paulo' end
    from enderecos e cross join generate_series(-1, 298) d cross join (select id from perfis where papel = 'funcionario') f;
  -- algumas atrasadas
  update notas set status = 'em_rota', entregue_por = null, entregue_em = null where numero % 1000 = 0 and data_entrega < ${HOJE};
  insert into pedidos (nota_id, criado_por) select n.id, a.id from notas n cross join generate_series(1, 2) cross join (select id from perfis where papel = 'admin') a;
  insert into produtos (nome, categoria) select 'Produto ' || g, 'Categoria ' || g % 8 from generate_series(1, 200) g;
  insert into produto_unidades (produto_id, unidade_id, principal) select p.id, u.id, u.nome = 'Caixa' from produtos p cross join unidades u where u.nome in ('Caixa', 'Kg');
  insert into precos (produto_unidade_id, valor, valido_desde, definido_por)
    select v.id, 10 + d % 7, now() - d * interval '1 day', a.id from produto_unidades v cross join generate_series(1, 365) d cross join (select id from perfis where papel = 'admin') a;
  create temp table vinculo on commit preserve rows as
    select v.id, p.nome, u.nome as unidade, row_number() over (order by v.id) - 1 as n from produto_unidades v join produtos p on p.id = v.produto_id join unidades u on u.id = v.unidade_id;
  insert into precos (produto_unidade_id, cliente_id, valor, valido_desde, definido_por)
    select v.id, c.id, 9, now() - interval '30 days', a.id from vinculo v cross join (select id from clientes order by nome limit 20) c cross join (select id from perfis where papel = 'admin') a where v.n % 10 = 0;
  insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario)
    select p.id, v.id, v.nome, v.unidade, 2, 2, 12.50
    from (select id, row_number() over (order by id) as n from pedidos) p cross join generate_series(0, 3) g join vinculo v on v.n = (p.n * 7 + g * 101) % 400;
  -- as notas de amanhã ainda estão abertas, com todos os itens sem preço
  update notas set status = 'aberta' where data_entrega = ${HOJE} + 1;
  update pedido_itens i set preco_unitario = null from pedidos p join notas n on n.id = p.nota_id where p.id = i.pedido_id and n.status = 'aberta';
  -- nas de vinte clientes, também escritos à mão; o de um pedido de cada foi aceito só desta vez
  insert into pedido_itens (pedido_id, nome_digitado, unidade_digitada_id, nome, unidade, qtd_pedida, qtd_entregue, situacao)
    select p.id, 'jiló', u.id, 'jiló', u.nome, 2, 2, 'aguardando' from pedidos p join notas n on n.id = p.nota_id cross join (select id, nome from unidades where nome = 'Kg') u
    where n.status = 'aberta' and n.cliente_id in (select id from clientes order by nome limit 20);
  insert into pedido_itens (pedido_id, nome_digitado, unidade_digitada_id, nome, unidade, qtd_pedida, qtd_entregue)
    select (select p.id from pedidos p where p.nota_id = n.id limit 1), 'caqui', u.id, 'caqui', u.nome, 2, 2 from notas n cross join (select id, nome from unidades where nome = 'Kg') u
    where n.status = 'aberta' and n.cliente_id in (select id from clientes order by nome limit 20);
  -- um item em cada cinco foi ajustado pelo admin
  insert into nota_edicoes (nota_id, pedido_item_id, qtd_antes, qtd_depois, preco_antes, preco_depois, motivo, editado_por, editado_em)
    select p.nota_id, i.id, 2, 1, i.preco_unitario, i.preco_unitario, 'Faltou na lavoura', a.id, now()
    from (select *, row_number() over (order by id) as n from pedido_itens where situacao = 'ok') i join pedidos p on p.id = i.pedido_id
    cross join (select id from perfis where papel = 'admin') a where i.n % 5 = 0;
  update pedido_itens i set qtd_entregue = 1 where exists (select 1 from nota_edicoes x where x.pedido_item_id = i.id);
  -- três lançamentos por produto e unidade em cada dia, de três fornecedores, um em cada dez anulado, e vinte produtos escritos à mão
  insert into fornecedores (nome) select 'Fornecedor ' || g from generate_series(1, 50) g;
  create temp table quem on commit preserve rows as select id, row_number() over (order by nome) - 1 as n from fornecedores;
  insert into coletas (produto_unidade_id, unidade_digitada_id, nome, unidade, quantidade, fornecedor_id, lancado_por, lancado_em, anulado_por, anulado_em, motivo_anulacao)
    select x.id, x.unidade_id, x.nome, x.unidade, 1 + (x.n + d + g) % 7, f.id, p.id, ((${HOJE} - d)::timestamp + g * interval '1 minute') at time zone 'America/Sao_Paulo',
           case when (x.n + d + g) % 10 = 0 then p.id end, case when (x.n + d + g) % 10 = 0 then now() end, case when (x.n + d + g) % 10 = 0 then 'Quantidade errada' end
    from generate_series(0, 298) d cross join generate_series(0, 2) g
    cross join (select id, null::uuid as unidade_id, nome, unidade, n from vinculo union all
                select null, u.id, 'escrito ' || s, u.nome, 400 + s from generate_series(1, 20) s cross join unidades u where u.nome = 'Caixa') x
    join quem f on f.n = (x.n * 7 + g + d) % 50
    join perfis p on p.papel = case when g = 0 then 'admin' else 'funcionario' end::papel;
  -- vinte encomendas por dia no ano, abatidas pelos lançamentos do mesmo produto, e cem ainda a chegar. Todas com preço
  insert into encomendas (id, fornecedor_id, produto_unidade_id, nome, unidade, quantidade, encomendado_por, encomendado_em)
    select gen_random_uuid(), k.fornecedor_id, k.produto_unidade_id, k.nome, k.unidade, k.quantidade, a.id, k.lancado_em - interval '1 minute'
    from (select *, row_number() over (partition by (lancado_em at time zone 'America/Sao_Paulo')::date order by id) as n from coletas where produto_unidade_id is not null and anulado_em is null) k
    cross join (select id from perfis where papel = 'admin') a where k.n <= 20;
  insert into encomenda_coletas (encomenda_id, coleta_id, quantidade)
    select e.id, k.id, k.quantidade from encomendas e join coletas k on k.fornecedor_id = e.fornecedor_id and k.produto_unidade_id = e.produto_unidade_id and k.lancado_em = e.encomendado_em + interval '1 minute';
  insert into encomendas (id, fornecedor_id, produto_unidade_id, nome, unidade, quantidade, encomendado_por, encomendado_em)
    select gen_random_uuid(), f.id, v.id, v.nome, v.unidade, 100, a.id, now() - v.n * interval '1 minute' from vinculo v join quem f on f.n = v.n % 50 cross join (select id from perfis where papel = 'admin') a where v.n < 100;
  insert into encomenda_precos (encomenda_id, preco_unitario, definido_por) select id, 38, encomendado_por from encomendas;
  -- nove em cada dez lançamentos com preço de compra, um em cada cinco deles já trocado uma vez
  create temp table com_preco on commit preserve rows as
    select id, lancado_em, row_number() over (order by id) as n from coletas;
  insert into coleta_precos (coleta_id, preco_unitario, definido_por, definido_em, trocado_em)
    select k.id, 35, a.id, k.lancado_em, k.lancado_em + interval '1 minute' from com_preco k cross join (select id from perfis where papel = 'admin') a where k.n % 10 > 0 and k.n % 5 = 1;
  insert into coleta_precos (coleta_id, preco_unitario, definido_por, definido_em)
    select k.id, 38.55, a.id, k.lancado_em + interval '1 minute' from com_preco k cross join (select id from perfis where papel = 'admin') a where k.n % 10 > 0;
  -- dois pagamentos por semana a cada fornecedor, um em cada dez estornado
  insert into pagamentos_fornecedor (id, fornecedor_id, valor, metodo, pago_em, lancado_por, estornado_por, estornado_em, motivo_estorno)
    select gen_random_uuid(), f.id, 1000 + f.n + d, 'cheque', ${HOJE} - d, a.id,
           case when (f.n + d) % 10 = 0 then a.id end, case when (f.n + d) % 10 = 0 then now() end, case when (f.n + d) % 10 = 0 then 'Valor errado' end
    from quem f cross join generate_series(0, 298) d cross join (select id from perfis where papel = 'admin') a where d % 7 in (0, 3);
  insert into pagamentos (id, cliente_id, valor, metodo, recebido_por, recebido_em)
    select n.id, n.cliente_id, 100, 'pix', n.entregue_por, n.data_entrega from notas n where n.status = 'entregue';
  insert into pagamento_notas (pagamento_id, nota_id, valor_aplicado, aplicado_por) select id, id, 100, recebido_por from pagamentos;
  -- a primeira contagem de cada produto há um ano, a saída de cada nota, uma perda por produto a cada dez dias, 50 vendas na pedra por dia e 500 hoje
  insert into contagens (id, produto_unidade_id, nome, unidade, quantidade, contado_por, contado_em)
    select gen_random_uuid(), v.id, v.nome, v.unidade, 1000, a.id, now() - interval '320 days' from vinculo v cross join (select id from perfis where papel = 'admin') a;
  insert into nota_historico (nota_id, status_antes, status_depois, feito_por, feito_em)
    select n.id, x.antes::status_nota, x.depois::status_nota, a.id, n.data_entrega + x.hora from notas n cross join (select id from perfis where papel = 'admin') a
    cross join (values ('confirmada', 'em_rota', interval '8 hours'), ('em_rota', 'entregue', interval '9 hours')) x(antes, depois, hora) where n.status = 'entregue' or (n.status = 'em_rota' and x.depois = 'em_rota');
  insert into perdas (id, produto_unidade_id, nome, unidade, quantidade, lancado_por, lancado_em)
    select gen_random_uuid(), v.id, v.nome, v.unidade, 1, a.id, now() - d * interval '1 day' from vinculo v cross join generate_series(1, 298, 10) d cross join (select id from perfis where papel = 'admin') a;
  insert into vendas_pedra (id, data, valor_pix, vendido_por, vendida_em)
    select gen_random_uuid(), ${HOJE} - d, 30, f.id, now() - d * interval '1 day' from generate_series(0, 298) d cross join generate_series(1, 500) g cross join (select id from perfis where papel = 'funcionario') f where d = 0 or g <= 50;
  insert into venda_pedra_itens (venda_id, produto_unidade_id, nome, unidade, quantidade, preco_unitario)
    select s.id, v.id, v.nome, v.unidade, 1, 10 from (select id, row_number() over (order by id) as n from vendas_pedra) s cross join generate_series(0, 2) g join vinculo v on v.n = (s.n * 3 + g) % 400;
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
    const { rows: [{ nota }] } = await db.query('select nota_id as nota from pedidos where id = $1', [pedido]);
    // Preenche tudo de uma vez, no papel dono, e desfaz para a próxima medida.
    const admin = await pessoa('admin');
    const funcionario = await pessoa('func');
    const { rows: [{ id: notaDeHoje }] } = await db.query(`select id from notas where data_entrega = ${HOJE} limit 1`);
    const contexto = { pool, now: () => new Date() };
    let valorCentavos = 2000;
    async function lancarTudo() {
      const { precos } = await precoService.listar(contexto, admin);
      valorCentavos += 1;
      const inicio = performance.now();
      const { itensPreenchidos } = await precoService.lancar(contexto, admin, {
        precos: precos.map(({ produtoUnidadeId, precoCentavos }) => ({ produtoUnidadeId, valorCentavos, vistoCentavos: precoCentavos })),
      });
      const demorou = performance.now() - inicio;
      await db.query("update pedido_itens i set preco_unitario = null from pedidos p join notas n on n.id = p.nota_id where p.id = i.pedido_id and n.status = 'aberta'");
      return { linhas: itensPreenchidos, demorou };
    }
    // A soma da lista contra uma conta à parte: quantas linhas vêm depende do sorteio dos itens.
    const dia = async (dias) => (await db.query(`select (${HOJE} + $1::int)::text as dia`, [dias])).rows[0].dia;
    const [ontem, hoje, amanha] = [await dia(-1), await dia(0), await dia(1)];
    const coletadoNoDia = async (data) =>
      (await db.query("select sum(quantidade)::float as soma from coletas where (lancado_em at time zone 'America/Sao_Paulo')::date = $1 and anulado_em is null", [data])).rows[0].soma;
    const coleta = (id, papel, data) => async () => {
      const { linhas } = await coletaService.ver(contexto, { id, papel }, { data });
      if (linhas.length !== 420 || linhas.some(({ lancamentos }) => lancamentos.length !== 3)) return { length: `${linhas.length} linhas` };
      return { length: linhas.reduce((soma, linha) => soma + linha.coletado, 0) };
    };
    // O total do dia, em centavos, também contra uma conta à parte.
    const compras = (data) => async () => ({ length: (await compraService.ver(contexto, admin, { data })).fornecedores.reduce((soma, f) => soma + f.totalCentavos, 0) });
    const compradoNoDia = async (data) =>
      (
        await db.query(
          `select (sum(round(k.quantidade * p.preco_unitario, 2)) * 100)::float as total from coletas k join coleta_precos p on p.coleta_id = k.id and p.trocado_em is null
           where (k.lancado_em at time zone 'America/Sao_Paulo')::date = $1 and k.anulado_em is null`,
          [data]
        )
      ).rows[0].total;
    // O que falta pagar a todos, a um, e as listas do mês dele, em centavos, contra uma conta à parte sobre as linhas cruas.
    const { rows: [{ id: umFornecedor }] } = await db.query('select id from quem where n = 0');
    const faltaPagar = async (id) =>
      (
        await db.query(
          `select ((select sum(round(k.quantidade * p.preco_unitario, 2)) from coletas k join coleta_precos p on p.coleta_id = k.id and p.trocado_em is null
                    where k.anulado_em is null and ($1::uuid is null or k.fornecedor_id = $1))
                 - (select sum(valor) from pagamentos_fornecedor where estornado_em is null and ($1::uuid is null or fornecedor_id = $1))) * 100 as falta`,
          [id]
        )
      ).rows.map(({ falta }) => Number(falta))[0];
    const { rows: [{ noMes }] } = await db.query(
      `select ((select count(*) from coletas where fornecedor_id = $1 and to_char(lancado_em at time zone 'America/Sao_Paulo', 'YYYY-MM') = to_char(${HOJE} - 40, 'YYYY-MM'))
             + (select count(*) from pagamentos_fornecedor where fornecedor_id = $1 and to_char(pago_em, 'YYYY-MM') = to_char(${HOJE} - 40, 'YYYY-MM')))::int as "noMes"`,
      [umFornecedor]
    );
    // A pessoa dele, que só existe aqui: vê a mesma conta por função.
    const { rows: [{ id: doFornecedor }] } = await db.query("insert into perfis (nome, telefone, papel, fornecedor_id) values ('forn', 'forn', 'fornecedor', $1) returning id", [umFornecedor]);
    const entregasDele = (mes) => minhasEntregasService.ver(contexto, doFornecedor, { mes });
    const contaDele = (mes) => pagamentoFornecedorService.verConta(contexto, admin, umFornecedor, { mes });
    const { rows: [{ atrasadas }] } = await db.query(`select count(*)::int as atrasadas from notas where status = 'em_rota' and data_entrega < ${HOJE}`);
    const entregas = (id, papel) => async () => { const { emRota, paraSair, entreguesHoje } = await entregaService.ver(contexto, { id, papel }); return [...emRota, ...paraSair, ...entreguesHoje]; };
    const { rows: [{ paraEntregar, doFuncionario }] } = await db.query(
      `select count(*)::int as "paraEntregar", (count(*) filter (where data_entrega <= ${HOJE} + 1 and (status <> 'entregue' or data_entrega >= ${HOJE})))::int as "doFuncionario"
       from notas where status in ('confirmada', 'em_rota') or (status = 'entregue' and (entregue_em at time zone 'America/Sao_Paulo')::date = ${HOJE})`
    );
    const pendentes = (data) => async () => (await painelService.verPedidos(contexto, admin, { data })).clientes.flatMap(({ entregas }) => entregas).flatMap(({ pedidos }) => pedidos);
    const somados = (data) => async () => ({ length: (await painelService.somarPorProduto(contexto, admin, { data })).linhas.reduce((soma, linha) => soma + linha.total, 0) });
    const { rows: [{ pendente }] } = await db.query("select sum(i.qtd_entregue)::float as pendente from pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id where n.status = 'aberta' and i.situacao = 'ok'");
    // As notas do cliente, contra uma conta à parte. Cada uma recebeu 100, e o total passa disso.
    const dele = { usuarioId: await pessoa('c1'), clienteId: cliente };
    const minhas = (filtros) => async () => (await minhasNotasService.listar(contexto, dele, filtros)).notas;
    const { rows: entregues } = await db.query("select id from notas where cliente_id = $1 and status = 'entregue' order by data_entrega desc, numero", [cliente]);
    const { rows: [quantas] } = await db.query(
      `select ${['pago', 'parcial', 'pendente'].map((s) => `least(50, count(*) filter (where situacao_pagamento = '${s}'))::int as ${s}`).join()} from notas_resumo where cliente_id = $1 and status = 'entregue'`,
      [cliente]
    );
    // A primeira nota de amanhã, ainda aberta. O estoque de um produto, contra uma conta à parte sobre as linhas cruas.
    const { rows: [{ id: aberta }] } = await db.query("select id from notas where status = 'aberta' order by numero limit 1");
    const { rows: [{ id: umProduto }] } = await db.query('select id from vinculo where n = 5');
    const { rows: [{ noGalpao }] } = await db.query(
      `select (1000 + (select sum(quantidade) from coletas where produto_unidade_id = $1 and anulado_em is null) - (select sum(quantidade) from perdas where produto_unidade_id = $1)
               - (select sum(quantidade) from venda_pedra_itens where produto_unidade_id = $1)
               - (select sum(i.qtd_entregue) from pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id where i.produto_unidade_id = $1 and n.status in ('em_rota', 'entregue')))::float as "noGalpao"`,
      [umProduto]
    );
    const { rows: [{ emAberto }] } = await db.query("select (sum(saldo) * 100)::float as \"emAberto\" from notas_resumo where status = 'entregue'");
    const receber = (id, papel) => async () => ({ length: (await pagamentoService.listarAReceber(contexto, { id, papel })).clientes.reduce((soma, c) => soma + c.saldoCentavos, 0) });
    const vendas = (id, papel) => async () => (await vendaPedraService.listar(contexto, { id, papel }, {})).vendas;
    // `recebido_em` é a meia-noite de Londres do dia da entrega: em São Paulo, ainda é a véspera.
    const anteontem = await dia(-2);
    const { rows: [{ recebidos }] } = await db.query("select count(*)::int as recebidos from pagamentos where (recebido_em at time zone 'America/Sao_Paulo')::date = $1", [anteontem]);
    // Um mês cheio, já passado: as linhas dos quatro arquivos contra uma contagem à parte.
    const mesCheio = (await dia(-40)).slice(0, 7);
    const noMesCheio = (coluna) => `to_char(${coluna}, 'YYYY-MM') = '${mesCheio}'`;
    const emSaoPaulo = (coluna) => `${coluna} at time zone 'America/Sao_Paulo'`;
    const { rows: [{ exportadas }] } = await db.query(
      `select ((select count(*) from notas where status = 'entregue' and ${noMesCheio('data_entrega')})
             + (select count(*) from pagamentos where ${noMesCheio(emSaoPaulo('recebido_em'))})
             + (select count(*) from vendas_pedra where ${noMesCheio('data')})
             + (select count(*) from coletas k join coleta_precos x on x.coleta_id = k.id and x.trocado_em is null where k.anulado_em is null and ${noMesCheio(emSaoPaulo('k.lancado_em'))})
             + (select count(*) from pagamentos_fornecedor where ${noMesCheio('pago_em')})
             + (select count(*) from pagamentos_fornecedor where ${noMesCheio(emSaoPaulo('estornado_em'))}))::int as exportadas`
    );
    const exportarMes = async () => ({ length: (await exportacaoService.exportar(contexto, admin, { mes: mesCheio })).arquivos.reduce((soma, { linhas }) => soma + linhas, 0) });
    // O Financeiro em um mês e em um ano, em centavos, contra contas à parte sobre as linhas cruas.
    const { rows: [{ aPagar }] } = await db.query(
      `select (sum(greatest(coalesce(c.valor, 0) - coalesce(g.valor, 0), 0)) * 100)::float as "aPagar" from fornecedores f
       left join (select k.fornecedor_id as id, sum(round(k.quantidade * p.preco_unitario, 2)) as valor from coletas k join coleta_precos p on p.coleta_id = k.id and p.trocado_em is null where k.anulado_em is null group by 1) c on c.id = f.id
       left join (select fornecedor_id as id, sum(valor) as valor from pagamentos_fornecedor where estornado_em is null group by 1) g on g.id = f.id`
    );
    const doFinanceiro = [];
    for (const [nome, dias] of [['um mês', 30], ['um ano', 365]]) {
      const periodo = { inicio: await dia(-dias), fim: hoje };
      const { rows: [{ recebeu, vendeu }] } = await db.query(
        `select ((select coalesce(sum(valor), 0) from pagamentos where (recebido_em at time zone 'America/Sao_Paulo')::date between $1 and $2)
                + (select sum(valor_total) from vendas_pedra where data between $1 and $2)) * 100 as recebeu,
                ((select sum(round(i.qtd_entregue * i.preco_unitario, 2)) from pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id where n.status = 'entregue' and n.data_entrega between $1 and $2)
                + (select sum(round(i.quantidade * i.preco_unitario, 2)) from venda_pedra_itens i join vendas_pedra v on v.id = i.venda_id where v.data between $1 and $2)) * 100 as vendeu`,
        [periodo.inicio, periodo.fim]
      );
      doFinanceiro.push(
        [`resumo de ${nome}, admin (a pagar)`, admin, async () => ({ length: (await financeiroService.verResumo(contexto, admin, periodo)).aPagarCentavos }), aPagar],
        [`recebido por pessoa em ${nome}, admin (centavos)`, admin, async () => ({ length: (await financeiroService.verRecebidoPorPessoa(contexto, admin, periodo)).total.recebeu.totalCentavos }), Number(recebeu)],
        [`mais vendidos em ${nome}, admin (centavos)`, admin, async () => ({ length: (await financeiroService.verMaisVendidos(contexto, admin, periodo)).totalCentavos }), Number(vendeu)]
      );
    }
    const LISTA = `select * from notas_resumo where data_entrega = ${HOJE}`;
    // Depois da consulta, quantas linhas são esperadas e, se não for o comum, o limite de tempo. A consulta é um texto ou a função do model que a tela usa.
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
      ['minhas notas, cliente', dele.usuarioId, minhas({}), 50],
      ...['pago', 'parcial', 'pendente'].map((situacao) => [`minhas notas, ${situacao}, cliente`, dele.usuarioId, minhas({ situacao }), quantas[situacao]]),
      ['minhas notas, segunda página, cliente', dele.usuarioId, minhas({ depoisDe: entregues[49].id }), 50],
      ['uma nota do cliente', dele.usuarioId, async () => [await minhasNotasService.buscar(contexto, dele, entregues[0].id)], 1],
      ['preços do dia, admin', admin, async () => (await precoService.listar(contexto, admin)).precos, 400],
      ['só desta vez sem preço, admin', admin, (c) => pedidoModel.listarAvulsosSemPreco(c), 20],
      ['notas em andamento, admin', admin, async () => (await notaService.listar(contexto, admin, {})).notas, 100],
      ['todas as notas, admin', admin, async () => (await notaService.listar(contexto, admin, { status: 'todas' })).notas, 100],
      ['notas atrasadas, admin', admin, async () => (await notaService.listar(contexto, admin, { status: 'atrasadas' })).notas, atrasadas],
      ['pedidos pendentes, admin', admin, pendentes(), 200],
      ['pedidos pendentes de amanhã, admin', admin, pendentes(amanha), 200],
      ['somar por produto, admin (soma)', admin, somados(), pendente],
      ['somar por produto de amanhã, admin (soma)', admin, somados(amanha), pendente],
      ['painel de hoje, funcionário', funcionario, async () => (await painelService.ver(contexto, funcionario, {})).notas, 100],
      ['uma nota do dia, funcionário', funcionario, async () => [await painelService.buscarNota(contexto, funcionario, notaDeHoje)], 1],
      ['entregas, admin', admin, entregas(admin, 'admin'), paraEntregar],
      ['entregas, funcionário', funcionario, entregas(funcionario, 'funcionario'), doFuncionario],
      ['coleta de hoje, admin (soma)', admin, coleta(admin, 'admin', hoje), await coletadoNoDia(hoje)],
      ['coleta de hoje, funcionário (soma)', funcionario, coleta(funcionario, 'funcionario', hoje), await coletadoNoDia(hoje)],
      ['coleta de ontem, admin (soma)', admin, coleta(admin, 'admin', ontem), await coletadoNoDia(ontem)],
      ['coleta de ontem, funcionário (soma)', funcionario, coleta(funcionario, 'funcionario', ontem), await coletadoNoDia(ontem)],
      ['a buscar, funcionário', funcionario, async () => (await coletaService.ver(contexto, { id: funcionario, papel: 'funcionario' }, {})).aBuscar, 100],
      ['encomendas a chegar, admin', admin, async () => (await encomendaService.listar(contexto, admin, {})).encomendas, 100],
      ['encomendas encerradas, admin', admin, async () => (await encomendaService.listar(contexto, admin, { situacao: 'encerradas' })).encomendas, 100],
      ['compras sem preço, admin', admin, async () => (await compraService.ver(contexto, admin, {})).fornecedores.flatMap((f) => f.lancamentos), 200],
      ['compras de hoje, admin (centavos)', admin, compras(hoje), await compradoNoDia(hoje)],
      ['compras de ontem, admin (centavos)', admin, compras(ontem), await compradoNoDia(ontem)],
      ['fornecedores com o que falta pagar, admin (centavos)', admin, async () => ({ length: (await fornecedorService.listar(contexto, admin)).reduce((soma, f) => soma + f.faltaPagarCentavos, 0) }), await faltaPagar(null)],
      ['conta de um fornecedor, admin (centavos)', admin, async () => ({ length: (await contaDele()).faltaPagarCentavos }), await faltaPagar(umFornecedor)],
      ['conta de outro mês, admin (linhas)', admin, async () => { const { lancamentos, pagamentos } = await contaDele((await dia(-40)).slice(0, 7)); return [...lancamentos, ...pagamentos]; }, noMes],
      ['minhas entregas, fornecedor (centavos)', doFornecedor, async () => ({ length: (await entregasDele()).aReceberCentavos }), await faltaPagar(umFornecedor)],
      ['minhas entregas de outro mês, fornecedor (linhas)', doFornecedor, async () => { const { entregas: dele2, recebimentos } = await entregasDele((await dia(-40)).slice(0, 7)); return [...dele2, ...recebimentos]; }, noMes],
      ['opções da coleta, funcionário', funcionario, async () => (await coletaService.opcoes(contexto, { id: funcionario })).produtos, 200],
      ['a receber, admin (centavos)', admin, receber(admin, 'admin'), emAberto],
      ['a receber, funcionário (centavos)', funcionario, receber(funcionario, 'funcionario'), emAberto],
      ['recebidos de anteontem, admin', admin, async () => (await pagamentoService.listar(contexto, { id: admin, papel: 'admin' }, { data: anteontem })).pagamentos, recebidos],
      ['500 vendas na pedra de hoje, admin', admin, vendas(admin, 'admin'), 500],
      ['500 vendas na pedra de hoje, funcionário', funcionario, vendas(funcionario, 'funcionario'), 500],
      ['estoque, admin (um produto)', admin, async () => ({ length: (await estoqueService.ver(contexto, admin)).linhas.find(({ id }) => id === umProduto).galpao }), noGalpao],
      ['falta na nota, admin', admin, async () => [await estoqueService.verFaltaNaNota(contexto, admin, aberta)], 1],
      ['resumo financeiro do mês, admin', admin, `select * from resumo_financeiro(${HOJE} - 30, ${HOJE})`, 1],
      ['exportar um mês cheio, admin', admin, exportarMes, exportadas, LIMITE_DA_EXPORTACAO_MS],
      ...doFinanceiro,
      ['a receber no financeiro, admin (centavos)', admin, async () => ({ length: (await financeiroService.listarAReceber(contexto, admin)).totalCentavos }), emAberto],
      ['a pagar, admin (centavos)', admin, async () => ({ length: (await financeiroService.listarAPagar(contexto, admin)).totalCentavos }), aPagar],
      ['uma nota, admin', admin, async () => [await notaService.buscar(contexto, admin, nota)], 1],
    ];
    const informativas = [
      ['itens do dia, admin', await pessoa('admin'), `select i.* from pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id where n.data_entrega = ${HOJE}`, 800],
    ];
    // Logo depois da carga e depois do `analyze`, que em produção roda sozinho.
    for (const momento of ['sem analyze', 'com analyze']) {
      if (momento === 'com analyze') await db.query('analyze');
      const vezes = [await lancarTudo(), await lancarTudo(), await lancarTudo()];
      const certo = vezes.every(({ linhas, demorou }) => linhas === 800 && demorou <= LIMITE_MS);
      if (!certo) falhou = true;
      console.log(`${certo ? 'ok    ' : 'FALHOU'} ${momento} | lançar 400 preços: ${vezes.map((v) => Math.round(v.demorou)).join(', ')} ms, ${vezes.map((v) => v.linhas).join(', ')} itens preenchidos (esperados 800)`);
      for (const [i, [nome, usuario, sql, linhas, limite = LIMITE_MS]] of [...consultas, ...informativas].entries()) {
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
        const ok = obtidas === linhas && Math.max(...tempos) <= limite;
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
