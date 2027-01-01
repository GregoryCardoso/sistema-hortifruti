import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useRef } from 'react';
import { podeTerGravado } from '@/lib/contaDoFornecedor';
import { FalhaParcial } from '@/lib/envio';
import { useFalhas, useMemoria } from '@/lib/memoria';
import { reverSessao } from '@/lib/sessao';
import { ApiRequestError, semResposta } from '@/services/api';

// O `id` do novo e o que já se tentou gravar com ele, em texto.
type Tentativa = { id: string; corpos: string[] };
type Correcao<T> = {
  corpo: object;
  enviar: (id: string) => Promise<{ gravado: T; repetido: boolean }>;
  // "6 Caixa de Tomate, de João"
  emTexto: (gravado: T) => string;
  anulado: (gravado: T) => boolean;
  // O que ficou gravado é o que está na tela? Só é perguntado se outra coisa foi tentada antes com o mesmo `id`.
  igual: (gravado: T, corpos: string[]) => boolean;
  // "A correção da venda de R$ 90,00"
  sujeito: string;
};

// O envio de uma correção (RN68). Vai direto: não entra na fila do aparelho.
// O mesmo `id` até dar certo, também ao sair e voltar: repetir depois de uma resposta perdida não corrige duas vezes.
export function useCorrecao(errado: string, muda: QueryKey[]) {
  const client = useQueryClient();
  const { avisarFalha } = useFalhas();
  const [guardada, guardar] = useMemoria<Tentativa | null>(`correcao:${errado}`, null);
  const atual = useRef(guardada);

  function trocar(nova: Tentativa | null) {
    atual.current = nova;
    guardar(nova);
  }

  // `certo` é falso quando já há outro aviso: vale o que chegou antes, e não o que está na tela.
  return async function corrigir<T>({ corpo, enviar, emTexto, anulado, igual, sujeito }: Correcao<T>): Promise<{ gravado: T; certo: boolean }> {
    const { id, corpos: antes } = atual.current ?? { id: crypto.randomUUID(), corpos: [] };
    const corpos = [...new Set([...antes, JSON.stringify(corpo)])];
    trocar({ id, corpos });
    try {
      const { gravado, repetido } = await enviar(id);
      trocar(null);
      const foiAnulado = repetido && anulado(gravado);
      if (!foiAnulado && (!repetido || corpos.length === 1 || igual(gravado, corpos))) return { gravado, certo: true };
      avisarFalha(
        foiAnulado
          ? `A correção já tinha chegado, e depois foi anulada ou corrigida: ${emTexto(gravado)}. Confira na lista.`
          : `A primeira correção já tinha chegado, e o que você mudou depois não foi gravado. Ficou: ${emTexto(gravado)}. Se estiver errado, toque em Corrigir.`
      );
      return { gravado, certo: false };
    } catch (err) {
      if (!(err instanceof ApiRequestError)) throw err;
      const buscarDeNovo = () => muda.forEach((queryKey) => void client.invalidateQueries({ queryKey }));
      const { code, status } = err;
      if (podeTerGravado(err)) {
        buscarDeNovo();
        const comeco = semResposta(err) ? 'Sem resposta do sistema.' : 'Algo deu errado.';
        throw new FalhaParcial(
          { code, status, message: `${comeco} A correção pode ter sido salva. Tente de novo: não vai corrigir duas vezes.` },
          `${comeco} ${sujeito} pode ter sido salva. Confira na lista.`
        );
      }
      if (code === 'ID_JA_USADO') trocar(null);
      if (code === 'OUTRA_PESSOA') reverSessao(client);
      // Outra pessoa anulou ou corrigiu antes: a lista daqui está antiga.
      if (status === 404 || code === 'JA_ANULADO') buscarDeNovo();
      throw err;
    }
  };
}
