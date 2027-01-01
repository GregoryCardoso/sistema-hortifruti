const { CHAVE_DO_NOME } = require('./chaveDoNome');
const { mapRow } = require('./modelHelpers');

// Os itens com a nota, o cliente e o pedido deles. Quem usa escolhe quais notas.
const ITENS = `
  select i.id, i.produto_unidade_id, i.unidade_digitada_id, i.nome, i.unidade, i.observacao, i.situacao, i.qtd_entregue, n.cliente_id, c.nome as cliente,
         p.status = 'enviado' and n.status <> 'cancelada' as vale
  from notas n
  join clientes c on c.id = n.cliente_id
  join pedidos p on p.nota_id = n.id
  join pedido_itens i on i.pedido_id = p.id`;

// O que falta chegar das encomendas, por produto e unidade, de todos os fornecedores e datas. `nome` e `em` são os da mais recente. A tela Estoque também usa.
const ENCOMENDADO = `
       select e.produto_unidade_id, e.unidade_digitada_id, case when e.produto_unidade_id is null then ${CHAVE_DO_NOME} end as chave, sum(e.quantidade - a.chegou) as falta,
              (array_agg(e.nome order by e.encomendado_em desc, e.id))[1] as nome, max(e.encomendado_em) as em
       from encomendas e
       cross join lateral (
         select coalesce(sum(x.quantidade), 0) as chegou from encomenda_coletas x join coletas k on k.id = x.coleta_id where x.encomenda_id = e.id and k.anulado_em is null
       ) a
       where e.cancelado_em is null and e.quantidade > a.chegou
       group by 1, 2, 3`;

// A soma do que está em Pedidos: só nota aberta, sem `data` de todos os dias. Os "só desta vez" somam por nome e unidade.
// `a_chegar` é o que falta das encomendas daquele produto, de todos os fornecedores e datas.
// A linha `aguardando` traz em `total` quantos itens ficaram de fora. Em uma consulta só: um item resolvido no meio não pode sumir dos dois lugares.
async function somarPendentes(db, data = null) {
  const { rows } = await db.query(
    `with itens as (
       ${ITENS}
       where n.status = 'aberta' and ($1::date is null or n.data_entrega = $1)
     ), somados as (
       select * from itens where vale and situacao = 'ok' and qtd_entregue > 0
     ), por_produto as (
       select produto_unidade_id as id, sum(qtd_entregue) as total, count(distinct cliente_id)::int as clientes
       from somados where produto_unidade_id is not null group by produto_unidade_id
     ), escritos as (
       select min(id::text) as id, min(nome) as nome, ${CHAVE_DO_NOME} as chave, unidade_digitada_id, sum(qtd_entregue) as total, count(distinct cliente_id)::int as clientes
       from somados where produto_unidade_id is null group by ${CHAVE_DO_NOME}, unidade_digitada_id
     ), encomendado as (${ENCOMENDADO}
     )
     select 'produto' as tipo, x.id::text as id, d.nome, u.nome as unidade, u.id as unidade_id, v.conteudo, x.total, x.clientes, coalesce(c.falta, 0) as a_chegar
     from por_produto x
     join produto_unidades v on v.id = x.id
     join produtos d on d.id = v.produto_id
     join unidades u on u.id = v.unidade_id
     left join encomendado c on c.produto_unidade_id = x.id
     union all
     select 'escrito', x.id, x.nome, u.nome, u.id, null, x.total, x.clientes, coalesce(c.falta, 0)
     from escritos x
     join unidades u on u.id = x.unidade_digitada_id
     left join encomendado c on c.unidade_digitada_id = x.unidade_digitada_id and c.chave = x.chave
     union all
     select 'aguardando', null, null, null, null, null, count(*), 0, 0 from itens where vale and situacao = 'aguardando'`,
    [data]
  );
  return rows.map((row) => mapRow(row, { quantidade: ['total', 'a_chegar'] }));
}

// O último lançamento que vale. O corrigido e o errado têm a mesma hora (RN68).
const O_QUE_VALE = '(k.anulado_em is not null), k.lancado_em desc, k.id';

