const { mapRow, paraCentavos, paraData, paraNumeric } = require('./modelHelpers');
const { FALTA_PRECO, FOTOS, itensDoPedido, lerFotos, lerItens } = require('./pedidoModel');

// O registro novo fica sempre depois dos anteriores, mesmo no mesmo milissegundo ou com o relógio do servidor atrasado.
const DEPOIS_DO_ULTIMO = "+ interval '1 microsecond'";

// Todas as não canceladas daquele lugar e dia, travadas. Quem esperou recebe o status de agora, e não o de antes da espera.
async function travarDoDia(db, { clienteId, enderecoId, dataEntrega }) {
  const { rows } = await db.query(
    `select id, status, repetida_no_dia from notas
     where cliente_id = $1 and endereco_id = $2 and data_entrega = $3 and status <> 'cancelada'
     order by numero
     for update`,
    [clienteId, enderecoId, dataEntrega]
  );
  return rows.map((row) => mapRow(row));
}

// Devolve o id, ou undefined se já há nota aberta ou confirmada daquele lugar e dia.
async function criar(db, { clienteId, enderecoId, dataEntrega, agora }) {
  const { rows } = await db.query(
    `insert into notas (cliente_id, endereco_id, data_entrega, criada_em) values ($1, $2, $3, $4)
     on conflict do nothing
     returning id`,
    [clienteId, enderecoId, dataEntrega, agora]
  );
  return rows[0]?.id;
}

// Quem espera aqui precisa ler de novo o que for conferir: a nota pode ter mudado durante a espera.
async function travar(db, id) {
  await db.query('select 1 from notas where id = $1 for update', [id]);
}

// As emitidas da lista, por ordem de número, a mesma de `travarDoDia`: em outra ordem, duas notas do mesmo dia e lugar (RN66) poderiam se travar.
async function travarParaSair(db, ids) {
  await db.query("select 1 from notas where id = any($1::uuid[]) and status = 'confirmada' order by numero for update", [ids]);
}

async function listarSituacao(db, ids) {
  const { rows } = await db.query('select id, numero, status, data_entrega from notas where id = any($1::uuid[]) order by numero', [ids]);
  return rows.map((row) => mapRow(row, { inteiro: ['numero'] }));
}

// Devolve só as que mudaram agora.
async function iniciarRota(db, ids) {
  const { rows } = await db.query("update notas set status = 'em_rota' where id = any($1::uuid[]) and status = 'confirmada' returning id", [ids]);
  return rows.map(({ id }) => id);
}

// Onde a nota é entregue. Só traz o que nunca muda: serve para saber o que travar.
async function buscarLugar(db, id) {
  const { rows } = await db.query('select cliente_id, endereco_id from notas where id = $1', [id]);
  return mapRow(rows[0]);
}

// As outras não canceladas do mesmo lugar, naquele dia. Só lê: quem emite já travou o endereço, e nenhuma aparece no meio.
async function listarOutras(db, { id, clienteId, enderecoId, dataEntrega }) {
  const { rows } = await db.query(
    `select id, numero, status, total from notas_resumo
     where cliente_id = $2 and endereco_id = $3 and data_entrega = $4 and status <> 'cancelada' and id <> $1
     order by numero`,
    [id, clienteId, enderecoId, dataEntrega]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['total'], inteiro: ['numero'] }));
}

// Sem `dataEntrega`, o dia e a marca de repetida ficam como estão.
async function confirmar(db, { id, confirmadaPor, agora, dataEntrega = null, repetidaNoDia = null }) {
  await db.query(
    `update notas set status = 'confirmada', confirmada_por = $2, confirmada_em = $3,
            data_entrega = coalesce($4, data_entrega), repetida_no_dia = coalesce($5, repetida_no_dia)
     where id = $1`,
    [id, confirmadaPor, agora, dataEntrega, repetidaNoDia]
  );
}

