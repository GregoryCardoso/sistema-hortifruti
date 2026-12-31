import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { envioDaColeta } from '@/lib/coleta';
import { envioDaEntrega, TIPO_ENTREGA } from '@/lib/entregas';
import { enviarFila, type TiposDeEnvio } from '@/lib/fila';
import { envioDaPedra, TIPO_PEDRA } from '@/lib/pedra';
import { useQuemEntrou } from '@/lib/sessao';

// O que pode esperar na fila do aparelho. Uma etapa nova acrescenta uma linha aqui.
export const TIPOS_DE_ENVIO: TiposDeEnvio = { coleta: envioDaColeta, [TIPO_PEDRA]: envioDaPedra, [TIPO_ENTREGA]: envioDaEntrega };

// Envia o que espera, já. Com a pessoa vinda só do aparelho, não faz nada: a resposta da sessão envia (EnviarFila).
export function useMandarFila(): () => Promise<void> {
  const client = useQueryClient();
  const { usuario, guardado } = useQuemEntrou();
  const pessoaId = guardado ? undefined : usuario?.id;
  return useCallback(async () => {
    if (pessoaId) await enviarFila(client, pessoaId, TIPOS_DE_ENVIO);
  }, [client, pessoaId]);
}
