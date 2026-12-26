'use client';

import { onlineManager, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { conferirSessao } from '@/lib/sessao';

// Sem repetição automática: o erro aparece logo, com o botão "Tentar de novo".
// `always` porque, no padrão, a consulta fica parada para sempre quando o celular está sem internet.
export function createQueryClient(): QueryClient {
  // O React Query supõe que há internet ao abrir. Aberto sem ela, não perceberia a volta e não consultaria de novo.
  if (typeof window !== 'undefined') onlineManager.setOnline(navigator.onLine);
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (err) => conferirSessao(client, err) }),
    defaultOptions: {
      queries: { networkMode: 'always', retry: false },
      mutations: { networkMode: 'always', retry: false },
    },
  });
  return client;
}

export default function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
