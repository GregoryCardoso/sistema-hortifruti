// A venda na pedra (RN42 a RN48). O total é do banco: a soma das três formas.
const { mapRow, paraCentavos, paraNumeric } = require('./modelHelpers');

// Os nomes de quem vendeu e de quem anulou só vão com `comAutores`, para o admin.
const consulta = (comAutores) => `
  select p.id, p.data, p.vendida_em, p.valor_total as total, p.valor_pix as pix, p.valor_dinheiro as dinheiro, p.valor_cartao as cartao,
         p.vendido_por as autor_id, p.anulada_em, p.motivo_anulacao${comAutores ? ', autor.nome as vendido_por, quem.nome as anulada_por' : ''},
         (select json_agg(json_build_object(
            'produtoUnidadeId', i.produto_unidade_id, 'unidadeDigitadaId', i.unidade_digitada_id, 'aceitaFracao', coalesce(u.aceita_fracao, false),
            'nome', i.nome, 'unidade', i.unidade, 'conteudo', i.conteudo, 'quantidade', i.quantidade::text, 'preco', i.preco_unitario::text,
            'total', round(i.quantidade * i.preco_unitario, 2)::text
          ) order by i.id) from venda_pedra_itens i
          left join produto_unidades v on v.id = i.produto_unidade_id left join unidades u on u.id = coalesce(v.unidade_id, i.unidade_digitada_id) where i.venda_id = p.id) as itens
  from vendas_pedra p
  ${comAutores ? 'join perfis autor on autor.id = p.vendido_por left join perfis quem on quem.id = p.anulada_por' : ''}`;

function mapVenda(row) {
  const venda = mapRow(row, { dinheiro: ['total', 'pix', 'dinheiro', 'cartao'] });
  return venda && {
    ...venda,
    itens: (venda.itens ?? []).map(({ quantidade, preco, total, ...item }) => ({
      ...item, quantidade: Number(quantidade), precoCentavos: paraCentavos(preco), totalCentavos: paraCentavos(total),
    })),
  };
}

// As do dia, da mais nova para a mais antiga. Quem lê o quê é do RLS.
async function listar(db, { data, comAutores }) {
  const { rows } = await db.query(`${consulta(comAutores)} where p.data = $1 order by p.vendida_em desc, p.criado_em desc, p.id`, [data]);
  return rows.map(mapVenda);
}

async function buscar(db, id) {
  const { rows } = await db.query(`${consulta(true)} where p.id = $1`, [id]);
  return mapVenda(rows[0]);
}

// Se este `id` é de uma correção, qual lançamento ela corrige e quem corrigiu (RN68).
async function buscarCorrecao(db, id) {
  const { rows } = await db.query('select n.corrige_id, e.anulada_por as corrigido_por_id from vendas_pedra n left join vendas_pedra e on e.id = n.corrige_id where n.id = $1', [id]);
  return mapRow(rows[0]);
}

// `false` se o `id` já existe: com envios iguais juntos, só o primeiro grava, e os outros esperam por ele.
async function criar(db, { id, data, pixCentavos, dinheiroCentavos, cartaoCentavos, usuarioId, vendidaEm, agora, corrigeId = null }) {
  const { rowCount } = await db.query(
    `insert into vendas_pedra (id, data, valor_pix, valor_dinheiro, valor_cartao, vendido_por, vendida_em, criado_em, corrige_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (id) do nothing`,
    [id, data, paraNumeric(pixCentavos), paraNumeric(dinheiroCentavos), paraNumeric(cartaoCentavos), usuarioId, vendidaEm, agora, corrigeId]
  );
  return rowCount === 1;
}

async function criarItens(db, vendaId, itens) {
  const coluna = (campo) => itens.map((item) => item[campo] ?? null);
  await db.query(
    `insert into venda_pedra_itens (venda_id, produto_unidade_id, unidade_digitada_id, nome, unidade, conteudo, quantidade, preco_unitario)
     select $1, novo.* from unnest($2::uuid[], $3::uuid[], $4::text[], $5::text[], $6::text[], $7::numeric[], $8::numeric[]) as novo`,
    [
      vendaId, coluna('produtoUnidadeId'), coluna('unidadeDigitadaId'), coluna('nome'), coluna('unidade'), coluna('conteudo'), coluna('quantidade'),
      itens.map((item) => paraNumeric(item.precoCentavos)),
    ]
  );
}

// Diz se anulou. Vale a primeira anulação. A venda continua guardada.
async function anular(db, { id, motivo, usuarioId, agora }) {
  const { rowCount } = await db.query('update vendas_pedra set anulada_por = $2, anulada_em = $3, motivo_anulacao = $4 where id = $1 and anulada_em is null', [id, usuarioId, agora, motivo]);
  return rowCount === 1;
}

module.exports = { anular, buscar, buscarCorrecao, criar, criarItens, listar };
