import { useQuery } from '@tanstack/react-query';
import { ESTOQUE, LISTA, SO_AO_ABRIR } from '@/lib/catalogo';
import { mostrarQuantidade } from '@/lib/quantidade';
import { listarPerdas, verOpcoesDaColeta } from '@/services/api';
import type { Perda } from '@/types/api';

const PERDAS = ['perdas'];
export const MUDA_COM_PERDA = [PERDAS, ESTOQUE];

export const usePerdas = () => useQuery({ queryKey: PERDAS, queryFn: ({ signal }) => listarPerdas(signal), ...LISTA });

// Busca ao abrir e nunca com o formulário aberto, como em Nova encomenda. Lançar e corrigir perda já exigem internet.
export const useOpcoesDaPerda = (usuarioId: string) => useQuery({ queryKey: ['opcoes-da-perda', usuarioId], queryFn: ({ signal }) => verOpcoesDaColeta(signal), ...SO_AO_ABRIR });

export const MOTIVOS_DA_PERDA = ['Estragou', 'Caiu ou amassou', 'Sumiu'];

// "2 Caixa de Tomate italiano"
export const perdaEmTexto = ({ quantidade, unidade, nome }: Pick<Perda, 'quantidade' | 'unidade' | 'nome'>): string => `${mostrarQuantidade(quantidade)} ${unidade} de ${nome}`;
