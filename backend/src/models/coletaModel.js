const { mapRow } = require('./modelHelpers');

// O dia do relógio do banco, que é o do RLS. Na mesma transação, é o mesmo instante das políticas.
async function lerHoje(db) {
  const { rows } = await db.query("select (now() at time zone 'America/Sao_Paulo')::date as hoje");
  return rows[0].hoje;
}

// Os itens com a nota, o cliente e o pedido deles. Quem usa escolhe quais notas.
const ITENS = `
  select i.id, i.produto_unidade_id, i.unidade_digitada_id, i.nome, i.unidade, i.observacao, i.situacao, i.qtd_entregue, n.cliente_id, c.nome as cliente,
         p.status = 'enviado' and n.status <> 'cancelada' as vale
  from notas n
  join clientes c on c.id = n.cliente_id
  join pedidos p on p.nota_id = n.id
  join pedido_itens i on i.pedido_id = p.id`;

// A soma do dia por produto e unidade, os avulsos um a um e os aguardando, com o que já foi coletado. Soma e diferença em numeric.
// Em uma consulta só: um item resolvido no meio não pode sumir dos dois blocos. O já coletado vem mesmo sem ninguém pedir mais.
async function listar(db, data) {
  const { rows } = await db.query(
    `with itens as (
       ${ITENS}
       where n.data_entrega = $1
     ), marcados as (
       select produto_unidade_id, pedido_item_id, qtd_coletada from coletas where data_entrega = $1
     ), por_produto as (
       select id, sum(total) as total, sum(coletado) as coletado
       from (
         select produto_unidade_id as id, qtd_entregue as total, 0 as coletado from itens where vale and situacao = 'ok'
         union all
         select produto_unidade_id, 0, qtd_coletada from marcados
       ) parcelas
       where id is not null
       group by id
     ), avulsos as (
       select i.*, case when i.vale then i.qtd_entregue else 0 end as total, coalesce(m.qtd_coletada, 0) as coletado
       from itens i left join marcados m on m.pedido_item_id = i.id
       where i.situacao = 'ok' and i.produto_unidade_id is null
     )
     select 'produto' as tipo, x.id, d.nome, u.nome as unidade, v.conteudo, null as cliente, null as observacao, x.total, x.coletado, x.total - x.coletado as falta
     from por_produto x
     join produto_unidades v on v.id = x.id
     join produtos d on d.id = v.produto_id
     join unidades u on u.id = v.unidade_id
     where x.total > 0 or x.coletado > 0
     union all
     select 'item', id, nome, unidade, null, cliente, observacao, total, coletado, total - coletado from avulsos where total > 0 or coletado > 0
     union all
     select 'aguardando', id, nome, unidade, null, cliente, observacao, qtd_entregue, 0, qtd_entregue from itens where vale and situacao = 'aguardando'`,
    [data]
  );
  return rows.map((row) => mapRow(row, { quantidade: ['total', 'coletado', 'falta'] }));
}

// A mesma conta de `chave_do_nome` (v006), que só as escritas podem executar. `porProduto.test.js` confere que as duas dão igual.
const CHAVE_DO_NOME = String.raw`trim(lower(regexp_replace(regexp_replace(normalize(nome, NFD), '[\u0300-\u036f]', '', 'g'), '\s+', ' ', 'g')))`;