// Quem confirmou, e quando, continua em `nota_historico`.
async function reabrir(db, id) {
  await db.query("update notas set status = 'aberta', confirmada_por = null, confirmada_em = null where id = $1", [id]);
}

async function cancelar(db, { id, motivo }) {
  await db.query("update notas set status = 'cancelada', motivo_cancelamento = $2 where id = $1", [id, motivo]);
}

// `pedidoId` só no cancelamento de um pedido. `automatico` quando a mudança veio de outra ação da pessoa. As datas, só quando a emissão mudou o dia.
async function registrarStatus(db, { notaId, pedidoId = null, antes = null, depois, motivo = null, automatico = false, feitoPor, agora, dataAntes = null, dataDepois = null }) {
  await db.query(
    `insert into nota_historico (nota_id, pedido_id, status_antes, status_depois, motivo, automatico, feito_por, feito_em, data_antes, data_depois)
     values ($1, $2, $3, $4, $5, $6, $7, greatest($8::timestamptz, (select max(feito_em) ${DEPOIS_DO_ULTIMO} from nota_historico where nota_id = $1)), $9, $10)`,
    [notaId, pedidoId, antes, depois, motivo, automatico, feitoPor, agora, dataAntes, dataDepois]
  );
}

// RN08: o que mudou em um item, por quem e por quê.
async function registrarEdicao(db, { notaId, itemId, qtdAntes, qtdDepois, precoAntesCentavos = null, precoDepoisCentavos = null, motivo, editadoPor, agora }) {
  await db.query(
    `insert into nota_edicoes (nota_id, pedido_item_id, qtd_antes, qtd_depois, preco_antes, preco_depois, motivo, editado_por, editado_em)
     values ($1, $2, $3, $4, $5, $6, $7, $8, greatest($9::timestamptz, (select max(editado_em) ${DEPOIS_DO_ULTIMO} from nota_edicoes where pedido_item_id = $2)))`,
    [notaId, itemId, qtdAntes, qtdDepois, paraNumeric(precoAntesCentavos), paraNumeric(precoDepoisCentavos), motivo, editadoPor, agora]
  );
}

// As entregas ainda não feitas do dia mais próximo, também se já passou. Uma linha por nota: pode haver duas no mesmo endereço (RN66).
async function listarProximas(db, clienteId) {
  const { rows } = await db.query(
    `select r.data_entrega as data, e.descricao as endereco, r.status as situacao, r.total, r.pendencias::int as itens_sem_preco,
            (select count(*)::int from pedidos p where p.nota_id = r.id and p.status = 'enviado') as pedidos
     from notas_resumo r
     join enderecos e on e.id = r.endereco_id
     where r.cliente_id = $1 and r.status in ('aberta', 'confirmada', 'em_rota')
       and r.data_entrega = (select min(data_entrega) from notas where cliente_id = $1 and status in ('aberta', 'confirmada', 'em_rota'))
     order by r.numero`,
    [clienteId]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['total'] }));
}

// `notas_resumo` deixa vazia a situação da nota sem nenhum item valendo. Entregue, com total zero, ela é paga.
const SITUACAO_DA_ENTREGUE = "coalesce(s.situacao_pagamento, 'pago')";
const SITUACAO = "case when r.status = 'entregue' then coalesce(r.situacao_pagamento, 'pago') else r.situacao_pagamento end as situacao_pagamento";

