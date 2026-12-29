const { mapRow, paraCentavos, paraNumeric } = require('./modelHelpers');

const MAIS_NOVOS = 50;
const LINHA = { dinheiro: ['total'], inteiro: ['nota_numero'] };

// O mesmo cálculo de `notas_resumo`: cada item arredondado antes da soma, e a mesma regra do que falta preço.
const SUBTOTAL = 'round(i.qtd_entregue * i.preco_unitario, 2)';
const COLUNAS = `
  p.id, p.criado_em, p.status, n.data_entrega, n.numero as nota_numero, n.status as nota_status, e.descricao as endereco,
  t.quantos_itens, t.total, t.itens_sem_preco`;
const TOTAIS = `
  cross join lateral (
    select count(*)::int as quantos_itens, coalesce(sum(${SUBTOTAL}), 0) as total,
           count(*) filter (where i.situacao = 'aguardando' or (i.qtd_entregue > 0 and i.preco_unitario is null))::int as itens_sem_preco
    from pedido_itens i where i.pedido_id = p.id
  ) t`;

// Filtra pelo cliente mesmo com o RLS: logo depois de gravar, quem lê é o papel dono.
async function listar(db, clienteId) {
  const { rows } = await db.query(
    `select ${COLUNAS}
     from (
       select p.* from pedidos p join notas n on n.id = p.nota_id
       where n.cliente_id = $1
       order by p.criado_em desc, p.id
       limit ${MAIS_NOVOS}
     ) p
     join notas n on n.id = p.nota_id
     join enderecos e on e.id = n.endereco_id
     ${TOTAIS}
     order by p.criado_em desc, p.id`,
    [clienteId]
  );
  return rows.map((row) => mapRow(row, LINHA));
}

// Em uma consulta só, para tudo ser do mesmo instante. Números em texto: dentro do JSON, numeric viraria número quebrado.
async function buscar(db, { id, clienteId }) {
  const { rows } = await db.query(
    `select ${COLUNAS}, p.observacao, p.versao,
            (
              select json_agg(json_build_object(
                'id', i.id, 'produtoUnidadeId', i.produto_unidade_id, 'nome', i.nome, 'unidade', i.unidade, 'conteudo', i.conteudo,
                'aceitaFracao', u.aceita_fracao, 'quantidade', i.qtd_entregue::text, 'preco', i.preco_unitario::text, 'subtotal', (${SUBTOTAL})::text))
              from pedido_itens i
              left join produto_unidades v on v.id = i.produto_unidade_id
              join unidades u on u.id = coalesce(v.unidade_id, i.unidade_digitada_id)
              where i.pedido_id = p.id
            ) as itens,
            (
              select json_agg(json_build_object('id', o.id, 'criadoEm', o.criado_em) order by o.criado_em, o.id)
              from pedidos o where o.nota_id = n.id and o.id <> p.id and o.status = 'enviado' and n.status <> 'cancelada'
            ) as outros_pedidos
     from pedidos p
     join notas n on n.id = p.nota_id
     join enderecos e on e.id = n.endereco_id
     ${TOTAIS}
     where p.id = $1 and n.cliente_id = $2`,
    [id, clienteId]
  );
  const pedido = mapRow(rows[0], LINHA);
  return (
    pedido && {
      ...pedido,
      itens: (pedido.itens ?? []).map(({ quantidade, preco, subtotal, ...item }) => ({
        ...item,
        quantidade: Number(quantidade),
        precoCentavos: paraCentavos(preco),
        subtotalCentavos: paraCentavos(subtotal),
      })),
      outrosPedidos: (pedido.outrosPedidos ?? []).map((outro) => ({ ...outro, criadoEm: new Date(outro.criadoEm) })),
    }
  );
}

// De qualquer cliente: serve só para saber se o id já foi usado e por quem.
async function buscarAutor(db, id) {
  const { rows } = await db.query('select criado_por from pedidos where id = $1', [id]);
  return rows[0]?.criado_por;
}

async function criar(db, { id, notaId, observacao, criadoPor, agora }) {
  await db.query('insert into pedidos (id, nota_id, observacao, criado_por, criado_em) values ($1, $2, $3, $4, $5)', [
    id,
    notaId,
    observacao,
    criadoPor,
    agora,
  ]);
}

async function criarItens(db, pedidoId, itens) {
  const coluna = (campo) => itens.map((item) => item[campo]);
  await db.query(
    `insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, conteudo, qtd_pedida, qtd_entregue, preco_unitario)
     select $1, produto_unidade_id, nome, unidade, conteudo, quantidade, quantidade, preco
     from unnest($2::uuid[], $3::text[], $4::text[], $5::text[], $6::numeric[], $7::numeric[])
       as novo(produto_unidade_id, nome, unidade, conteudo, quantidade, preco)`,
    [
      pedidoId,
      coluna('produtoUnidadeId'),
      coluna('nome'),
      coluna('unidade'),
      coluna('conteudo'),
      coluna('quantidade'),
      itens.map(({ precoCentavos }) => paraNumeric(precoCentavos)),
    ]
  );
}

// Pelo cliente também: o pedido de outro não é encontrado. O pedido nunca muda de nota.
// Ninguém desativa o cliente até o fim da transação. Trava o cliente antes da nota, como quem envia.
async function buscarNota(db, { id, clienteId }) {
  const { rows } = await db.query(
    `select n.id as nota_id, c.ativo as cliente_ativo
     from pedidos p join notas n on n.id = p.nota_id join clientes c on c.id = n.cliente_id
     where p.id = $1 and n.cliente_id = $2
     for share of c`,
    [id, clienteId]
  );
  return mapRow(rows[0]);
}

// Só depois de travar a nota dele.
async function travar(db, id) {
  await db.query('select 1 from pedidos where id = $1 for update', [id]);
}

async function guardarVersao(db, { pedidoId, conteudo, alteradoPor, agora }) {
  await db.query('insert into pedido_versoes (pedido_id, conteudo, alterado_por, alterado_em) values ($1, $2, $3, $4)', [
    pedidoId,
    conteudo,
    alteradoPor,
    agora,
  ]);
}

async function alterar(db, { id, observacao }) {
  await db.query('update pedidos set observacao = $2, versao = versao + 1 where id = $1', [id, observacao]);
}

// Deixa só os itens da lista, cada um com a quantidade dela. O que sai continua em `pedido_versoes`.
async function trocarItens(db, pedidoId, itens) {
  const ids = itens.map((item) => item.id);
  await db.query('delete from pedido_itens where pedido_id = $1 and id <> all($2::uuid[])', [pedidoId, ids]);
  await db.query(
    `update pedido_itens i set qtd_pedida = novo.quantidade, qtd_entregue = novo.quantidade
     from unnest($2::uuid[], $3::numeric[]) as novo(id, quantidade)
     where i.pedido_id = $1 and i.id = novo.id and i.qtd_entregue <> novo.quantidade`,
    [pedidoId, ids, itens.map((item) => item.quantidade)]
  );
}

async function cancelar(db, id) {
  await db.query("update pedidos set status = 'cancelado' where id = $1", [id]);
}

async function temEnviado(db, notaId) {
  const { rows } = await db.query("select exists (select 1 from pedidos where nota_id = $1 and status = 'enviado') as tem", [notaId]);
  return rows[0].tem;
}

module.exports = {
  alterar, buscar, buscarAutor, buscarNota, cancelar, criar, criarItens, guardarVersao, listar, temEnviado, travar, trocarItens,
};
