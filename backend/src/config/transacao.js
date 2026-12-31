const { ehUuid } = require('../lib/uuid');

// Quem perde a conexão recebe o erro na própria consulta. O evento só não pode derrubar o processo.
function ignorarEvento() {}

// Dentro de `fn`, nunca use `begin`, `commit`, `set`, `reset` ou `set_config`: o efeito passaria para o próximo que usar a conexão.
// Devolve também o comando do fim: depois de um erro engolido, o `commit` responde ROLLBACK sem falhar.
async function emTransacao(pool, iniciar, fn) {
  const db = await pool.connect();
  let defeito;
  db.on('error', ignorarEvento);
  try {
    await iniciar(db);
    const resultado = await fn(db);
    const { command } = await db.query('commit');
    return { resultado, command };
  } catch (err) {
    try {
      await db.query('rollback');
    } catch (rollbackErr) {
      defeito = rollbackErr;
    }
    throw err;
  } finally {
    db.off('error', ignorarEvento);
    // Com erro, o pool descarta a conexão em vez de reaproveitar uma transação aberta.
    db.release(defeito);
  }
}

// Escreve com o papel dono. Passe o `db` recebido para todos os models: `pool.query` ficaria fora da transação.
async function escrever(pool, fn) {
  const { resultado, command } = await emTransacao(pool, (db) => db.query('begin'), fn);
  if (command !== 'COMMIT') {
    throw new Error('A transação foi desfeita: um erro do banco foi ignorado dentro dela, e nada foi salvo.');
  }
  return resultado;
}

// Lê com o RLS do usuário. Papel e usuário valem só até o fim da transação.
// `mesmoInstante`: todas as consultas veem o banco como estava na primeira. Para somas e listas que precisam bater entre si.
async function lerComo(pool, usuarioId, fn, { mesmoInstante = false } = {}) {
  if (!ehUuid(usuarioId)) {
    throw new TypeError('lerComo precisa do id do usuário da sessão.');
  }
  const iniciar = async (db) => {
    await db.query(mesmoInstante ? 'begin isolation level repeatable read read only' : 'begin read only');
    await db.query('set local role app_leitura');
    await db.query("select set_config('app.usuario_id', $1, true)", [usuarioId]);
  };
  return (await emTransacao(pool, iniciar, fn)).resultado;
}

module.exports = { escrever, lerComo };
