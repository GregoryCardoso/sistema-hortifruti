import { hashKey, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { Envio } from '@/lib/fila';

// O que outra aba enviou sai da fila antes de esta buscar a lista de novo. Até a busca, continua como "já chegou": não pode sumir dos dois lugares.
// `atualizadaEm` é a hora da lista mostrada; `quantosFora`, quantos ainda não aparecem nela; `lista`, o que buscar de novo.
export function useFilaSemSumir(fila: Envio[] | undefined, atualizadaEm: number, quantosFora: (envios: Envio[]) => number, lista: QueryKey): Envio[] {
  const client = useQueryClient();
  const [visto, setVisto] = useState<{ fila?: Envio[]; foram: Envio[]; em: number }>({ foram: [], em: 0 });
  if (fila && fila !== visto.fila) {
    const sairam = (visto.fila ?? []).filter(({ id, situacao }) => situacao !== 'recusado' && !fila.some((envio) => envio.id === id));
    const continuam = visto.em === atualizadaEm ? visto.foram : [];
    setVisto({ fila, foram: [...continuam, ...sairam.map((envio) => ({ ...envio, situacao: 'enviado' as const }))], em: atualizadaEm });
  }
  const foram = visto.em === atualizadaEm ? visto.foram : [];
  // Na aba que enviou, a lista já veio.
  const falta = quantosFora(foram);
  const chave = hashKey(lista);
  useEffect(() => {
    if (falta > 0) void client.invalidateQueries({ queryKey: JSON.parse(chave) });
  }, [client, chave, falta]);
  return [...(fila ?? []), ...foram].sort((a, b) => a.ordem! - b.ordem!);
}
