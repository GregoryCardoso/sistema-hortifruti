// O dinheiro do cliente (RN25 a RN30). Saldo vem sempre de `notas_resumo`, e sobra, de `pagamentos_resumo`.
const { mapRow, paraCentavos, paraData, paraNumeric } = require('./modelHelpers');

// Mais fraca que `for update`: só faz esperar quem também mexe no dinheiro dele e quem está enviando um pedido.
async function travarCliente(db, id) {
  const { rows } = await db.query('select id, nome from clientes where id = $1 for no key update', [id]);
  return mapRow(rows[0]);
}

async function buscarCliente(db, id) {
  const { rows } = await db.query('select id, nome from clientes where id = $1', [id]);
  return mapRow(rows[0]);
}

async function listarNotas(db, ids) {
  const { rows } = await db.query('select id, numero, cliente_id, status from notas where id = any($1::uuid[]) order by numero', [ids]);
  return rows.map((row) => mapRow(row, { inteiro: ['numero'] }));
}

// Por número, a mesma ordem de quem trava várias notas.
async function travarNotas(db, ids) {
  await db.query('select 1 from notas where id = any($1::uuid[]) order by numero for update', [ids]);
}

// Da entrega mais antiga para a mais nova. Ler só depois da trava.
async function listarSaldos(db, ids) {
  const { rows } = await db.query('select id, numero, saldo from notas_resumo where id = any($1::uuid[]) order by data_entrega, numero', [ids]);
  return rows.map((row) => mapRow(row, { dinheiro: ['saldo'], inteiro: ['numero'] }));
}

// `false` se o `id` já existe.
async function criar(db, { id, clienteId, valorCentavos, metodo, usuarioId, agora }) {
  const { rowCount } = await db.query(
    `insert into pagamentos (id, cliente_id, valor, metodo, recebido_por, recebido_em) values ($1, $2, $3, $4, $5, $6)
     on conflict (id) do nothing`,
    [id, clienteId, paraNumeric(valorCentavos), metodo, usuarioId, agora]
  );
  return rowCount === 1;
}

// `partes`: quanto de cada pagamento entra em cada nota. Com `usoId`, veio do crédito.
async function aplicar(db, { partes, usoId = null, usuarioId, agora }) {
  await db.query(
    `insert into pagamento_notas (pagamento_id, nota_id, valor_aplicado, uso_id, aplicado_por, aplicado_em)
     select pagamento_id, nota_id, valor, $4, $5, $6 from unnest($1::uuid[], $2::uuid[], $3::numeric[]) as nova(pagamento_id, nota_id, valor)`,
    [partes.map((parte) => parte.pagamentoId), partes.map((parte) => parte.notaId), partes.map((parte) => paraNumeric(parte.valorCentavos)), usoId, usuarioId, agora]
  );
}

// O que o envio fez, também o que já foi desfeito. Sem o que veio depois, do crédito.
async function buscarFeito(db, id) {
  const { rows } = await db.query(
    `select p.id, p.cliente_id, p.recebido_por as autor_id, c.nome as cliente, p.valor, p.metodo::text as metodo, p.recebido_em,
            (select json_agg(json_build_object('numero', n.numero, 'valor', x.valor_aplicado::text) order by n.data_entrega, n.numero)
             from pagamento_notas x join notas n on n.id = x.nota_id where x.pagamento_id = p.id and x.uso_id is null) as notas
     from pagamentos p join clientes c on c.id = p.cliente_id where p.id = $1`,
    [id]
  );
  const feito = mapRow(rows[0], { dinheiro: ['valor'] });
  return feito && { ...feito, notas: (feito.notas ?? []).map(({ numero, valor }) => ({ numero, valorCentavos: paraCentavos(valor) })) };
}

// Um uso do crédito, pelo id dele. `null` se ainda não existe.
async function buscarUso(db, usoId) {
  const { rows } = await db.query(
    `select n.numero, n.cliente_id, x.aplicado_por as autor_id, sum(x.valor_aplicado) as valor
     from pagamento_notas x join notas n on n.id = x.nota_id
     where x.uso_id = $1
     group by n.id, x.aplicado_por
     order by n.data_entrega, n.numero`,
    [usoId]
  );
  if (rows.length === 0) return null;
  const linhas = rows.map((row) => mapRow(row, { dinheiro: ['valor'], inteiro: ['numero'] }));
  const [{ clienteId, autorId }] = linhas;
  return { clienteId, autorId, notas: linhas.map(({ numero, valorCentavos }) => ({ numero, valorCentavos })) };
}

