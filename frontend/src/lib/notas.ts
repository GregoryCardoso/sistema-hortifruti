import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import { LISTA, NOTAS } from '@/lib/catalogo';
import { buscarNota, listarNotas } from '@/services/api';
import type { FiltrosDasNotas, StatusDaNota } from '@/types/api';

// A lista anterior continua na tela até a nova chegar.
export const useNotas = (filtros: FiltrosDasNotas) =>
  useQuery({ queryKey: [...NOTAS, 'lista', filtros], queryFn: ({ signal }) => listarNotas(filtros, signal), placeholderData: keepPreviousData, ...LISTA });
export const consultaDaNota = (id: string) => queryOptions({ queryKey: [...NOTAS, id], queryFn: ({ signal }) => buscarNota(id, signal), ...LISTA });

export const NOME_DO_STATUS: Record<StatusDaNota, string> = {
  aberta: 'Aberta', confirmada: 'Confirmada', em_rota: 'Em rota', entregue: 'Entregue', cancelada: 'Cancelada',
};
