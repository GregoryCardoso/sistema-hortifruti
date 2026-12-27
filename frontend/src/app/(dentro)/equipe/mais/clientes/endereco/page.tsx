import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EditarEndereco from './EditarEndereco';

export const metadata: Metadata = { title: 'Editar endereço' };

export default function PaginaEditarEndereco() {
  return (
    <Suspense fallback={<Carregando />}>
      <EditarEndereco />
    </Suspense>
  );
}
