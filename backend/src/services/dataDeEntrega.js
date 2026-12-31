// RN04 e RN56: até quando se pede para cada dia, sempre no horário de São Paulo. O horário limite vale só para o cliente.
const { ConflictError, ValidationError } = require('../errors/AppError');
const { diaEMes, diaEmSaoPaulo, instanteEmSaoPaulo, somarDias } = require('../lib/datas');

const DIAS_A_FRENTE = 14;

// `limite` é a linha de `configuracoes`. Neste instante exato já é tarde.
const pedirAte = (dia, { limiteDiasAntes, limiteHora }) => instanteEmSaoPaulo(somarDias(dia, -limiteDiasAntes), limiteHora);

function proximosDias(agora) {
  const hoje = diaEmSaoPaulo(agora);
  return Array.from({ length: DIAS_A_FRENTE + 1 }, (_, i) => somarDias(hoje, i));
}

function listarDatas(limite, agora) {
  return proximosDias(agora)
    .map((data) => ({ data, pedirAte: pedirAte(data, limite) }))
    .filter((opcao) => agora < opcao.pedirAte);
}

function conferirData(dia, limite, agora) {
  const hoje = diaEmSaoPaulo(agora);
  const ultimo = somarDias(hoje, DIAS_A_FRENTE);
  if (dia > ultimo) throw new ValidationError('DATA_INVALIDA', `Escolha uma data até ${diaEMes(ultimo)}.`, { field: 'dataEntrega' });
  if (dia < hoje || agora >= pedirAte(dia, limite)) {
    throw new ConflictError('HORARIO_LIMITE', `O horário para pedir para ${diaEMes(dia)} acabou. Escolha outra data.`, { field: 'dataEntrega' });
  }
}

// A equipe pede de hoje até 14 dias à frente, a qualquer hora (RN56).
const listarDatasDaEquipe = (agora) => proximosDias(agora).map((data) => ({ data }));

function conferirDataDaEquipe(dia, agora) {
  const dias = proximosDias(agora);
  if (dias.includes(dia)) return;
  throw new ValidationError('DATA_INVALIDA', `Escolha uma data de ${diaEMes(dias[0])} a ${diaEMes(dias.at(-1))}.`, { field: 'dataEntrega' });
}

// O cliente pede até 14 dias à frente (RN56): com um limite 14 dias antes, haveria hora em que nenhuma data aceitaria pedido.
const MAXIMO_DE_DIAS_ANTES = DIAS_A_FRENTE - 1;

// Para mostrar em Configurações o que cada escolha dá: a entrega em que o cliente pede até amanhã. A hora não muda o dia.
function exemplosDeLimite(agora) {
  const hoje = diaEmSaoPaulo(agora);
  return Array.from({ length: MAXIMO_DE_DIAS_ANTES + 1 }, (_, limiteDiasAntes) => {
    const entrega = somarDias(hoje, limiteDiasAntes + 1);
    return { diasAntes: limiteDiasAntes, entrega, pedirAte: diaEmSaoPaulo(pedirAte(entrega, { limiteDiasAntes, limiteHora: '12:00' })) };
  });
}

module.exports = { MAXIMO_DE_DIAS_ANTES, conferirData, conferirDataDaEquipe, exemplosDeLimite, listarDatas, listarDatasDaEquipe, pedirAte };
