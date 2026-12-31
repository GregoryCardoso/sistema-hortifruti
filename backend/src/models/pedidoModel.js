const { mapRow, paraCentavos, paraNumeric } = require('./modelHelpers');
const { precoVigente } = require('./precoModel');

const MAIS_NOVOS = 50;
const LINHA = { dinheiro: ['total'], inteiro: ['nota_numero'] };

// O mesmo cálculo de `notas_resumo`: cada item arredondado antes da soma, e a mesma regra do que falta preço.
const SUBTOTAL = 'round(i.qtd_entregue * i.preco_unitario, 2)';
// Item a que falta preço e que pode recebê-lo, do catálogo ou não: `i`, `p` e `n` são o item, o pedido e a nota.
const FALTA_PRECO = "n.status = 'aberta' and p.status = 'enviado' and i.situacao = 'ok' and i.preco_unitario is null and i.qtd_entregue > 0";
const ITENS_DAS_NOTAS = 'pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id';
const COLUNAS = `
  p.id, p.criado_em, p.status, n.data_entrega, n.numero as nota_numero, n.status as nota_status, coalesce(n.endereco_entregue, e.descricao) as endereco,
  e_da_equipe(p.criado_por) as pela_equipe, t.quantos_itens, t.total, t.itens_sem_preco`;
const TOTAIS = `
  cross join lateral (
    select count(*) filter (where i.situacao = 'aguardando' or i.qtd_entregue > 0)::int as quantos_itens, coalesce(sum(${SUBTOTAL}), 0) as total,
           count(*) filter (where i.situacao = 'aguardando' or (i.qtd_entregue > 0 and i.preco_unitario is null))::int as itens_sem_preco
    from pedido_itens i where i.pedido_id = p.id
  ) t`;

// As fotos da entrega da nota `n`, sem o caminho do arquivo. Para ler com `lerFotos`.
const FOTOS = "(select json_agg(json_build_object('id', f.id, 'tiradaEm', f.tirada_em) order by f.tirada_em, f.id) from nota_fotos f where f.nota_id = n.id)";
const lerFotos = (fotos) => (fotos ?? []).map(({ id, tiradaEm }) => ({ id, tiradaEm: new Date(tiradaEm) }));

// Os itens do pedido `p`, em JSON, para ler com `lerItens`. Números em texto: dentro do JSON, numeric viraria número quebrado.
// Do item recusado, a quantidade é a pedida: a entregue é sempre zero. Quem fez cada mudança só vai com `comAutor`, para o admin.
const itensDoPedido = ({ comAutor = false } = {}) => `(
  select json_agg(json_build_object(
    'id', i.id, 'produtoUnidadeId', i.produto_unidade_id, 'nome', i.nome, 'unidade', i.unidade, 'conteudo', i.conteudo,
    'aceitaFracao', u.aceita_fracao, 'quantidadePedida', i.qtd_pedida::text, 'quantidade', (case when i.situacao = 'recusado' then i.qtd_pedida else i.qtd_entregue end)::text,
    'preco', i.preco_unitario::text, 'subtotal', (${SUBTOTAL})::text, 'situacao', i.situacao, 'nomeDigitado', i.nome_digitado, 'observacao', i.observacao,
    'mudancas', (
      select json_agg(json_build_object(
        'qtdAntes', x.qtd_antes::text, 'qtdDepois', x.qtd_depois::text, 'precoAntes', x.preco_antes::text, 'precoDepois', x.preco_depois::text, 'motivo', x.motivo,
        'em', x.editado_em${comAutor ? ", 'por', autor.nome" : ''}
      ) order by x.editado_em, x.id)
      from nota_edicoes x ${comAutor ? 'join perfis autor on autor.id = x.editado_por' : ''} where x.pedido_item_id = i.id
    )) order by i.id)
  from pedido_itens i
  left join produto_unidades v on v.id = i.produto_unidade_id
  join unidades u on u.id = coalesce(v.unidade_id, i.unidade_digitada_id)
  where i.pedido_id = p.id
)`;

