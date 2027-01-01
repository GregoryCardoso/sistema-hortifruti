const { mapRow, paraCentavos, paraNumeric } = require('./modelHelpers');

// Quanto já chegou da encomenda `e`: só os lançamentos que valem.
const CHEGOU = `
  cross join lateral (
    select coalesce(sum(x.quantidade), 0) as chegou
    from encomenda_coletas x join coletas k on k.id = x.coleta_id
    where x.encomenda_id = e.id and k.anulado_em is null
  ) a`;

// O preço vem por subconsulta: com `left join`, e com estatísticas, o banco compara cada encomenda com todos os preços.
const CAMPOS = `e.id, f.nome as fornecedor, f.ativo as fornecedor_ativo, e.nome, e.unidade, e.conteudo, e.quantidade, a.chegou, e.quantidade - a.chegou as falta,
            e.cancelado_em, e.encomendado_em,
            (select y.preco_unitario from encomenda_precos y where y.encomenda_id = e.id and y.trocado_em is null) as preco`;
const DE = `from encomendas e
     join fornecedores f on f.id = e.fornecedor_id
     ${CHEGOU}`;
const NUMEROS = { dinheiro: ['preco'], quantidade: ['quantidade', 'chegou', 'falta'] };

// As abertas vêm da mais antiga para a mais nova, e as outras ao contrário. Sem `limite`, todas.
async function listar(db, { abertas, limite = null }) {
  const { rows } = await db.query(
    `select ${CAMPOS} ${DE}
     where (e.cancelado_em is null and e.quantidade > a.chegou) = $1
     order by e.encomendado_em ${abertas ? 'asc' : 'desc'}, e.id
     limit $2`,
    [abertas, limite]
  );
  return rows.map((row) => mapRow(row, NUMEROS));
}

// Em uma consulta só: o que chegou e a lista das chegadas são do mesmo instante.
async function buscar(db, id) {
  const { rows } = await db.query(
    `select ${CAMPOS}, e.encomendado_por as autor_id, autor.nome as autor, quem.nome as cancelado_por, e.motivo_cancelamento,
            (select json_agg(json_build_object(
               'lancamentoId', k.id, 'quantidade', x.quantidade::text, 'lancadoEm', k.lancado_em, 'lancadoPor', q.nome, 'motivoAnulacao', k.motivo_anulacao
             ) order by k.lancado_em, k.anulado_em, k.id)
             from encomenda_coletas x join coletas k on k.id = x.coleta_id join perfis q on q.id = k.lancado_por where x.encomenda_id = e.id) as chegadas,
            (select json_agg(json_build_object('preco', y.preco_unitario::text, 'por', q.nome, 'em', y.trocado_em) order by y.definido_em desc, y.trocado_em desc)
             from encomenda_precos y join perfis q on q.id = y.definido_por where y.encomenda_id = e.id and y.trocado_em is not null) as precos_anteriores
     ${DE}
     join perfis autor on autor.id = e.encomendado_por
     left join perfis quem on quem.id = e.cancelado_por
     where e.id = $1`,
    [id]
  );
  const encomenda = mapRow(rows[0], NUMEROS);
  return (
    encomenda && {
      ...encomenda,
      chegadas: (encomenda.chegadas ?? []).map((c) => ({ ...c, quantidade: Number(c.quantidade), lancadoEm: new Date(c.lancadoEm) })),
      precosAnteriores: (encomenda.precosAnteriores ?? []).map(({ preco, por, em }) => ({ precoCentavos: paraCentavos(preco), por, em: new Date(em) })),
    }
  );
}

// Diz se gravou. Com o mesmo `id` ao mesmo tempo, só o primeiro grava, e os outros esperam por ele.
async function criar(db, { id, fornecedorId, produtoUnidadeId = null, unidadeDigitadaId = null, nome, unidade, conteudo = null, quantidade, usuarioId, agora }) {
  const { rowCount } = await db.query(
    `insert into encomendas (id, fornecedor_id, produto_unidade_id, unidade_digitada_id, nome, unidade, conteudo, quantidade, encomendado_por, encomendado_em)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (id) do nothing`,
    [id, fornecedorId, produtoUnidadeId, unidadeDigitadaId, nome, unidade, conteudo, quantidade, usuarioId, agora]
  );
  return rowCount > 0;
}

// Quem espera aqui precisa ler de novo o que for conferir.
async function travar(db, id) {
  await db.query('select 1 from encomendas where id = $1 for update', [id]);
}

