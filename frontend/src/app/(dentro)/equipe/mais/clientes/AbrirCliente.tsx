'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Fragment, type ReactNode } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { CLIENTES } from '@/lib/telas';
import { ApiRequestError, buscarCliente } from '@/services/api';
import type { Cliente } from '@/types/api';

export const ClienteNaoEncontrado = () => <NaoEncontrado texto="Cliente não encontrado." caminho={CLIENTES} acao="Ver clientes" />;
export const clienteSumiu = (erro: Error | null) => erro instanceof ApiRequestError && erro.code === 'CLIENTE_NAO_ENCONTRADO';

type Props = { children: (cliente: Cliente, verComoFicou: () => Promise<void>) => ReactNode };

function Aberto({ id, children }: Props & { id: string }) {
  const consulta = useQuery({ queryKey: ['formulario-do-cliente', id], queryFn: ({ signal }) => buscarCliente(id, signal), ...SO_AO_ABRIR });
  if (clienteSumiu(consulta.error)) return <ClienteNaoEncontrado />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(cliente) => (
        // A chave recomeça o formulário quando "Ver como ficou" traz o cliente de novo.
        <Fragment key={consulta.dataUpdatedAt}>
          {children(cliente, async () => void (await consulta.refetch({ throwOnError: true })))}
        </Fragment>
      )}
    </Consulta>
  );
}

// Busca o cliente do endereço (`?cliente=`) para os formulários dele. Só entra em página com Suspense.
export default function AbrirCliente({ children }: Props) {
  const id = useSearchParams().get('cliente');
  if (!id) return <ClienteNaoEncontrado />;
  return (
    <Aberto key={id} id={id}>
      {children}
    </Aberto>
  );
}
