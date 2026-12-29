// O painel do dia, para a equipe: as notas da data, as atrasadas e o que o admin ainda precisa resolver (seção 2 e tela Hoje).
const { ValidationError } = require('../errors/AppError');
const { lerComo } = require('../config/transacao');
const { diaEmSaoPaulo, ehDia, somarDias } = require('../lib/datas');
const { porEntrega } = require('../lib/ordem');
const { ehUuid } = require('../lib/uuid');
const notaModel = require('../models/notaModel');
const pedidoModel = require('../models/pedidoModel');
const { invalido, naoEncontrada, paraEquipe } = require('./notaService');

// Da nota que já passou do dia, o funcionário só vê a que ainda precisa ser entregue. O admin vê também a esquecida em `aberta`.
const ATRASADAS = { funcionario: ['confirmada', 'em_rota'], admin: ['aberta', 'confirmada', 'em_rota'] };

const dataInvalida = () => new ValidationError('DATA_INVALIDA', 'Escolha hoje ou amanhã.', { field: 'data' });

function diasDe(agora) {
  const hoje = diaEmSaoPaulo(agora);
  return { hoje, amanha: somarDias(hoje, 1) };
}

// A mesma regra do RLS de `notas`, que é a segunda barreira (seção 8).
const funcionarioVe = ({ dataEntrega, status }, { hoje, amanha }) =>
  [hoje, amanha].includes(dataEntrega) || (dataEntrega < hoje && ATRASADAS.funcionario.includes(status));

// Sem `data`, vale hoje.
function limparData(data, papel, { hoje, amanha }) {
  if (data === undefined) return hoje;
  if (!ehDia(data) || data < '0001') throw invalido('data');
  if (papel === 'funcionario' && ![hoje, amanha].includes(data)) throw dataInvalida();
  return data;
}

async function ver({ pool, now }, { id: usuarioId, papel }, digitados) {
  const dias = diasDe(now());
  const data = limparData(digitados.data, papel, dias);
  // Sem limite: a tela não pode esconder nota do dia.
  return lerComo(pool, usuarioId, async (db) => {
    const notas = await notaModel.listar(db, { data, antigasPrimeiro: true });
    const atrasadas = data === dias.hoje ? await notaModel.listar(db, { antesDe: dias.hoje, status: ATRASADAS[papel], antigasPrimeiro: true }) : [];
    return {
      ...dias, data, notas: notas.sort(porEntrega), atrasadas,
      ...(papel === 'admin' && { itensSemPreco: await pedidoModel.contarItensSemPreco(db) }),
    };
  });
}

// Só para o funcionário: o admin tem a nota inteira em `/notas/:id`. Fora do que ele pode ver, é como se não existisse.
async function buscarNota({ pool, now }, usuarioId, id) {
  const nota = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => notaModel.buscar(db, id, { comAutores: false })));
  if (!nota || !funcionarioVe(nota, diasDe(now()))) throw naoEncontrada();
  return paraEquipe(nota);
}

module.exports = { buscarNota, dataInvalida, diasDe, limparData, ver };
