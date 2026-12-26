import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EditarUnidade from './EditarUnidade';

export const metadata: Metadata = { title: 'Editar unidade' };

export default function PaginaEditarUnidade() {
  return (
    <Suspense fallback={<Carregando />}>
      <EditarUnidade />
    </Suspense>
  );
}