// A soma do que está em Pedidos: só nota aberta, sem `data` de todos os dias. Os "só desta vez" somam por nome e unidade.
// A linha `aguardando` traz em `total` quantos itens ficaram de fora. Em uma consulta só, pelo mesmo motivo de `listar`.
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
       select min(id::text) as id, min(nome) as nome, unidade_digitada_id, sum(qtd_entregue) as total, count(distinct cliente_id)::int as clientes
       from somados where produto_unidade_id is null group by ${CHAVE_DO_NOME}, unidade_digitada_id
     )
     select 'produto' as tipo, x.id::text as id, d.nome, u.nome as unidade, v.conteudo, x.total, x.clientes
     from por_produto x
     join produto_unidades v on v.id = x.id
     join produtos d on d.id = v.produto_id
     join unidades u on u.id = v.unidade_id
     union all
     select 'escrito', x.id, x.nome, u.nome, null, x.total, x.clientes from escritos x join unidades u on u.id = x.unidade_digitada_id
     union all
     select 'aguardando', null, null, null, null, count(*), 0 from itens where vale and situacao = 'aguardando'`,
    [data]
  );
  return rows.map((row) => mapRow(row, { quantidade: ['total'] }));
}

async function contarAtrasadas(db, { antesDe, status }) {
  const { rows } = await db.query('select count(*)::int as quantas from notas where data_entrega < $1 and status = any($2::status_nota[])', [antesDe, status]);
  return rows[0].quantas;
}

// Também o que está em falta, desativado ou retirado do produto.
async function buscarProduto(db, produtoUnidadeId) {
  const { rows } = await db.query(
    `select d.nome, u.nome as unidade, u.aceita_fracao
     from produto_unidades v join produtos d on d.id = v.produto_id join unidades u on u.id = v.unidade_id
     where v.id = $1`,
    [produtoUnidadeId]
  );
  return mapRow(rows[0]);
}

// Só o aceito "só desta vez", com o dia da nota dele. Vale também com o pedido cancelado.
async function buscarAvulso(db, itemId) {
  const { rows } = await db.query(
    `select i.nome, i.unidade, u.aceita_fracao, n.data_entrega
     from pedido_itens i
     join unidades u on u.id = i.unidade_digitada_id
     join pedidos p on p.id = i.pedido_id
     join notas n on n.id = p.nota_id
     where i.id = $1 and i.situacao = 'ok' and i.produto_unidade_id is null`,
    [itemId]
  );
  return mapRow(rows[0]);
}

// Os itens do pedido que já foram marcados, mesmo se desmarcados depois: `coletas` aponta para eles, e o banco não os deixa sair.
async function listarMarcados(db, pedidoId) {
  const { rows } = await db.query('select k.pedido_item_id as id from coletas k join pedido_itens i on i.id = k.pedido_item_id where i.pedido_id = $1', [pedidoId]);
  return rows.map(({ id }) => id);
}

// Grava se no banco estiver o `visto` ou já o valor novo. Sem linha, está zero. Diz se gravou.
async function marcar(db, { data, produtoUnidadeId = null, itemId = null, coletado, visto, usuarioId, agora }) {
  const { rowCount } = await db.query(
    `insert into coletas as k (data_entrega, produto_unidade_id, pedido_item_id, qtd_coletada, atualizado_por, atualizado_em)
     select $1::date, $2::uuid, $3::uuid, $4::numeric, $6::uuid, $7::timestamptz
     where 0 in ($4::numeric, $5::numeric)
        or exists (select 1 from coletas where (data_entrega = $1 and produto_unidade_id = $2) or pedido_item_id = $3)
     on conflict ${itemId ? '(pedido_item_id)' : '(data_entrega, produto_unidade_id)'}
     do update set qtd_coletada = excluded.qtd_coletada, atualizado_por = excluded.atualizado_por, atualizado_em = excluded.atualizado_em
     where k.qtd_coletada in ($5, excluded.qtd_coletada)`,
    [data, produtoUnidadeId, itemId, coletado, visto, usuarioId, agora]
  );
  return rowCount > 0;
}

// O item "só desta vez" já marcado acompanha a nota que mudou de dia. A marca de produto é a soma do dia, de várias notas, e fica onde está.
async function mudarData(db, { notaId, data }) {
  await db.query(
    `update coletas k set data_entrega = $2
     from pedido_itens i join pedidos p on p.id = i.pedido_id
     where k.pedido_item_id = i.id and p.nota_id = $1`,
    [notaId, data]
  );
}

module.exports = { buscarAvulso, buscarProduto, contarAtrasadas, lerHoje, listar, listarMarcados, marcar, mudarData, somarPendentes };
