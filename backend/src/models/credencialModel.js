async function gravar(db, { perfilId, senhaHash, agora }) {
  await db.query(
    `insert into credenciais (perfil_id, senha_hash, atualizada_em) values ($1, $2, $3)
     on conflict (perfil_id) do update set senha_hash = excluded.senha_hash, atualizada_em = excluded.atualizada_em`,
    [perfilId, senhaHash, agora]
  );
}

module.exports = { gravar };