// O preço anterior fica guardado. Chamar com a encomenda travada.
async function trocarPreco(db, { id, precoCentavos, usuarioId, agora }) {
  await db.query('update encomenda_precos set trocado_em = $2 where encomenda_id = $1 and trocado_em is null', [id, agora]);
  await db.query('insert into encomenda_precos (encomenda_id, preco_unitario, definido_por, definido_em) values ($1, $2, $3, $4)', [id, paraNumeric(precoCentavos), usuarioId, agora]);
}

async function cancelar(db, { id, motivo, usuarioId, agora }) {
  await db.query('update encomendas set cancelado_por = $2, cancelado_em = $3, motivo_cancelamento = $4 where id = $1', [id, usuarioId, agora, motivo]);
}

// O mesmo fornecedor, produto e unidade, em `encomendas` ou em `coletas`. O escrito à mão casa por nome e unidade, e nunca com o do catálogo.
const MESMO_PRODUTO = (t) => `${t}.fornecedor_id = $1 and (${t}.produto_unidade_id = $2 or (${t}.unidade_digitada_id = $3 and chave_do_nome(${t}.nome) = chave_do_nome($4)))`;
const doProduto = ({ fornecedorId, produtoUnidadeId = null, unidadeDigitadaId = null, nome }) => [fornecedorId, produtoUnidadeId, unidadeDigitadaId, nome];

// Todas as deste produto e fornecedor, da mais antiga para a mais nova, travadas até o fim da transação.
// Também as completas e as canceladas: assim, dois que mexem no mesmo produto sempre se esperam na primeira, e um vê o que o outro fez.
async function travarDoProduto(db, produto) {
  const { rows } = await db.query(
    `select e.id, e.quantidade, e.encomendado_em, e.cancelado_em from encomendas e
     where ${MESMO_PRODUTO('e')}
     order by e.encomendado_em, e.id
     for update`,
    doProduto(produto)
  );
  return rows.map((row) => mapRow(row, { quantidade: ['quantidade'] }));
}

// Sempre em consulta separada, depois da trava: na mesma, quem esperou somaria o que havia antes da espera.
async function somarChegadas(db, ids) {
  const { rows } = await db.query(
    `select x.encomenda_id as id, sum(x.quantidade) as chegou
     from encomenda_coletas x join coletas k on k.id = x.coleta_id
     where x.encomenda_id = any($1::uuid[]) and k.anulado_em is null
     group by x.encomenda_id`,
    [ids]
  );
  return rows.map((row) => mapRow(row, { quantidade: ['chegou'] }));
}

// O que cada lançamento que vale ainda não abateu, do mais antigo para o mais novo. Com `coletaId`, só o dele.
async function listarSobras(db, produto, { coletaId, desde }) {
  const { rows } = await db.query(
    `select k.id, k.lancado_em, k.quantidade - s.abateu as sobra
     from coletas k
     cross join lateral (select coalesce(sum(x.quantidade), 0) as abateu from encomenda_coletas x where x.coleta_id = k.id) s
     where ${MESMO_PRODUTO('k')} and k.anulado_em is null and k.lancado_em >= $5 and ($6::uuid is null or k.id = $6) and k.quantidade > s.abateu
     order by k.lancado_em, k.id`,
    [...doProduto(produto), desde, coletaId]
  );
  return rows.map((row) => mapRow(row, { quantidade: ['sobra'] }));
}

// `partes` tem no máximo uma linha de cada encomenda com cada lançamento.
async function abater(db, partes) {
  await db.query(
    `insert into encomenda_coletas (encomenda_id, coleta_id, quantidade)
     select * from unnest($1::uuid[], $2::uuid[], $3::numeric[])
     on conflict (coleta_id, encomenda_id) do update set quantidade = encomenda_coletas.quantidade + excluded.quantidade`,
    [partes.map((p) => p.encomendaId), partes.map((p) => p.coletaId), partes.map((p) => p.quantidade)]
  );
}

// O que há a buscar, para a equipe. As tabelas são só do admin. Só funciona em leitura com usuário.
async function listarABuscar(db) {
  const { rows } = await db.query('select fornecedor, nome, unidade, conteudo, falta from encomendas_a_buscar()');
  return rows.map((row) => mapRow(row, { quantidade: ['falta'] }));
}

module.exports = { abater, buscar, cancelar, criar, listar, listarABuscar, listarSobras, somarChegadas, travar, travarDoProduto, trocarPreco };