// O que foi lançado no dia, em São Paulo, por produto e unidade. O escrito à mão soma por nome e unidade. Soma em numeric.
// Cada lançamento traz o nome da época, e o da linha é o do último que vale. A marcação antiga zerada não aparece.
// Quem lançou só vai com `comAutores`, para o admin.
async function listar(db, { data, usuarioId, comAutores }) {
  const { rows } = await db.query(
    `with do_dia as (
       select *, case when produto_unidade_id is null then ${CHAVE_DO_NOME} end as chave, case when pedido_item_id is not null then unidade end as unidade_antiga
       from coletas
       where lancado_em >= $1::date::timestamp at time zone 'America/Sao_Paulo' and lancado_em < ($1::date + 1)::timestamp at time zone 'America/Sao_Paulo'
         and quantidade > 0
     ), por_linha as (
       select k.produto_unidade_id, k.unidade_digitada_id, (array_agg(k.id order by k.lancado_em, k.id))[1] as primeiro,
              (array_agg(k.nome order by ${O_QUE_VALE}))[1] as nome, (array_agg(k.unidade order by ${O_QUE_VALE}))[1] as unidade,
              (array_agg(k.conteudo order by ${O_QUE_VALE}))[1] as conteudo,
              coalesce(sum(k.quantidade) filter (where k.anulado_em is null), 0) as coletado,
              json_agg(json_build_object(
                'id', k.id, 'nome', k.nome, 'unidade', k.unidade, 'conteudo', k.conteudo, 'fornecedorId', k.fornecedor_id, 'fornecedor', f.nome, 'quantidade', k.quantidade::text, 'lancadoEm', k.lancado_em, 'meu', k.lancado_por = $2,
                'motivoAnulacao', k.motivo_anulacao${comAutores ? ", 'lancadoPor', autor.nome" : ''}
              ) order by k.lancado_em, k.anulado_em, k.id) as lancamentos
       from do_dia k
       left join fornecedores_da_coleta() f on f.id = k.fornecedor_id
       ${comAutores ? 'join perfis autor on autor.id = k.lancado_por' : ''}
       group by k.produto_unidade_id, k.unidade_digitada_id, k.chave, k.unidade_antiga
     )
     select case when x.produto_unidade_id is null then 'escrito' else 'produto' end as tipo, coalesce(x.produto_unidade_id, x.primeiro) as id,
            x.nome, x.unidade, x.conteudo, u.id as unidade_id, coalesce(u.aceita_fracao, false) as aceita_fracao, x.coletado, x.lancamentos
     from por_linha x
     left join produto_unidades v on v.id = x.produto_unidade_id
     left join unidades u on u.id = coalesce(v.unidade_id, x.unidade_digitada_id)`,
    [data, usuarioId]
  );
  return rows.map((row) => {
    const linha = mapRow(row, { quantidade: ['coletado'] });
    return { ...linha, lancamentos: linha.lancamentos.map((l) => ({ ...l, quantidade: Number(l.quantidade), lancadoEm: new Date(l.lancadoEm) })) };
  });
}

// O que a equipe pode saber dos fornecedores: a tabela é só do admin. Só funciona em leitura com usuário.
async function listarFornecedores(db) {
  const { rows } = await db.query('select id, nome from fornecedores_da_coleta() where ativo');
  return rows.map((row) => mapRow(row));
}

// Também o que está em falta, desativado ou retirado do produto.
async function buscarProduto(db, produtoUnidadeId) {
  const { rows } = await db.query(
    `select d.nome, u.nome as unidade, v.conteudo, u.aceita_fracao
     from produto_unidades v join produtos d on d.id = v.produto_id join unidades u on u.id = v.unidade_id
     where v.id = $1`,
    [produtoUnidadeId]
  );
  return mapRow(rows[0]);
}

// Um lançamento, para as escritas. A marcação antiga zerada é como se não existisse.
async function buscar(db, id) {
  const { rows } = await db.query(
    `select k.id, k.produto_unidade_id, k.unidade_digitada_id, k.nome, k.unidade, k.conteudo, k.fornecedor_id, f.nome as fornecedor, k.quantidade, k.lancado_em, k.lancado_por as autor_id, autor.nome as autor, k.motivo_anulacao
     from coletas k
     join perfis autor on autor.id = k.lancado_por
     left join fornecedores f on f.id = k.fornecedor_id
     where k.id = $1 and k.quantidade > 0`,
    [id]
  );
  return mapRow(rows[0], { quantidade: ['quantidade'] });
}

// Se este `id` é de uma correção, qual lançamento ela corrige e quem corrigiu (RN68).
async function buscarCorrecao(db, id) {
  const { rows } = await db.query('select n.corrige_id, e.anulado_por as corrigido_por_id from coletas n left join coletas e on e.id = n.corrige_id where n.id = $1', [id]);
  return mapRow(rows[0]);
}

// Diz se gravou. Com o mesmo `id` ao mesmo tempo, só o primeiro grava, e os outros esperam por ele.
async function lancar(db, { id, produtoUnidadeId = null, unidadeDigitadaId = null, nome, unidade, conteudo = null, fornecedorId, quantidade, usuarioId, lancadoEm, agora, corrigeId = null }) {
  const { rowCount } = await db.query(
    `insert into coletas (id, produto_unidade_id, unidade_digitada_id, nome, unidade, conteudo, fornecedor_id, quantidade, lancado_por, lancado_em, recebido_em, corrige_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     on conflict (id) do nothing`,
    [id, produtoUnidadeId, unidadeDigitadaId, nome, unidade, conteudo, fornecedorId, quantidade, usuarioId, lancadoEm, agora, corrigeId]
  );
  return rowCount > 0;
}

// Diz se anulou. Só a primeira vale. A segunda espera por ela e não muda nada.
async function anular(db, { id, motivo, usuarioId, agora }) {
  const { rowCount } = await db.query('update coletas set anulado_por = $2, anulado_em = $3, motivo_anulacao = $4 where id = $1 and anulado_em is null', [id, usuarioId, agora, motivo]);
  return rowCount > 0;
}

// Os itens do pedido marcados antes da v012, mesmo se desmarcados ou anulados depois: `coletas` aponta para eles, e o banco não os deixa sair.
async function listarMarcados(db, pedidoId) {
  const { rows } = await db.query('select k.pedido_item_id as id from coletas k join pedido_itens i on i.id = k.pedido_item_id where i.pedido_id = $1', [pedidoId]);
  return rows.map(({ id }) => id);
}

module.exports = { ENCOMENDADO, anular, buscar, buscarCorrecao, buscarProduto, lancar, listar, listarFornecedores, listarMarcados, somarPendentes };
