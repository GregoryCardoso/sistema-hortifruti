import { useQuery } from '@tanstack/react-query';
import { ESTOQUE, LISTA } from '@/lib/catalogo';
import { mostrarQuantidade } from '@/lib/quantidade';
import { listarPerdas } from '@/services/api';
import type { Perda } from '@/types/api';

const PERDAS = ['perdas'];
export const MUDA_COM_PERDA = [PERDAS, ESTOQUE];

export const usePerdas = () => useQuery({ queryKey: PERDAS, queryFn: ({ signal }) => listarPerdas(signal), ...LISTA });

// "2 Caixa de Tomate italiano"
export const perdaEmTexto = ({ quantidade, unidade, nome }: Pick<Perda, 'quantidade' | 'unidade' | 'nome'>): string => `${mostrarQuantidade(quantidade)} ${unidade} de ${nome}`;
