import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { ChaveDoRascunho } from '@/lib/aparelho';

// Valor que continua ao trocar de tela e some ao trocar de conta ou recarregar. Fica na memória do React Query,
// que é apagada nas duas situações. `mudar` aceita o valor ou uma função do valor atual.
export function useMemoria<T>(nome: string, inicial: T): [T, (novo: T | ((atual: T) => T)) => void] {
  const client = useQueryClient();
  const { data } = useQuery<T>({ queryKey: ['memoria', nome], queryFn: skipToken, gcTime: Infinity });
  const mudar = useCallback(
    (novo: T | ((atual: T) => T)) =>
      client.setQueryData<T>(['memoria', nome], (atual) =>
        novo instanceof Function ? novo(atual === undefined ? inicial : atual) : novo
      ),
    [client, nome, inicial]
  );
  return [data === undefined ? inicial : data, mudar];
}

// "Produto salvo.": aparece em `tela`, ou na que estiver aberta, e some quando a pessoa sai dela.
type Aviso = { texto: string; tela: string | null } | null;
export function useAviso() {
  const [aviso, avisar] = useMemoria<Aviso>('aviso', null);
  const esquecerAviso = useCallback((tela: string) => avisar((atual) => (atual?.tela === tela || atual?.tela === null ? null : atual)), [avisar]);
  return { aviso, avisar, esquecerAviso };
}

// O que foi digitado errado, por `produtoUnidadeId` ou, no item escrito à mão, por `chave`. Continua ao buscar e ao trocar de tela:
// sem isso, o campo voltaria com a quantidade anterior e o pedido seguiria com ela, sem ninguém perceber. Cada pedido em montagem tem as suas.
const SEM_ERRO: Record<string, string> = {};
export function useQuantidadesErradas(chave: ChaveDoRascunho) {
  const [erradas, mudar] = useMemoria(`quantidades-erradas:${chave}`, SEM_ERRO);
  // Sem `texto`, a quantidade foi corrigida ou o item saiu.
  const marcarErrada = useCallback(
    (id: string, texto: string | null) =>
      mudar((atuais) => {
        const outras = Object.fromEntries(Object.entries(atuais).filter(([outro]) => outro !== id));
        return texto === null ? outras : { ...outras, [id]: texto };
      }),
    [mudar]
  );
  const esquecerErradas = useCallback(() => mudar(SEM_ERRO), [mudar]);
  return { erradas, marcarErrada, esquecerErradas };
}
export type QuantidadesErradas = ReturnType<typeof useQuantidadesErradas>;

// O que falhou depois que a pessoa saiu do formulário. Fica em qualquer tela até ela tocar em "Entendi".
const NENHUMA: string[] = [];
export function useFalhas() {
  const [falhas, mudar] = useMemoria('falhas', NENHUMA);
  const avisarFalha = useCallback((texto: string) => mudar((atuais) => [...atuais, texto]), [mudar]);
  const esquecerFalhas = useCallback(() => mudar(NENHUMA), [mudar]);
  return { falhas, avisarFalha, esquecerFalhas };
}
