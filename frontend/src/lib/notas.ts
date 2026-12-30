import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import { LISTA, NOTAS } from '@/lib/catalogo';
import { useMemoria } from '@/lib/memoria';
import { buscarNota, buscarNotaDoDia, listarNotas, verPainel, verPedidosPendentes } from '@/services/api';
import type { FiltrosDasNotas, StatusDaNota } from '@/types/api';

// A lista anterior continua na tela até a nova chegar.
export const useNotas = (filtros: FiltrosDasNotas) =>
  useQuery({ queryKey: [...NOTAS, 'lista', filtros], queryFn: ({ signal }) => listarNotas(filtros, signal), placeholderData: keepPreviousData, ...LISTA });
export const consultaDaNota = (id: string) => queryOptions({ queryKey: [...NOTAS, id], queryFn: ({ signal }) => buscarNota(id, signal), ...LISTA });
// Começam por `notas`: toda gravação que esquece as notas atualiza Hoje e Pedidos também. `data` vazia é hoje.
export const usePainel = (data: string) =>
  useQuery({ queryKey: [...NOTAS, 'painel', data], queryFn: ({ signal }) => verPainel(data, signal), placeholderData: keepPreviousData, ...LISTA });
// `data` vazia é todas. Enquanto a resposta não chega, `data` ainda é a do filtro anterior: a tela só usa os avisos dela.
export const usePedidosPendentes = (data: string) =>
  useQuery({ queryKey: [...NOTAS, 'pendentes', data], queryFn: ({ signal }) => verPedidosPendentes(data, signal), placeholderData: keepPreviousData, ...LISTA });
export const consultaDaNotaDoDia = (id: string) => queryOptions({ queryKey: [...NOTAS, 'do-dia', id], queryFn: ({ signal }) => buscarNotaDoDia(id, signal), ...LISTA });

// A tela que abriu a nota, para o "Voltar". Vazia é Notas.
export const useOrigemDaNota = () => useMemoria<string | null>('origem-da-nota', null);

// O que está escolhido em Pedidos. `atrasados` mostra só eles, de todas as datas e de todos os clientes.
export type FiltrosDosPedidos = { busca: string; data: string; atrasados: boolean };
export const TODOS_OS_PEDIDOS: FiltrosDosPedidos = { busca: '', data: '', atrasados: false };
export const useFiltrosDosPedidos = () => useMemoria('filtros-dos-pedidos', TODOS_OS_PEDIDOS);

export const NOME_DO_STATUS: Record<StatusDaNota, string> = {
  aberta: 'Aberta', confirmada: 'Confirmada', em_rota: 'Em rota', entregue: 'Entregue', cancelada: 'Cancelada',
};