// `pagamento` é uma lista de situações, só de nota entregue.
// `entregueEm` é o dia, em São Paulo, em que foi entregue: aí a ordem é a da hora da entrega.
// Para a equipe. Filtro vazio não filtra; `status` é uma lista, e sem `limite` vêm todas. Corta antes de juntar os totais, que custam por nota.
async function listar(db, { status = null, data = null, antesDe = null, clienteId = null, numero = null, entregueEm = null, pagamento = null, antigasPrimeiro, limite = null }) {
  const ordem = (nota) => `${entregueEm ? `${nota === 'n' ? 'n' : 'achadas'}.entregue_em, ` : ''}${nota}.data_entrega ${antigasPrimeiro ? 'asc' : 'desc'}, ${nota}.numero`;
  const { rows } = await db.query(
    `select r.id, r.numero, c.nome as cliente, coalesce(achadas.endereco_entregue, e.descricao) as endereco, r.data_entrega, r.status, r.total, r.saldo, ${SITUACAO}, r.pendencias::int as pendencias
     from (
       select n.id, n.entregue_em, n.endereco_entregue from notas n
       where ($1::status_nota[] is null or n.status = any($1)) and ($2::date is null or n.data_entrega = $2)
         and ($3::uuid is null or n.cliente_id = $3) and ($4::bigint is null or n.numero = $4)
         and ($6::date is null or n.data_entrega < $6)
         and ($7::date is null or (n.entregue_em >= $7::date::timestamp at time zone 'America/Sao_Paulo' and n.entregue_em < ($7::date + 1)::timestamp at time zone 'America/Sao_Paulo'))
         and ($8::text[] is null or (n.status = 'entregue' and (select ${SITUACAO_DA_ENTREGUE} from notas_resumo s where s.id = n.id) = any($8)))
       order by ${ordem('n')}
       limit $5
     ) achadas
     join notas_resumo r on r.id = achadas.id
     join clientes c on c.id = r.cliente_id
     join enderecos e on e.id = r.endereco_id
     order by ${ordem('r')}`,
    [status, data, clienteId, numero, limite, antesDe, entregueEm, pagamento]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['total', 'saldo'], inteiro: ['numero'] }));
}

// Os pedidos enviados de todas as notas abertas, com os itens, sem preço. Em uma consulta só: nenhuma nota vem pela metade.
// Aqui `quantidade` é a de agora: zero no item removido e no não atendido. `soDestaVez` é o escrito à mão que foi aceito fora do catálogo (RN22).
// `sem_preco` é quantos itens impedem a emissão por falta de preço (RN16).
async function listarPendentes(db) {
  const { rows } = await db.query(
    `select n.id as nota_id, n.numero, n.cliente_id, c.nome as cliente, e.descricao as endereco, n.data_entrega,
            (select count(*)::int from pedidos p join pedido_itens i on i.pedido_id = p.id where p.nota_id = n.id and ${FALTA_PRECO}) as sem_preco,
            json_agg(json_build_object(
              'id', p.id, 'criadoEm', p.criado_em, 'pelaEquipe', e_da_equipe(p.criado_por), 'observacao', p.observacao,
              'itens', (
                select json_agg(json_build_object(
                  'id', i.id, 'nome', i.nome, 'unidade', i.unidade, 'conteudo', i.conteudo, 'nomeDigitado', i.nome_digitado, 'observacao', i.observacao,
                  'quantidadePedida', i.qtd_pedida::text, 'quantidade', i.qtd_entregue::text, 'situacao', i.situacao,
                  'soDestaVez', i.situacao = 'ok' and i.produto_unidade_id is null
                ) order by i.id)
                from pedido_itens i where i.pedido_id = p.id
              )
            ) order by p.criado_em, p.id) as pedidos
     from notas n
     join clientes c on c.id = n.cliente_id
     join enderecos e on e.id = n.endereco_id
     join pedidos p on p.nota_id = n.id and p.status = 'enviado'
     where n.status = 'aberta'
     group by n.id, c.nome, e.descricao
     order by n.data_entrega, n.numero`
  );
  return rows.map((row) => {
    const nota = mapRow(row, { inteiro: ['numero'] });
    const lerItem = (item) => ({ ...item, quantidadePedida: Number(item.quantidadePedida), quantidade: Number(item.quantidade) });
    return { ...nota, pedidos: nota.pedidos.map((pedido) => ({ ...pedido, criadoEm: new Date(pedido.criadoEm), itens: (pedido.itens ?? []).map(lerItem) })) };
  });
}

