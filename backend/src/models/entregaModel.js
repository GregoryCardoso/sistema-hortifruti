const { mapRow } = require('./modelHelpers');

// Uma entrega pelo id da foto, de quem for: serve para reconhecer o envio repetido.
async function buscarFeita(db, fotoId) {
  const { rows } = await db.query(
    `select f.nota_id, f.enviada_por, n.numero, c.nome as cliente, n.entregue_em
     from nota_fotos f join notas n on n.id = f.nota_id join clientes c on c.id = n.cliente_id
     where f.id = $1`,
    [fotoId]
  );
  return mapRow(rows[0], { inteiro: ['numero'] });
}

// A foto com o que diz quem pode vê-la.
async function buscarFoto(db, fotoId) {
  const { rows } = await db.query(
    'select f.foto_path, n.cliente_id, n.data_entrega, n.status from nota_fotos f join notas n on n.id = f.nota_id where f.id = $1',
    [fotoId]
  );
  return mapRow(rows[0]);
}

async function fotoEmUso(db, caminho) {
  return (await db.query('select 1 from nota_fotos where foto_path = $1', [caminho])).rows.length > 0;
}

// Devolve se gravou: `false` é o id já usado em outra nota.
async function guardarFoto(db, { id, notaId, caminho, enviadaPor, tiradaEm, agora }) {
  const { rowCount } = await db.query(
    `insert into nota_fotos (id, nota_id, foto_path, enviada_por, tirada_em, recebida_em) values ($1, $2, $3, $4, $5, $6)
     on conflict (id) do nothing`,
    [id, notaId, caminho, enviadaPor, tiradaEm, agora]
  );
  return rowCount > 0;
}

// RN55: o endereço fica como está agora, mesmo que o cadastro mude depois.
async function entregar(db, { notaId, entreguePor, entregueEm }) {
  await db.query(
    `update notas n set status = 'entregue', entregue_por = $2, entregue_em = $3, endereco_entregue = e.descricao
     from enderecos e where e.id = n.endereco_id and n.id = $1`,
    [notaId, entreguePor, entregueEm]
  );
}

module.exports = { buscarFeita, buscarFoto, entregar, fotoEmUso, guardarFoto };
