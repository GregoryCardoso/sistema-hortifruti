import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EditarCliente from './EditarCliente';

export const metadata: Metadata = { title: 'Editar cliente' };

export default function PaginaEditarCliente() {
  return (
    <Suspense fallback={<Carregando />}>
      <EditarCliente />
    </Suspense>
  );
}