// O histórico da nota `r`, em JSON, com quem fez cada passo.
const HISTORICO = `(
  select json_agg(json_build_object(
    'antes', h.status_antes, 'depois', h.status_depois, 'pedidoId', h.pedido_id, 'motivo', h.motivo, 'automatico', h.automatico, 'por', a.nome, 'em', h.feito_em,
    'dataAntes', h.data_antes, 'dataDepois', h.data_depois
  ) order by h.feito_em, h.id)
  from nota_historico h join perfis a on a.id = h.feito_por where h.nota_id = r.id
)`;

// O que entrou na nota `r`, em JSON, também o que foi estornado.
const PAGAMENTOS = `(
  select json_agg(json_build_object(
    'pagamentoId', g.id, 'valor', x.valor_aplicado::text, 'valorDoPagamento', g.valor::text, 'metodo', g.metodo, 'recebidoEm', g.recebido_em, 'recebidoPor', a.nome,
    'doCredito', x.uso_id is not null, 'em', x.aplicado_em, 'desfeitaEm', x.desfeita_em
  ) order by x.aplicado_em, x.id)
  from pagamento_notas x join pagamentos g on g.id = x.pagamento_id join perfis a on a.id = g.recebido_por where x.nota_id = r.id
)`;

// O mesmo para o cliente dela: só a parte aplicada nesta nota, sem id nem autor. Do pagamento mais antigo para o mais novo.
const PAGAMENTOS_DO_CLIENTE = `(
  select json_agg(json_build_object(
    'valor', x.valor_aplicado::text, 'metodo', g.metodo, 'recebidoEm', g.recebido_em, 'doCredito', x.uso_id is not null, 'desfeitaEm', x.desfeita_em, 'motivo', x.motivo_desfeita
  ) order by g.recebido_em, x.aplicado_em, x.id)
  from pagamento_notas x join pagamentos g on g.id = x.pagamento_id where x.nota_id = r.id
)`;

// Só do pedido `p` cancelado. Vazio se foi o cliente.
const DO_CLIENTE = `'pelaEquipe', e_da_equipe(p.criado_por),
                'motivoCancelamento', case when p.status = 'cancelado' then (select h.motivo from nota_historico h where h.nota_id = r.id and h.pedido_id = p.id) end,`;

// Só as entregues, da entrega mais nova para a mais antiga e, no mesmo dia, pelo número. `depoisDe` é a última já mostrada: { dataEntrega, numero }.
// Filtra pelo cliente mesmo com o RLS.
async function listarEntreguesDoCliente(db, { clienteId, situacao = null, depoisDe = null, limite }) {
  const { rows } = await db.query(
    `select r.id, r.numero, r.data_entrega, coalesce(r.endereco_entregue, e.descricao) as endereco, s.total, s.pago, s.saldo, ${SITUACAO_DA_ENTREGUE} as situacao_pagamento
     from (
       select n.id, n.numero, n.data_entrega, n.endereco_entregue, n.endereco_id from notas n
       where n.cliente_id = $1 and n.status = 'entregue'
         and ($2::text is null or n.id in (select s.id from notas_resumo s where s.cliente_id = $1 and s.status = 'entregue' and ${SITUACAO_DA_ENTREGUE} = $2))
         and ($3::date is null or n.data_entrega < $3 or (n.data_entrega = $3 and n.numero > $4::bigint))
       order by n.data_entrega desc, n.numero
       limit $5
     ) r
     join notas_resumo s on s.id = r.id
     join enderecos e on e.id = r.endereco_id
     order by r.data_entrega desc, r.numero`,
    [clienteId, situacao, depoisDe?.dataEntrega ?? null, depoisDe?.numero ?? null, limite]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['total', 'pago', 'saldo'], inteiro: ['numero'] }));
}

// O lugar da nota em `listarEntreguesDoCliente`. Depois de entregue, não muda mais.
async function buscarLugarNaLista(db, { id, clienteId }) {
  const { rows } = await db.query("select data_entrega, numero from notas where id = $1 and cliente_id = $2 and status = 'entregue'", [id, clienteId]);
  return mapRow(rows[0], { inteiro: ['numero'] });
}

