// A lista de coleta: quanto buscar de cada produto e unidade no dia, e o que já foi coletado (RN31 e RN32).
const { ConflictError, NotFoundError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { somarDias } = require('../lib/datas');
const { porNomeEUnidade } = require('../lib/ordem');
const { ehUuid } = require('../lib/uuid');
const coletaModel = require('../models/coletaModel');
const notaModel = require('../models/notaModel');
const pedidoModel = require('../models/pedidoModel');
const { invalido } = require('./notaService');
const { dataInvalida, diasDe, limparData } = require('./painelService');
const { conferirQuantidades } = require('./quantidade');

// As que já deviam ter saído. A esquecida em `aberta`, o funcionário não vê (seção 2).
const NAO_SAIRAM = { funcionario: ['confirmada'], admin: ['aberta', 'confirmada'] };

const itemNaoEncontrado = () => new NotFoundError('ITEM_NAO_ENCONTRADO', 'Este item não está mais na coleta.');
// A ordem não muda ao marcar. Nomes iguais ficam juntos, cada um com o cliente.
const naOrdem = (a, b) => porNomeEUnidade(a, b) || (a.cliente ?? '').localeCompare(b.cliente ?? '', 'pt-BR') || (a.id < b.id ? -1 : 1);

// O funcionário só tem hoje e amanhã, e nos dois relógios: o da API e o do banco, que é o do RLS.
// Na virada do dia eles podem discordar, e a soma viria menor, sem erro. Usar dentro da transação.
async function podeNoDia(db, { papel, data, hoje }) {
  if (papel !== 'funcionario') return true;
  return [hoje, await coletaModel.lerHoje(db)].every((dia) => [dia, somarDias(dia, 1)].includes(data));
}

async function ver({ pool, now }, { id: usuarioId, papel }, digitados) {
  const dias = diasDe(now());
  const data = limparData(digitados.data, papel, dias);
  return lerComo(pool, usuarioId, async (db) => {
    if (!(await podeNoDia(db, { papel, data, hoje: dias.hoje }))) throw dataInvalida();
    const todas = (await coletaModel.listar(db, data)).sort(naOrdem);
    return {
      ...dias,
      data,
      linhas: todas.filter(({ tipo }) => tipo !== 'aguardando'),
      aguardando: todas
        .filter(({ tipo }) => tipo === 'aguardando')
        .map(({ id, nome, unidade, total, cliente, observacao }) => ({ id, nome, unidade, quantidade: total, cliente, observacao })),
      atrasadas: data === dias.hoje ? await coletaModel.contarAtrasadas(db, { antesDe: data, status: NAO_SAIRAM[papel] }) : 0,
    };
  });
}

// `coletado` é o total que a pessoa viu ao tocar, e não o de agora: quem pegou 10 não fica com 12 porque chegou um pedido. Zero desmarca.
async function gravar(db, { produto, coletado, ...marca }) {
  conferirQuantidades([{ ...produto, quantidade: coletado }], 'coletado');
  if (!(await coletaModel.marcar(db, { ...marca, coletado }))) {
    throw new ConflictError('COLETA_MUDOU', 'Outra pessoa mudou este item. Veja como ficou.');
  }
  return { coletado };
}

// Não trava nota nenhuma: marcar não atrasa pedido nem confirmação. Basta o produto existir, porque a soma pode ter mudado até o toque.
async function marcarProduto({ pool, now }, { id: usuarioId, papel }, id, { data: digitada, coletado, visto }) {
  if (!ehUuid(id)) throw invalido('id');
  const agora = now();
  const dias = diasDe(agora);
  const data = limparData(digitada, papel, dias);
  return escrever(pool, async (db) => {
    if (!(await podeNoDia(db, { papel, data, hoje: dias.hoje }))) throw dataInvalida();
    const produto = await coletaModel.buscarProduto(db, id);
    if (!produto) throw itemNaoEncontrado();
    return gravar(db, { produto, data, produtoUnidadeId: id, coletado, visto, usuarioId, agora });
  });
}

// O aceito "só desta vez". Trava a nota e depois o pedido, como toda mudança: o cliente pode estar tirando o item.
async function marcarItem({ pool, now }, { id: usuarioId, papel }, id, { coletado, visto }) {
  if (!ehUuid(id)) throw invalido('id');
  const agora = now();
  return escrever(pool, async (db) => {
    const onde = await pedidoModel.buscarDoItem(db, id);
    if (!onde) throw itemNaoEncontrado();
    await notaModel.travar(db, onde.notaId);
    await pedidoModel.travar(db, onde.pedidoId);
    const item = await coletaModel.buscarAvulso(db, id);
    if (!item || !(await podeNoDia(db, { papel, data: item.dataEntrega, hoje: diasDe(agora).hoje }))) throw itemNaoEncontrado();
    return gravar(db, { produto: item, data: item.dataEntrega, itemId: id, coletado, visto, usuarioId, agora });
  });
}

module.exports = { marcarItem, marcarProduto, ver };
