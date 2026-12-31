// O histórico do cliente: só as próprias notas, e só as entregues, onde há o que pagar (RN29). As outras estão em Pedidos.
// Cada campo da resposta é escolhido aqui: nenhum nome de quem criou, mudou, entregou, recebeu ou estornou.
const { lerComo } = require('../config/transacao');
const { porNomeEUnidade } = require('../lib/ordem');
const { ehUuid } = require('../lib/uuid');
const notaModel = require('../models/notaModel');
const { invalido, naoEncontrada } = require('./notaService');

const POR_VEZ = 50;
const SITUACOES = ['pago', 'parcial', 'pendente'];

const resumo = ({ id, numero, dataEntrega, endereco, totalCentavos, pagoCentavos, saldoCentavos, situacaoPagamento }) => ({
  id, numero, dataEntrega, endereco, totalCentavos, pagoCentavos, saldoCentavos, situacaoPagamento,
});

function paraCliente(nota) {
  return {
    ...resumo(nota),
    // Sem nenhum item valendo, o total é zero: não há o que pagar.
    situacaoPagamento: nota.situacaoPagamento ?? 'pago',
    entregueEm: nota.entregueEm,
    fotos: nota.fotos,
    pedidos: nota.pedidos.map(({ id, criadoEm, pelaEquipe, status, motivoCancelamento, observacao, itens }) => ({
      id, criadoEm, pelaEquipe, status, motivoCancelamento, observacao, itens: [...itens].sort(porNomeEUnidade),
    })),
    pagamentos: nota.pagamentos.map(({ valorCentavos, metodo, recebidoEm, doCredito, desfeitaEm, motivo }) => ({
      valorCentavos, metodo, recebidoEm, doCredito, estorno: desfeitaEm && { em: desfeitaEm, motivo },
    })),
  };
}

async function listar({ pool }, { usuarioId, clienteId }, { situacao, depoisDe }) {
  if (situacao !== undefined && !SITUACOES.includes(situacao)) throw invalido('situacao');
  if (depoisDe !== undefined && !ehUuid(depoisDe)) throw naoEncontrada();
  const notas = await lerComo(pool, usuarioId, async (db) => {
    const ultima = depoisDe && (await notaModel.buscarLugarNaLista(db, { id: depoisDe, clienteId }));
    if (depoisDe && !ultima) throw naoEncontrada();
    // Uma a mais, só para saber se há outras.
    return notaModel.listarEntreguesDoCliente(db, { clienteId, situacao, depoisDe: ultima, limite: POR_VEZ + 1 });
  });
  return { notas: notas.slice(0, POR_VEZ).map(resumo), temMais: notas.length > POR_VEZ };
}

async function buscar({ pool }, { usuarioId, clienteId }, id) {
  const nota = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => notaModel.buscar(db, id, { comAutores: false, clienteId })));
  // De outro cliente, ainda não entregue ou que não existe: a mesma resposta.
  if (!nota || nota.status !== 'entregue') throw naoEncontrada();
  return paraCliente(nota);
}

module.exports = { buscar, listar };
