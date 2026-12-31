import { hashKey, isCancelledError, type FetchQueryOptions, type QueryClient, type QueryKey } from '@tanstack/react-query';

const VEZES = 5;

// Depois de a fila enviar algo. `principal` precisa ser de uma busca começada agora: a que já está em andamento pode ter saído antes do envio.
// Vale mesmo com a tela fechada. As outras de `todas` só são buscadas se estiverem à vista. Falha se `principal` não vier.
export async function buscarAgora<T, E extends Error, D, K extends QueryKey>(client: QueryClient, todas: QueryKey, principal: FetchQueryOptions<T, E, D, K>): Promise<void> {
  await client.cancelQueries({ queryKey: todas });
  // Sem a marca, um relógio atrasado no meio faria a cópia da memória parecer nova.
  await client.invalidateQueries({ queryKey: todas, refetchType: 'none' });
  const outras = client.refetchQueries({ queryKey: todas, type: 'active', predicate: ({ queryHash }) => queryHash !== hashKey(principal.queryKey) });
  for (let vez = 1; ; vez += 1) {
    try {
      await client.fetchQuery(principal);
      break;
    } catch (err) {
      // A tela que mostrava a lista fechou, e a busca parou junto. Uma nova também começa depois do envio.
      if (!isCancelledError(err) || vez === VEZES) throw err;
    }
  }
  await outras;
}
