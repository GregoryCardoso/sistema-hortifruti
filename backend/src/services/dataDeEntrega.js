// RN04 e RN56: até quando se pede para cada dia, sempre no horário de São Paulo. Vale só para o cliente.
const { ConflictError, ValidationError } = require('../errors/AppError');
const { diaEMes, diaEmSaoPaulo, instanteEmSaoPaulo, somarDias } = require('../lib/datas');

const DIAS_A_FRENTE = 14;

// `limite` é a linha de `configuracoes`. Neste instante exato já é tarde.
const pedirAte = (dia, { limiteDiasAntes, limiteHora }) => instanteEmSaoPaulo(somarDias(dia, -limiteDiasAntes), limiteHora);

function listarDatas(limite, agora) {
  const hoje = diaEmSaoPaulo(agora);
  return Array.from({ length: DIAS_A_FRENTE + 1 }, (_, i) => somarDias(hoje, i))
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

module.exports = { conferirData, listarDatas, pedirAte };
