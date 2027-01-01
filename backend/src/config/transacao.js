const { AsyncLocalStorage } = require('async_hooks');
const { semPermissao, semSessao } = require('../errors/AppError');
const { ehUuid } = require('../lib/uuid');
const perfilModel = require('../models/perfilModel');

// Quem fez a chamada e os papéis que a rota aceita: { id, papel, papeis }. Quem põe é `exigirPapel`.
// Vazio em rota pública e nos comandos do terminal, que não têm sessão.
const quemEscreve = new AsyncLocalStorage();
const escrevendoComo = (quem, fn) => quemEscreve.run(quem, fn);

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

// A sessão foi conferida no começo da chamada, e uma foto pode levar um minuto para chegar. Confere de novo, já na transação.
// A linha da pessoa fica travada até o fim: quem desativa, troca papel ou telefone espera, e nada é gravado depois.
// É a primeira trava de toda escrita comum. Quem muda uma pessoa trava antes os admins e os telefones, e depois da linha dela
// não espera por mais nada que uma escrita comum segure: não há impasse.
async function conferirQuemEscreve(db) {
  const quem = quemEscreve.getStore();
  if (!quem) return;
  const papel = await perfilModel.travarPapel(db, quem.id);
  if (papel && !quem.papeis.includes(papel)) throw semPermissao();
  // Trocar o papel encerra as sessões: a de antes não vale, mesmo que a rota aceite o papel novo.
  if (papel !== quem.papel) throw semSessao();
}

// Escreve com o papel dono. Passe o `db` recebido para todos os models: `pool.query` ficaria fora da transação.
// `semConferir` só serve a dois casos: `fn` começa por `travarComoAdmin`, que confere na ordem de travas dela,
// ou é a limpeza de um arquivo, que precisa acontecer mesmo que a pessoa não valha mais.
async function escrever(pool, fn, { semConferir = false } = {}) {
  const { resultado, command } = await emTransacao(pool, (db) => db.query('begin'), async (db) => {
    if (!semConferir) await conferirQuemEscreve(db);
    return fn(db);
  });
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

module.exports = { escrever, escrevendoComo, lerComo };