function lerItens(itens) {
  return (itens ?? []).map(({ quantidadePedida, quantidade, preco, subtotal, mudancas: feitas, ...item }) => {
    const mudancas = (feitas ?? []).map(({ qtdAntes, qtdDepois, precoAntes, precoDepois, em, ...mudanca }) => ({
      ...mudanca, qtdAntes: Number(qtdAntes), qtdDepois: Number(qtdDepois), precoAntesCentavos: paraCentavos(precoAntes), precoDepoisCentavos: paraCentavos(precoDepois), em: new Date(em),
    }));
    return {
      ...item,
      quantidadePedida: Number(quantidadePedida),
      quantidade: Number(quantidade),
      precoCentavos: paraCentavos(preco),
      subtotalCentavos: paraCentavos(subtotal),
      motivoDaRecusa: item.situacao === 'recusado' ? (mudancas.at(-1)?.motivo ?? null) : null,
      editado: mudancas.length > 0,
      mudancas,
    };
  });
}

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

// Em uma consulta só, para tudo ser do mesmo instante. O motivo é o de quem cancelou este pedido, vazio se foi o cliente.
// Só do pedido que não foi cancelado vale o da nota: o texto automático dela, e o de depois, não explicam o outro.
// `data_pedida` é o dia da nota antes da primeira mudança feita depois do pedido. Voltou a ser o mesmo: não mudou.
async function buscar(db, { id, clienteId }) {
  const { rows } = await db.query(
    `select ${COLUNAS}, n.id as nota_id, p.observacao, p.versao, n.entregue_em, ${FOTOS} as fotos,
            case when p.status = 'cancelado' then (select h.motivo from nota_historico h where h.nota_id = n.id and h.pedido_id = p.id) else n.motivo_cancelamento end as motivo_cancelamento,
            ${itensDoPedido()} as itens,
            (select h.data_antes from nota_historico h where h.nota_id = n.id and h.data_antes is not null and h.feito_em >= p.criado_em order by h.feito_em, h.id limit 1) as data_pedida,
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
  if (!rows[0]) return null;
  const { dataPedida, ...pedido } = mapRow(rows[0], LINHA);
  return {
    ...pedido,
    dataMudou: dataPedida && dataPedida !== pedido.dataEntrega ? { de: dataPedida, para: pedido.dataEntrega } : null,
    itens: lerItens(pedido.itens),
    fotos: lerFotos(pedido.fotos),
    outrosPedidos: (pedido.outrosPedidos ?? []).map((outro) => ({ ...outro, criadoEm: new Date(outro.criadoEm) })),
  };
}

// De qualquer cliente: serve só para saber se o id já foi usado e por quem e para quem.
async function buscarAutor(db, id) {
  const { rows } = await db.query('select p.criado_por, n.cliente_id from pedidos p join notas n on n.id = p.nota_id where p.id = $1', [id]);
  return mapRow(rows[0]);
}

// Quem esperou a nota mudar de data já pediu para o dia novo: fica depois dessa mudança, e `buscar` não a mostra.
async function criar(db, { id, notaId, observacao, criadoPor, agora }) {
  await db.query(
    `insert into pedidos (id, nota_id, observacao, criado_por, criado_em)
     values ($1, $2, $3, $4, greatest($5::timestamptz, (select max(feito_em) + interval '1 microsecond' from nota_historico where nota_id = $2 and data_antes is not null)))`,
    [id, notaId, observacao, criadoPor, agora]
  );
}

// Os do catálogo e os escritos à mão. O escrito não tem produto nem preço.
async function criarItens(db, pedidoId, itens) {
  const coluna = (campo) => itens.map((item) => item[campo] ?? null);
  await db.query(
    `insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, conteudo, qtd_pedida, qtd_entregue, preco_unitario,
                               situacao, nome_digitado, unidade_digitada_id, observacao)
     select $1, produto_unidade_id, nome, unidade, conteudo, quantidade, quantidade, preco, situacao, nome_digitado, unidade_digitada_id, observacao
     from unnest($2::uuid[], $3::text[], $4::text[], $5::text[], $6::numeric[], $7::numeric[], $8::situacao_item[], $9::text[], $10::uuid[], $11::text[])
       as novo(produto_unidade_id, nome, unidade, conteudo, quantidade, preco, situacao, nome_digitado, unidade_digitada_id, observacao)`,
    [
      pedidoId,
      coluna('produtoUnidadeId'),
      coluna('nome'),
      coluna('unidade'),
      coluna('conteudo'),
      coluna('quantidade'),
      itens.map(({ precoCentavos }) => paraNumeric(precoCentavos)),
      coluna('situacao'),
      coluna('nomeDigitado'),
      coluna('unidadeDigitadaId'),
      coluna('observacao'),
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

// Onde está o pedido, de qualquer cliente. Só traz o que nunca muda: serve para saber o que travar, e o resto se lê depois da trava.
async function buscarOnde(db, id) {
  const { rows } = await db.query(
    `select p.id as pedido_id, p.nota_id, n.numero as nota_numero, n.data_entrega, n.cliente_id
     from pedidos p join notas n on n.id = p.nota_id where p.id = $1`,
    [id]
  );
  return mapRow(rows[0], { inteiro: ['nota_numero'] });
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
// O que tem registro em `nota_edicoes` nunca sai: vem na lista com zero, e `qtd_pedida` guarda o que foi pedido (RN09). O recusado e o já removido nem mudam.
async function trocarItens(db, pedidoId, itens) {
  const ids = itens.map((item) => item.id);
  await db.query(
    `delete from pedido_itens i where i.pedido_id = $1 and i.id <> all($2::uuid[]) and i.situacao <> 'recusado' and i.qtd_entregue > 0
       and not exists (select 1 from nota_edicoes x where x.pedido_item_id = i.id)`,
    [pedidoId, ids]
  );
  await db.query(
    `update pedido_itens i set qtd_entregue = novo.quantidade,
       qtd_pedida = case when exists (select 1 from nota_edicoes x where x.pedido_item_id = i.id) then i.qtd_pedida else novo.quantidade end
     from unnest($2::uuid[], $3::numeric[]) as novo(id, quantidade)
     where i.pedido_id = $1 and i.id = novo.id and i.situacao <> 'recusado' and i.qtd_entregue <> novo.quantidade`,
    [pedidoId, ids, itens.map((item) => item.quantidade)]
  );
}

// Escritos à mão que o admin ainda não resolveu, de todas as datas. Só em nota aberta: depois de confirmada não há nenhum (RN16).
async function listarAguardando(db) {
  const { rows } = await db.query(
    `select i.id, p.versao, i.nome, i.unidade_digitada_id as unidade_id, i.unidade, i.qtd_entregue as quantidade, i.observacao,
            c.nome as cliente, e.descricao as endereco, n.data_entrega, n.numero as nota_numero, p.criado_em as pedido_em, p.observacao as observacao_do_pedido
     from pedido_itens i
     join pedidos p on p.id = i.pedido_id
     join notas n on n.id = p.nota_id
     join clientes c on c.id = n.cliente_id
     join enderecos e on e.id = n.endereco_id
     where i.situacao = 'aguardando' and p.status = 'enviado' and n.status = 'aberta'
     order by n.data_entrega, p.criado_em, p.id, i.id`
  );
  return rows.map((row) => mapRow(row, { quantidade: ['quantidade'], inteiro: ['nota_numero'] }));
}

// Onde está o item, de qualquer cliente. Só traz o que nunca muda: serve para saber o que travar, e o resto se lê depois da trava.
async function buscarDoItem(db, itemId) {
  const { rows } = await db.query(
    `select i.pedido_id, p.nota_id, n.cliente_id, i.unidade_digitada_id as unidade_id
     from pedido_itens i join pedidos p on p.id = i.pedido_id join notas n on n.id = p.nota_id
     where i.id = $1`,
    [itemId]
  );
  return mapRow(rows[0]);
}

// Nome, unidade e conteúdo passam a ser os do catálogo (RN53). O que o cliente escreveu fica em `nome_digitado`.
async function ligarItem(db, id, { produtoUnidadeId, nome, unidade, conteudo, precoCentavos }) {
  await db.query(
    `update pedido_itens set situacao = 'ok', produto_unidade_id = $2, nome = $3, unidade = $4, conteudo = $5, preco_unitario = $6
     where id = $1`,
    [id, produtoUnidadeId, nome, unidade, conteudo, paraNumeric(precoCentavos)]
  );
}

async function aceitarItem(db, id) {
  await db.query("update pedido_itens set situacao = 'ok' where id = $1", [id]);
}

async function recusarItem(db, id) {
  await db.query("update pedido_itens set situacao = 'recusado', qtd_entregue = 0 where id = $1", [id]);
}

// Quantos esperam preço em cada produto e unidade do catálogo. Quem não tem nenhum não vem.
async function contarSemPreco(db) {
  const { rows } = await db.query(
    `select i.produto_unidade_id, count(*)::int as quantos from ${ITENS_DAS_NOTAS}
     where ${FALTA_PRECO} and i.produto_unidade_id is not null
     group by i.produto_unidade_id`
  );
  return rows.map((row) => mapRow(row));
}

// Os mesmos, do catálogo e avulsos, de todas as datas.
async function contarItensSemPreco(db) {
  const { rows } = await db.query(`select count(*)::int as quantos from ${ITENS_DAS_NOTAS} where ${FALTA_PRECO}`);
  return rows[0].quantos;
}

// Os aceitos "só desta vez", que não têm preço no catálogo.
async function listarAvulsosSemPreco(db) {
  const { rows } = await db.query(
    `select i.id, i.nome, i.unidade, i.qtd_entregue as quantidade, i.observacao, c.nome as cliente, n.data_entrega, n.numero as nota_numero
     from ${ITENS_DAS_NOTAS} join clientes c on c.id = n.cliente_id
     where ${FALTA_PRECO} and i.produto_unidade_id is null
     order by n.data_entrega, p.criado_em, p.id, i.id`
  );
  return rows.map((row) => mapRow(row, { quantidade: ['quantidade'], inteiro: ['nota_numero'] }));
}

// As notas que têm item destes produtos sem preço, travadas. Sempre por id, para dois lançamentos nunca esperarem um pelo outro.
async function travarNotasSemPreco(db, produtoUnidadeIds) {
  const { rows } = await db.query(
    `select n.id from notas n
     where n.status = 'aberta' and n.id in (
       select p.nota_id from ${ITENS_DAS_NOTAS} where ${FALTA_PRECO} and i.produto_unidade_id = any($1::uuid[])
     )
     order by n.id
     for update of n`,
    [produtoUnidadeIds]
  );
  return rows.map(({ id }) => id);
}

// RN13. Só depois de travar as notas, e com as mesmas condições de novo: enquanto esperava, o item ou a nota pode ter mudado.
// Cada item recebe o preço do cliente da nota dele (RN14). Devolve quantos foram preenchidos.
async function preencherPrecos(db, { notaIds, produtoUnidadeIds, agora }) {
  const { rowCount } = await db.query(
    `update pedido_itens alvo set preco_unitario = x.valor
     from ${ITENS_DAS_NOTAS}
     join produto_unidades v on v.id = i.produto_unidade_id
     ${precoVigente({ cliente: 'n.cliente_id', agora: '$3' })}
     where alvo.id = i.id and x.valor is not null and ${FALTA_PRECO} and n.id = any($1::uuid[]) and v.id = any($2::uuid[])`,
    [notaIds, produtoUnidadeIds, agora]
  );
  return rowCount;
}

async function definirPreco(db, id, precoCentavos) {
  await db.query('update pedido_itens set preco_unitario = $2 where id = $1', [id, paraNumeric(precoCentavos)]);
}

async function editarItem(db, id, { quantidade, precoCentavos }) {
  await db.query('update pedido_itens set qtd_entregue = $2, preco_unitario = $3 where id = $1', [id, quantidade, paraNumeric(precoCentavos)]);
}

async function cancelar(db, id) {
  await db.query("update pedidos set status = 'cancelado' where id = $1", [id]);
}

async function temEnviado(db, notaId) {
  const { rows } = await db.query("select exists (select 1 from pedidos where nota_id = $1 and status = 'enviado') as tem", [notaId]);
  return rows[0].tem;
}

module.exports = {
  FALTA_PRECO, FOTOS, aceitarItem, alterar, buscar, buscarAutor, buscarDoItem, buscarNota, buscarOnde, cancelar, contarItensSemPreco, contarSemPreco, criar, criarItens, definirPreco, editarItem, guardarVersao,
  itensDoPedido, lerFotos, lerItens, ligarItem, listar, listarAguardando, listarAvulsosSemPreco, preencherPrecos, recusarItem, temEnviado, travar, travarNotasSemPreco, trocarItens,
};
