const { mapRow, paraCentavos } = require('./modelHelpers');
const { precoVigente } = require('./precoModel');

// Só o que está ativo, com o preço deste cliente. `valor::text`: dentro do JSON, numeric viraria número quebrado.
async function listar(db, { clienteId, agora }) {
  const { rows } = await db.query(
    `select p.id, p.nome, p.categoria, p.foto_path, p.disponivel, o.unidades
     from produtos p
     cross join lateral (
       select json_agg(json_build_object(
         'produtoUnidadeId', v.id, 'nome', u.nome, 'conteudo', v.conteudo, 'principal', v.principal, 'preco', x.valor::text)) as unidades
       from produto_unidades v
       join unidades u on u.id = v.unidade_id
       ${precoVigente({ cliente: '$1', agora: '$2' })}
       where v.produto_id = p.id and v.ativo and u.ativo
     ) o
     where p.ativo and o.unidades is not null`,
    [clienteId, agora]
  );
  return rows.map((row) => {
    const produto = mapRow(row);
    return { ...produto, unidades: produto.unidades.map(({ preco, ...unidade }) => ({ ...unidade, precoCentavos: paraCentavos(preco) })) };
  });
}

module.exports = { listar };
