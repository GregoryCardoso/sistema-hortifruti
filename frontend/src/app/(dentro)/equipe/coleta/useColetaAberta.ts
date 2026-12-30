import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { DIA_DA_COLETA, useColeta } from '@/lib/coleta';
import { useMemoria } from '@/lib/memoria';
import { ApiRequestError } from '@/services/api';

// A lista em que o lançamento foi visto, pelo dia do endereço: aberta antes da meia-noite, continua a mesma depois.
// Sem ele, a do dia escolhido em Coleta. Lançar e Anular ficam com esse dia até a pessoa sair, mesmo que a escolha mude.
export function useColetaAberta(usuarioId: string) {
  const [escolhida, guardar] = useMemoria(DIA_DA_COLETA, '');
  const doEndereco = useSearchParams().get('data');
  const [data, setData] = useState(doEndereco ?? escolhida);
  const consulta = useColeta(usuarioId, data);
  // O funcionário não vê mais aquele dia.
  if (data !== '' && consulta.error instanceof ApiRequestError && consulta.error.code === 'DATA_INVALIDA') setData('');
  return { data, consulta, voltarParaHoje: () => guardar('') };
}
