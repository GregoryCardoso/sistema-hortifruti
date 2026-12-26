import { useRef, useState } from 'react';
import { ApiRequestError } from '@/services/api';

const FALHA_INESPERADA = new ApiRequestError({ code: 'ERRO', message: 'Algo deu errado. Tente de novo.' });

// Um envio por vez, mesmo com toque duplo ou Enter repetido.
// Depois do sucesso continua ocupado, até a tela trocar.
export function useEnvio() {
  const ocupado = useRef(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<ApiRequestError | null>(null);

  async function enviar(acao: () => Promise<void>) {
    if (ocupado.current) return;
    ocupado.current = true;
    setEnviando(true);
    setErro(null);
    try {
      await acao();
    } catch (err) {
      setErro(err instanceof ApiRequestError ? err : FALHA_INESPERADA);
      ocupado.current = false;
      setEnviando(false);
    }
  }

  return { enviando, erro, enviar, limparErro: () => setErro(null) };
}
