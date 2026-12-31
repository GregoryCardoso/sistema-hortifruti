import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useRef } from 'react';
import { podeTerGravado } from '@/lib/contaDoFornecedor';
import { FalhaParcial } from '@/lib/envio';
import { recusou } from '@/lib/fila';
import { ApiRequestError, semResposta } from '@/services/api';

// O mesmo `id` até ser gravado: reenviar depois de uma resposta perdida não lança duas vezes.
// `naTela` completa "Sem resposta."; `fora` é o aviso para quem já saiu do formulário; `ja` é para quando não dá para saber se o primeiro envio valeu.
export function useUmaVez(muda: QueryKey[]) {
  const client = useQueryClient();
  const envio = useRef<string | null>(null);
  const naDuvida = useRef(false);
  return async function enviar<T>(acao: (id: string) => Promise<T>, { naTela, fora, ja }: { naTela: string; fora: string; ja: string }): Promise<T> {
    envio.current ??= crypto.randomUUID();
    try {
      return await acao(envio.current);
    } catch (err) {
      if (podeTerGravado(err)) {
        naDuvida.current = true;
        for (const queryKey of muda) void client.invalidateQueries({ queryKey });
        const { code, status } = err;
        throw new FalhaParcial({ code, status, message: `${semResposta(err) ? 'Sem resposta do sistema.' : 'Algo deu errado.'} ${naTela}` }, fora);
      }
      if (err instanceof ApiRequestError && err.code === 'ID_JA_USADO') {
        // Outro `id` aqui poderia repetir o que ficou sem resposta.
        if (naDuvida.current) throw new ApiRequestError({ code: err.code, status: err.status, message: ja });
        envio.current = null;
      }
      if (recusou(err)) naDuvida.current = false;
      throw err;
    }
  };
}