// Os pagamentos com sobra, do mais antigo para o mais novo.
async function listarSobras(db, clienteId) {
  const { rows } = await db.query('select id, sobra from pagamentos_resumo where cliente_id = $1 and sobra > 0 order by recebido_em, id', [clienteId]);
  return rows.map((row) => mapRow(row, { dinheiro: ['sobra'] }));
}

// O que a equipe tem para receber, em todas as datas.
async function listarSaldosAReceber(db) {
  const { rows } = await db.query('select * from saldos_a_receber() order by cliente_id, ordem');
  return rows.map((row) => mapRow(row, { dinheiro: ['saldo'], inteiro: ['numero', 'ordem'] }));
}

async function listarCreditos(db) {
  const { rows } = await db.query(
    `select c.id, c.nome, sum(p.sobra) as credito from pagamentos_resumo p join clientes c on c.id = p.cliente_id
     where p.sobra > 0 group by c.id`
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['credito'] }));
}

// Para o Início do cliente.
async function somarDoCliente(db, clienteId) {
  const { rows } = await db.query(
    `select (select coalesce(sum(saldo), 0) from notas_resumo where cliente_id = $1 and status = 'entregue') as em_aberto,
            (select coalesce(sum(sobra), 0) from pagamentos_resumo where cliente_id = $1) as credito`,
    [clienteId]
  );
  return mapRow(rows[0], { dinheiro: ['em_aberto', 'credito'] });
}

// `dia` em São Paulo. Com `autorId`, só os que a pessoa recebeu; sem ele, com o nome de quem recebeu.
async function listarDoDia(db, { dia, autorId = null }) {
  const { rows } = await db.query(
    `select p.id, c.nome as cliente, p.valor, p.metodo::text as metodo, p.recebido_em, p.estornado_em ${autorId ? '' : ', a.nome as recebido_por'}
     from pagamentos p join clientes c on c.id = p.cliente_id ${autorId ? '' : 'join perfis a on a.id = p.recebido_por'}
     where p.recebido_em >= $1::date::timestamp at time zone 'America/Sao_Paulo' and p.recebido_em < ($1::date + 1)::timestamp at time zone 'America/Sao_Paulo'
       and ($2::uuid is null or p.recebido_por = $2)
     order by p.recebido_em desc, p.id`,
    [dia, autorId]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['valor'] }));
}

// Só para o admin, com autores.
async function buscar(db, id) {
  const { rows } = await db.query(
    `select p.id, p.cliente_id, c.nome as cliente, p.valor, p.metodo::text as metodo, p.recebido_em, a.nome as recebido_por, p.sobra,
            p.estornado_em, quem.nome as estornado_por, p.motivo_estorno,
            (select json_agg(json_build_object(
               'id', x.id, 'notaId', x.nota_id, 'numero', n.numero, 'valor', x.valor_aplicado::text, 'doCredito', x.uso_id is not null, 'por', q.nome, 'em', x.aplicado_em, 'desfeitaEm', x.desfeita_em
             ) order by x.aplicado_em, n.data_entrega, n.numero, x.id)
             from pagamento_notas x join notas n on n.id = x.nota_id join perfis q on q.id = x.aplicado_por where x.pagamento_id = p.id) as aplicacoes
     from pagamentos_resumo p join clientes c on c.id = p.cliente_id join perfis a on a.id = p.recebido_por left join perfis quem on quem.id = p.estornado_por
     where p.id = $1`,
    [id]
  );
  const pagamento = mapRow(rows[0], { dinheiro: ['valor', 'sobra'] });
  return pagamento && { ...pagamento, aplicacoes: (pagamento.aplicacoes ?? []).map(({ valor, em, desfeitaEm, ...uma }) => ({ ...uma, valorCentavos: paraCentavos(valor), em: paraData(em), desfeitaEm: paraData(desfeitaEm) })) };
}

// RN30: o pagamento e tudo o que saiu dele, com a mesma hora e o mesmo motivo. Nada é apagado.
async function estornar(db, { id, motivo, usuarioId, agora }) {
  await db.query('update pagamentos set estornado_por = $2, estornado_em = $3, motivo_estorno = $4 where id = $1 and estornado_em is null', [id, usuarioId, agora, motivo]);
  await db.query('update pagamento_notas set desfeita_por = $2, desfeita_em = $3, motivo_desfeita = $4 where pagamento_id = $1 and desfeita_em is null', [id, usuarioId, agora, motivo]);
}

module.exports = {
  aplicar, buscar, buscarCliente, buscarFeito, buscarUso, criar, estornar, listarCreditos, listarDoDia, listarNotas, listarSaldos, listarSaldosAReceber, listarSobras, somarDoCliente, travarCliente, travarNotas,
};
