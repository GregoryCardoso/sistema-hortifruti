import { useQuery } from '@tanstack/react-query';
import { listarProdutos, listarUnidades } from '@/services/api';

// Lista já vista continua na memória até fechar ou recarregar, para abrir sem internet.
export const LISTA = { gcTime: Infinity, refetchOnReconnect: true };
const PRODUTOS = ['produtos'];
const UNIDADES = ['unidades'];

export const useProdutos = () => useQuery({ queryKey: PRODUTOS, queryFn: ({ signal }) => listarProdutos(signal), ...LISTA });
export const useUnidades = () => useQuery({ queryKey: UNIDADES, queryFn: ({ signal }) => listarUnidades(signal), ...LISTA });

// O que muda ao gravar cada um. Os produtos mostram o nome das unidades.
export const MUDA_COM_PRODUTO = [PRODUTOS];
export const MUDA_COM_UNIDADE = [UNIDADES, PRODUTOS];

// Para formulário: busca sempre ao abrir e nunca com ele aberto. Voltar da câmera não pode apagar o que foi digitado.
export const SO_AO_ABRIR = { gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false };
