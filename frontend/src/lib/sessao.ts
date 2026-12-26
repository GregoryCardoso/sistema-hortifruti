import { useQuery, type QueryClient } from '@tanstack/react-query';
import { abrirDoZero } from '@/lib/navegar';
import { getSessao } from '@/services/api';

const CHAVE = ['sessao'];

// `data` é o usuário, ou `null` sem sessão. Consulta de novo ao voltar para o app.
export function useSessao() {
  return useQuery({ queryKey: CHAVE, queryFn: ({ signal }) => getSessao(signal) });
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

// Usar antes de entrar, criar senha ou sair: a resposta atrasada de uma consulta traria o cookie antigo de volta.
export function pararConsultaDaSessao(client: QueryClient): Promise<void> {
  return client.cancelQueries({ queryKey: CHAVE });
}

// Usar depois de entrar, criar senha ou sair. Nada da pessoa anterior fica na memória, nem nas outras abas.
export function trocarDeConta(client: QueryClient, destino: string): void {
  client.clear();
  abrirCanal()?.postMessage('trocou');
  abrirDoZero(destino);
}
