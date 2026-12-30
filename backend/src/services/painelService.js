// A tela inicial da equipe. Hoje, do funcionário: as notas da data e as atrasadas (seção 2). Pedidos, do admin: o que está em nota aberta.
const { ValidationError } = require('../errors/AppError');
const { lerComo } = require('../config/transacao');
const { diaEmSaoPaulo, ehDia, somarDias } = require('../lib/datas');
const { porEntrega, porNome, porNomeEUnidade } = require('../lib/ordem');
const { ehUuid } = require('../lib/uuid');
const coletaModel = require('../models/coletaModel');
const notaModel = require('../models/notaModel');
const pedidoModel = require('../models/pedidoModel');
const { invalido, naoEncontrada, paraEquipe } = require('./notaService');

// Da nota que já passou do dia, o funcionário só vê a que ainda precisa ser entregue.
const ATRASADAS = ['confirmada', 'em_rota'];

const dataInvalida = () => new ValidationError('DATA_INVALIDA', 'Escolha hoje ou amanhã.', { field: 'data' });

function diasDe(agora) {
  const hoje = diaEmSaoPaulo(agora);
  return { hoje, amanha: somarDias(hoje, 1) };
}

// A mesma regra do RLS de `notas`, que é a segunda barreira (seção 8).
const funcionarioVe = ({ dataEntrega, status }, { hoje, amanha }) =>
  [hoje, amanha].includes(dataEntrega) || (dataEntrega < hoje && ATRASADAS.includes(status));

function conferirDia(data) {
  // O ano zero não existe no banco.
  if (!ehDia(data) || data < '0001') throw invalido('data');
}

// Sem `data`, vale hoje.
function limparData(data, papel, { hoje, amanha }) {
  if (data === undefined) return hoje;
  conferirDia(data);
  if (papel === 'funcionario' && ![hoje, amanha].includes(data)) throw dataInvalida();
  return data;
}

async function ver({ pool, now }, usuarioId, digitados) {
  const dias = diasDe(now());
  const data = limparData(digitados.data, 'funcionario', dias);
  // Sem limite: a tela não pode esconder nota do dia.
  return lerComo(pool, usuarioId, async (db) => {
    const notas = await notaModel.listar(db, { data, antigasPrimeiro: true });
    const atrasadas = data === dias.hoje ? await notaModel.listar(db, { antesDe: dias.hoje, status: ATRASADAS, antigasPrimeiro: true }) : [];
    return { ...dias, data, notas: notas.sort(porEntrega), atrasadas };
  });
}

// Clientes em ordem alfabética, cada um com as entregas dele, na ordem em que vieram.
function porCliente(notas) {
  const clientes = new Map();
  for (const { clienteId: id, cliente: nome, pedidos, ...entrega } of notas) {
    if (!clientes.has(id)) clientes.set(id, { id, nome, entregas: [] });
    clientes.get(id).entregas.push({ ...entrega, pedidos: pedidos.map((pedido) => ({ ...pedido, itens: pedido.itens.sort(porNomeEUnidade) })) });
  }
  return [...clientes.values()].sort(porNome);
}

// Só para o admin. Os avisos são sempre de todas as datas: por isso vêm todas do banco, e o dia pedido é separado aqui.
async function verPedidos({ pool, now }, usuarioId, { data }) {
  if (data !== undefined) conferirDia(data);
  const dias = diasDe(now());
  return lerComo(pool, usuarioId, async (db) => {
    const notas = await notaModel.listarPendentes(db);
    const itens = notas.flatMap(({ pedidos }) => pedidos).flatMap((pedido) => pedido.itens);
    return {
      ...dias,
      avisos: {
        aguardando: itens.filter(({ situacao }) => situacao === 'aguardando').length,
        semPreco: await pedidoModel.contarItensSemPreco(db),
        atrasados: notas.filter(({ dataEntrega }) => dataEntrega < dias.hoje).length,
      },
      clientes: porCliente(data === undefined ? notas : notas.filter(({ dataEntrega }) => dataEntrega === data)),
    };
  });
}

// Só para o admin: o que está em Pedidos, somado por produto e unidade, com o mesmo filtro de data. O aguardando fica fora da soma.
async function somarPorProduto({ pool, now }, usuarioId, { data }) {
  if (data !== undefined) conferirDia(data);
  const dias = diasDe(now());
  const todas = await lerComo(pool, usuarioId, (db) => coletaModel.somarPendentes(db, data));
  return {
    ...dias,
    aguardando: todas.find(({ tipo }) => tipo === 'aguardando').total,
    linhas: todas.filter(({ tipo }) => tipo !== 'aguardando').sort((a, b) => porNomeEUnidade(a, b) || (a.id < b.id ? -1 : 1)),
  };
}

// Só para o funcionário: o admin tem a nota inteira em `/notas/:id`. Fora do que ele pode ver, é como se não existisse.
async function buscarNota({ pool, now }, usuarioId, id) {
  const nota = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => notaModel.buscar(db, id, { comAutores: false })));
  if (!nota || !funcionarioVe(nota, diasDe(now()))) throw naoEncontrada();
  return paraEquipe(nota);
}

module.exports = { buscarNota, dataInvalida, diasDe, limparData, somarPorProduto, ver, verPedidos };
