import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAviso, useFalhas } from '@/lib/memoria';
import { conferirSessao } from '@/lib/sessao';
import { ApiRequestError, semResposta } from '@/services/api';

const FALHA_INESPERADA = new ApiRequestError({ code: 'ERRO', message: 'Algo deu errado. Tente de novo.' });

const comoErro = (err: unknown) => (err instanceof ApiRequestError ? err : FALHA_INESPERADA);

// Um envio por vez, mesmo com toque duplo ou Enter repetido.
// Depois do sucesso continua ocupado, até a tela trocar.
export function useEnvio() {
  const client = useQueryClient();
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
      conferirSessao(client, err);
      setErro(comoErro(err));
      ocupado.current = false;
      setEnviando(false);
    }
  }

  // Para quem continua na mesma tela depois de dar certo.
  function liberar() {
    ocupado.current = false;
    setEnviando(false);
  }

  return { enviando, erro, enviar, liberar, limparErro: () => setErro(null) };
}

// Parte foi gravada. `aviso` é o texto para quem já saiu do formulário; `message`, para quem continua nele.
export class FalhaParcial extends ApiRequestError {
  constructor(
    dados: ConstructorParameters<typeof ApiRequestError>[0],
    readonly aviso: string
  ) {
    super(dados);
  }
}

// Depois de gravar, a lista não pode mostrar o valor antigo. A que está aberta é buscada de novo, sem sumir.
export function esquecerListas(client: QueryClient, listas: QueryKey[]): void {
  for (const queryKey of listas) {
    client.removeQueries({ queryKey, type: 'inactive' });
    void client.invalidateQueries({ queryKey });
  }
}

type Gravar<T> = {
  acao: () => Promise<T>;
  // Para quem saiu antes da resposta: "A unidade Caixa" e "salva" formam o aviso, de sucesso ou de falha.
  sujeito: string;
  feito: string;
} & (
  | {
      // Na lista, depois de dar certo: "Unidade salva." `null` quando já há outro aviso.
      aviso: string | ((resultado: T) => string | null);
      // Outra tela no lugar da `lista`, conforme o que foi gravado.
      irPara?: (resultado: T) => string;
      // Para quem saiu antes da resposta, no lugar de "A unidade Caixa foi salva."
      // `null` quando já há outro aviso.
      avisoDeFora?: (resultado: T) => string | null | undefined;
    }
  | {
      // Em vez de trocar de tela, entrega o resultado a quem chamou. Ele não é guardado em lugar nenhum daqui.
      mostrar: (resultado: T) => void;
      // Para quem saiu antes da resposta: o resultado foi descartado, e este texto diz o que fazer. Sem ele, só avisa que deu certo.
      perdido?: (resultado: T) => string;
      // Quando nada se perdeu, no lugar de "A unidade Caixa foi salva." `null` quando já há outro aviso.
      avisoDeFora?: (resultado: T) => string | null;
    }
);
export type Gravacao = ReturnType<typeof useGravacao>;

// Envio de um formulário que grava e volta para a `lista`. Se a pessoa sai antes da resposta, a gravação continua
// até o fim, e o resultado vira um aviso onde ela estiver: formulário fechado nunca troca de tela.
export function useGravacao({ lista, muda }: { lista: string; muda: QueryKey[] }) {
  const client = useQueryClient();
  const router = useRouter();
  const { avisar } = useAviso();
  const { avisarFalha } = useFalhas();
  const { enviar, ...envio } = useEnvio();
  const aberto = useRef(false);
  useEffect(() => {
    aberto.current = true;
    return () => {
      aberto.current = false;
    };
  }, []);

  const gravar = <T>({ acao, sujeito, feito, ...fim }: Gravar<T>) =>
    enviar(async () => {
      let resultado: T;
      try {
        resultado = await acao();
      } catch (err) {
        if (!aberto.current) {
          // Pode ter gravado sem a resposta chegar.
          for (const queryKey of muda) void client.invalidateQueries({ queryKey });
          const erro = comoErro(err);
          if (erro instanceof FalhaParcial) avisarFalha(erro.aviso);
          else if (semResposta(erro)) avisarFalha(`Sem resposta do sistema. ${sujeito} pode não ter sido ${feito}. Confira na lista.`);
          else avisarFalha(`${sujeito} não foi ${feito}. ${erro.message}`);
        }
        throw err;
      }
      esquecerListas(client, muda);
      const foiFeito = (texto = `${sujeito} foi ${feito}.`) => avisar({ texto, tela: null });
      if ('mostrar' in fim) {
        if (aberto.current) fim.mostrar(resultado);
        else if (fim.perdido) avisarFalha(fim.perdido(resultado));
        else {
          const texto = fim.avisoDeFora?.(resultado);
          if (texto !== null) foiFeito(texto);
        }
      } else if (aberto.current) {
        const destino = fim.irPara ? fim.irPara(resultado) : lista;
        const texto = typeof fim.aviso === 'string' ? fim.aviso : fim.aviso(resultado);
        if (texto) avisar({ texto, tela: destino.split('?')[0] });
        router.replace(destino);
      } else {
        const texto = fim.avisoDeFora?.(resultado);
        if (texto !== null) foiFeito(texto);
      }
    });

  return { ...envio, gravar };
}
