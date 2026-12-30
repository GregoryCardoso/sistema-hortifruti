'use client';

import { focusManager, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { enviarFila, parouPelaConta, useFila } from '@/lib/fila';
import { TIPOS_DE_ENVIO } from '@/lib/tiposDeEnvio';

// Entre uma tentativa e a próxima, com algo esperando. O navegador não avisa quando o servidor volta.
const INSISTIR_MS = 20_000;

// Não mostra nada. Envia a fila a cada resposta da sessão que confirma a pessoa: ao abrir o app, ao voltar para ele e quando a internet volta.
// `confirmadaEm` vazio é a pessoa que veio só do aparelho: espera o servidor.
export default function EnviarFila({ pessoaId, confirmadaEm }: { pessoaId: string; confirmadaEm: number | null }) {
  const client = useQueryClient();
  const confirmada = confirmadaEm !== null;
  const falta = useFila(pessoaId)?.some(({ situacao }) => situacao !== 'recusado') ?? false;

  useEffect(() => {
    if (confirmadaEm !== null && !parouPelaConta(client)) void enviarFila(client, pessoaId, TIPOS_DE_ENVIO, true);
  }, [client, pessoaId, confirmadaEm]);

  useEffect(() => {
    if (!confirmada || !falta) return;
    const relogio = setInterval(() => {
      if (focusManager.isFocused()) void enviarFila(client, pessoaId, TIPOS_DE_ENVIO, true);
    }, INSISTIR_MS);
    return () => clearInterval(relogio);
  }, [client, pessoaId, confirmada, falta]);

  return null;
}