// Uma nota, de qualquer cliente, com os pedidos e o histórico. Em uma consulta só: total e itens são do mesmo instante.
// O funcionário só lê o próprio perfil: com autores, os pedidos dos outros sumiriam sem erro. Para ele, `comAutores: false`, sem histórico.
// Com `clienteId`, só se for dele, com o que o cliente pode ver a mais: sempre junto de `comAutores: false`.
async function buscar(db, id, opcoes) {
  return (await buscarVarias(db, [id], opcoes))[0] ?? null;
}

// As mesmas, na ordem de `ids`. Várias em uma consulta só: o RLS relê todas as notas a cada consulta, e uma por uma demoraria segundos.
async function buscarVarias(db, ids, { comAutores = true, ...opcoes } = {}) {
  const doCliente = Object.hasOwn(opcoes, 'clienteId');
  if (doCliente && comAutores) throw new TypeError('A nota do cliente nunca vai com autores.');
  const { rows } = await db.query(
    `select r.id, r.numero, c.nome as cliente, coalesce(n.endereco_entregue, e.descricao) as endereco, e.referencia, n.entregue_em, ${FOTOS} as fotos, r.data_entrega, r.status, r.total, r.pago, r.saldo, ${SITUACAO}, r.pendencias::int as pendencias, r.motivo_cancelamento,
            (
              select json_agg(json_build_object(
                'id', p.id, 'versao', p.versao, 'criadoEm', p.criado_em, ${comAutores ? "'criadoPor', a.nome," : ''} ${doCliente ? DO_CLIENTE : ''} 'status', p.status, 'observacao', p.observacao, 'itens', ${itensDoPedido({ comAutor: comAutores })}
              ) order by p.criado_em, p.id)
              from pedidos p ${comAutores ? 'join perfis a on a.id = p.criado_por' : ''} where p.nota_id = r.id
            ) as pedidos,
            ${comAutores ? HISTORICO : 'null'} as historico, ${doCliente ? PAGAMENTOS_DO_CLIENTE : comAutores ? PAGAMENTOS : 'null'} as pagamentos
     from notas_resumo r
     join notas n on n.id = r.id
     join clientes c on c.id = r.cliente_id
     join enderecos e on e.id = r.endereco_id
     where r.id = any($1::uuid[]) ${doCliente ? 'and r.cliente_id = $2' : ''}
     order by array_position($1::uuid[], r.id)`,
    doCliente ? [ids, opcoes.clienteId] : [ids]
  );
  return rows.map((row) => {
    const nota = mapRow(row, { dinheiro: ['total', 'pago', 'saldo'], inteiro: ['numero'] });
    return {
      ...nota,
      fotos: lerFotos(nota.fotos),
      pedidos: (nota.pedidos ?? []).map((pedido) => ({ ...pedido, criadoEm: new Date(pedido.criadoEm), itens: lerItens(pedido.itens) })),
      historico: (nota.historico ?? []).map((passo) => ({ ...passo, em: new Date(passo.em) })),
      pagamentos: (nota.pagamentos ?? []).map(({ valor, valorDoPagamento, recebidoEm, em, desfeitaEm, ...um }) => ({
        ...um, valorCentavos: paraCentavos(valor), recebidoEm: paraData(recebidoEm), desfeitaEm: paraData(desfeitaEm),
        ...(!doCliente && { valorDoPagamentoCentavos: paraCentavos(valorDoPagamento), em: paraData(em) }),
      })),
    };
  });
}

module.exports = { buscar, buscarVarias, buscarLugar, buscarLugarNaLista, cancelar, confirmar, criar, iniciarRota, listar, listarEntreguesDoCliente, listarOutras, listarPendentes, listarProximas, listarSituacao, reabrir, registrarEdicao, registrarStatus, travar, travarDoDia, travarParaSair };
