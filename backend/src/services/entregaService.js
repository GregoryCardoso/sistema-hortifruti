// A rota (seção 4): o que está para sair, em rota e entregue hoje, e a saída do galpão. Para a equipe inteira.
// O funcionário só alcança o que já vê em Hoje: hoje, amanhã e atrasadas. A janela é conferida aqui, e o RLS é a segunda barreira.
const { ConflictError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { juntarNomes } = require('../lib/ordem');
const { ehUuid } = require('../lib/uuid');
const notaModel = require('../models/notaModel');
const { invalido, marcaDe, naoEncontrada, paraEquipe } = require('./notaService');
const { diasDe, funcionarioVe } = require('./painelService');

const MAXIMO_POR_SAIDA = 100;

const alcanca = (papel, dias) => (nota) => papel === 'admin' || funcionarioVe(nota, dias);
const comZeros = (numero) => String(numero).padStart(4, '0');

async function ver({ pool, now }, { id: usuarioId, papel }) {
  const dias = diasDe(now());
  const vale = alcanca(papel, dias);
  // Sem limite: a tela não pode esconder nota a entregar.
  return lerComo(
    pool,
    usuarioId,
    async (db) => {
      const listar = async (filtros) => (await notaModel.listar(db, { antigasPrimeiro: true, ...filtros })).filter(vale);
      return {
        ...dias,
        emRota: await listar({ status: ['em_rota'] }),
        paraSair: await listar({ status: ['confirmada'] }),
        entreguesHoje: await listar({ status: ['entregue'], entregueEm: dias.hoje }),
      };
    },
    // Uma nota que muda de seção no meio não pode vir nas duas nem sumir.
    { mesmoInstante: true }
  );
}

// Sem autores nem histórico, também para o admin: ele os tem em Notas.
async function buscar({ pool, now }, { id: usuarioId, papel }, id) {
  const nota = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => notaModel.buscar(db, id, { comAutores: false })));
  if (!nota || !alcanca(papel, diasDe(now()))(nota)) throw naoEncontrada();
  return { ...paraEquipe(nota), referencia: nota.referencia, marca: marcaDe(nota) };
}

function naoSai(notas) {
  const numeros = juntarNomes(notas.map(({ numero }) => comZeros(numero)));
  const quais = notas.length === 1 ? `A nota ${numeros} não está mais emitida.` : `As notas ${numeros} não estão mais emitidas.`;
  return new ConflictError('NOTA_NAO_SAI', `${quais} Nenhuma saiu. Confira a lista e tente de novo.`, { field: 'notas' });
}

// Ou saem todas, ou nenhuma. A que já está em rota não dá erro: repetir depois de uma resposta perdida é seguro.
async function sair({ pool, now }, { id: usuarioId, papel }, { notas: pedidas }) {
  if (pedidas.length === 0 || pedidas.length > MAXIMO_POR_SAIDA || !pedidas.every(ehUuid)) throw invalido('notas');
  const ids = [...new Set(pedidas.map((id) => id.toLowerCase()))];
  return escrever(pool, async (db) => {
    await notaModel.travarParaSair(db, ids);
    // Lidas depois da trava: quem esperou decide pelo que vale agora.
    const agora = now();
    const notas = await notaModel.listarSituacao(db, ids);
    if (notas.length < ids.length || !notas.every(alcanca(papel, diasDe(agora)))) throw naoEncontrada();
    const presas = notas.filter(({ status }) => !['confirmada', 'em_rota'].includes(status));
    if (presas.length > 0) throw naoSai(presas);
    const sairam = await notaModel.iniciarRota(db, ids);
    for (const notaId of sairam) await notaModel.registrarStatus(db, { notaId, antes: 'confirmada', depois: 'em_rota', feitoPor: usuarioId, agora });
    return { sairam: sairam.length };
  });
}

module.exports = { buscar, sair, ver };
