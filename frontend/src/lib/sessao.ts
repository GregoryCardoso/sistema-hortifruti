import { focusManager, skipToken, useQuery, useQueryClient, type QueryClient, type QueryFunctionContext } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { terminarSaida } from '@/lib/aparelho';
import { abrirDoZero } from '@/lib/navegar';
import { esquecer, guardar, lerGuardado } from '@/lib/quemEntrou';
import { getSessao, sessaoPerdida } from '@/services/api';
import type { Usuario } from '@/types/api';

const CHAVE = ['sessao'];
// Passado este tempo sem resposta, o app abre com quem está guardado e continua esperando.
const DEMORA_MS = 3000;
// Entre uma falha e a próxima tentativa sozinha.
const INSISTIR_MS = 20_000;

// Existe depois de uma demora ou falha, até a próxima resposta. Fica no React Query, para valer em todas as telas:
// a consulta perde o erro ao ser refeita, e o menu não pode piscar por isso.
const CHAVE_DA_ESPERA = ['espera-da-sessao'];
type Espera = { falha: Error | null } | null;

async function consultar({ client, signal }: QueryFunctionContext): Promise<Usuario | null> {
  const mudar = (espera: Espera | ((atual?: Espera) => Espera)) => client.setQueryData<Espera>(CHAVE_DA_ESPERA, espera);
  const demora = setTimeout(() => mudar((atual) => atual ?? { falha: null }), DEMORA_MS);
  try {
    const usuario = await getSessao(signal);
    // Consulta cancelada é de antes de uma troca de conta: não pode trazer a pessoa anterior de volta.
    if (!signal.aborted) {
      if (usuario) guardar(usuario);
      else {
        esquecer();
        terminarSaida();
      }
      mudar(null);
    }
    return usuario;
  } catch (falha) {
    if (!signal.aborted) mudar({ falha: falha as Error });
    throw falha;
  } finally {
    clearTimeout(demora);
  }
}

// `data` é o usuário, ou `null` sem sessão. Consulta de novo ao voltar para o app e quando a internet volta:
// com `networkMode: 'always'`, o React Query não faz isso sozinho.
export function useSessao() {
  return useQuery({ queryKey: CHAVE, queryFn: consultar, refetchOnReconnect: true });
}

// Quem mostrar na tela. `usuario` é `undefined` enquanto não se sabe e `null` quando não há sessão.
// `guardado` diz que a pessoa veio do aparelho, e não do servidor.
export function useQuemEntrou() {
  const { data, dataUpdatedAt, refetch } = useSessao();
  const [tentando, setTentando] = useState(false);
  const { data: espera } = useQuery<Espera>({ queryKey: CHAVE_DA_ESPERA, queryFn: skipToken });
  const guardado = data === undefined && espera ? lerGuardado() : null;
  return {
    usuario: data === undefined ? (guardado ?? undefined) : data,
    guardado: guardado !== null,
    // A hora da última resposta do servidor que confirmou a pessoa. Muda a cada uma.
    confirmadaEm: data ? dataUpdatedAt : null,
    falha: espera?.falha ?? null,
    // Só a tentativa pedida pela pessoa aparece no botão. As que saem sozinhas não podem fazer o aviso piscar.
    tentando,
    tentarDeNovo: () => {
      setTentando(true);
      // `cancelRefetch: false`: o segundo toque aproveita a consulta que já está em andamento.
      void refetch({ cancelRefetch: false }).finally(() => setTentando(false));
    },
  };
}

// Usar em um lugar só. O navegador avisa quando a rede volta, mas não quando o servidor volta
// nem quando o Wi-Fi sem internet passa a ter. Só consulta depois de uma falha, com a tela visível.
export function useInsistir(falha: Error | null): void {
  const client = useQueryClient();
  useEffect(() => {
    if (!falha) return;
    const relogio = setInterval(() => {
      if (enviando || !focusManager.isFocused()) return;
      void client.refetchQueries({ queryKey: CHAVE }, { cancelRefetch: false });
    }, INSISTIR_MS);
    return () => clearInterval(relogio);
  }, [client, falha]);
}

// Chamar com o erro de qualquer chamada. Se a sessão acabou, consulta de novo quem entrou, e a moldura encaminha.
export function conferirSessao(client: QueryClient, err: unknown): void {
  if (sessaoPerdida(err)) void client.refetchQueries({ queryKey: CHAVE }, { cancelRefetch: false });
}

// Usar depois de mudar o próprio cadastro, para a tela Conta não mostrar o nome antigo, e quando a API diz que a conta mudou.
export function reverSessao(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: CHAVE });
}

// Um canal só por página: quem avisa não recebe o próprio aviso.
let canal: BroadcastChannel | undefined;
function abrirCanal(): BroadcastChannel | undefined {
  if (typeof BroadcastChannel !== 'undefined') canal ??= new BroadcastChannel('troca-de-conta');
  return canal;
}

export function aoTrocarEmOutraAba(fn: () => void): () => void {
  const atual = abrirCanal();
  atual?.addEventListener('message', fn);
  return () => atual?.removeEventListener('message', fn);
}

// A resposta de uma consulta em andamento ainda seria da pessoa anterior.
export function pararConsultaDaSessao(client: QueryClient): Promise<void> {
  return client.cancelQueries({ queryKey: CHAVE });
}

// Entrar, criar senha ou sair. Cancela a consulta em andamento e segura as tentativas de `useInsistir` desta aba:
// a resposta atrasada traria o cookie antigo de volta. Outra aba, ou voltar para o app, ainda pode consultar.
let enviando = false;
export async function enviarSemConsulta(client: QueryClient, enviar: () => Promise<unknown>): Promise<void> {
  enviando = true;
  try {
    await pararConsultaDaSessao(client);
    await enviar();
  } finally {
    enviando = false;
  }
}

// Usar quando a saída falhar. Ela pode ter valido sem a resposta chegar, e a consulta de antes foi cancelada:
// com a falha registrada, a faixa aparece e `useInsistir` volta a consultar. Consultar já tiraria o aviso antes de ser lido.
export function registrarFalha(client: QueryClient, falha: Error): void {
  client.setQueryData<Espera>(CHAVE_DA_ESPERA, { falha });
}

// Usar depois de sair. Nada da pessoa anterior fica na memória nem no aparelho, nem nas outras abas.
export function trocarDeConta(client: QueryClient, destino: string): void {
  esquecer();
  client.clear();
  abrirCanal()?.postMessage('trocou');
  abrirDoZero(destino);
}

// Entrar e criar senha. Quem estava antes é esquecido já no começo: se a resposta se perder,
// não se sabe mais de quem é a sessão.
export async function entrarComo(client: QueryClient, enviar: () => Promise<unknown>, destino: () => string): Promise<void> {
  try {
    await enviarSemConsulta(client, () => {
      esquecer();
      return enviar();
    });
  } catch (err) {
    // Uma consulta feita durante o envio pode ter guardado a pessoa de novo.
    esquecer();
    throw err;
  }
  trocarDeConta(client, destino());
}
