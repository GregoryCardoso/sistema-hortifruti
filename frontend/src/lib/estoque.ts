import { useQuery } from '@tanstack/react-query';
import { ESTOQUE, LISTA } from '@/lib/catalogo';
import { verEstoque } from '@/services/api';

export const MUDA_COM_CONTAGEM = [ESTOQUE];

export const useEstoque = () => useQuery({ queryKey: ESTOQUE, queryFn: ({ signal }) => verEstoque(signal), ...LISTA });
