import { useMemo, useState } from 'react';
import { coletaDoAparelho, type useColeta } from '@/lib/coleta';
import { hojeEmSaoPaulo, somarDias } from '@/lib/datas';
import { semResposta } from '@/services/api';
import type { Coleta, Usuario } from '@/types/api';

// Sem o servidor, o que a pessoa não veria com ele também não aparece: sem escolher o dia, só vale o de hoje.
function primeiroDiaVisto(data: string, { papel }: Usuario): string {
  if (data === '') return hojeEmSaoPaulo();
  return papel === 'funcionario' ? somarDias(hojeEmSaoPaulo(), -1) : '';
}

type Vista = { lista?: Coleta; em?: number; falha: Error | null; semRede: boolean };

// A lista de uma data. Sem resposta do servidor, a última vista, se for dela.
export function useVistaDaColeta(usuario: Usuario, data: string, { data: daMemoria, error, isFetching, isPlaceholderData, dataUpdatedAt }: ReturnType<typeof useColeta>): Vista {
  // A consulta perde o erro ao ser refeita. Guardado até a resposta, a lista do aparelho não pisca nem destrava.
  const [ultimo, setUltimo] = useState<Error | null>(null);
  if (!isFetching && ultimo !== error) setUltimo(error);
  const falha = error ?? (isFetching ? ultimo : null);
  const semRede = falha !== null && semResposta(falha);

  const doAparelho = useMemo(() => (semRede ? coletaDoAparelho(usuario.id) : null), [semRede, usuario.id]);
  let vista = doAparelho && (data === '' || doAparelho.valor.data === data) ? doAparelho : null;
  // A da memória é desta data. A de outra data fica só até a resposta, e não aparece aqui.
  if (daMemoria && !isPlaceholderData) vista = { valor: daMemoria, em: dataUpdatedAt };
  if (semRede && vista && vista.valor.data < primeiroDiaVisto(data, usuario)) vista = null;
  return { lista: vista?.valor, em: vista?.em, falha, semRede };
}
