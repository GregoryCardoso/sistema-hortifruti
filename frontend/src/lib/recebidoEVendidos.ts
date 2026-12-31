import { useQuery } from '@tanstack/react-query';
import { FINANCEIRO, LISTA } from '@/lib/catalogo';
import { verMaisVendidos, verRecebidoPorPessoa } from '@/services/api';
import type { OrigemDaVenda } from '@/types/api';

// `busca` é o período, como em `buscaDoPeriodo`. Cada período e cada origem tem a própria chave: a resposta de um nunca aparece em outro.
export const useRecebidoPorPessoa = (busca: string) => useQuery({ queryKey: [...FINANCEIRO, 'recebido', busca], queryFn: ({ signal }) => verRecebidoPorPessoa(busca, signal), ...LISTA });
export const useMaisVendidos = (busca: string, origem: OrigemDaVenda) =>
  useQuery({ queryKey: [...FINANCEIRO, 'mais-vendidos', busca, origem], queryFn: ({ signal }) => verMaisVendidos(busca, origem, signal), ...LISTA });
