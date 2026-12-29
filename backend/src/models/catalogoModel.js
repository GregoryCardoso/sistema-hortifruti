const { mapRow, paraCentavos } = require('./modelHelpers');
const { precoVigente } = require('./precoModel');

// Só o que está ativo, com o preço deste cliente. `valor::text`: dentro do JSON, numeric viraria número quebrado.
async function listar(db, { clienteId, agora }) {
  const { rows } = await db.query(
    `select p.id, p.nome, p.categoria, p.foto_path, p.disponivel, o.unidades
     from produtos p
     cross join lateral (
       select json_agg(json_build_object(
         'produtoUnidadeId', v.id, 'nome', u.nome, 'conteudo', v.conteudo, 'aceitaFracao', u.aceita_fracao, 'principal', v.principal,
         'preco', x.valor::text)) as unidades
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

// O que é preciso saber para gravar um pedido, com o preço deste cliente. Traz também o que não pode ser pedido, com `disponivel` falso.
async function buscarUnidades(db, { ids, clienteId, agora }) {
  const { rows } = await db.query(
    `select v.id as produto_unidade_id, p.nome, u.nome as unidade, v.conteudo, u.aceita_fracao, x.valor as preco,
            p.disponivel and p.ativo and v.ativo and u.ativo as disponivel
     from produto_unidades v
     join produtos p on p.id = v.produto_id
     join unidades u on u.id = v.unidade_id
     ${precoVigente({ cliente: '$2', agora: '$3' })}
     where v.id = any($1::uuid[])`,
    [ids, clienteId, agora]
  );
  return rows.map((row) => mapRow(row, { dinheiro: ['preco'] }));
}

module.exports = { buscarUnidades, listar };
