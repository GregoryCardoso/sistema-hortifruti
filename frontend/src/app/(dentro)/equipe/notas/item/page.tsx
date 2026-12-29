import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EditarItem from './EditarItem';

export const metadata: Metadata = { title: 'Editar item' };

export default function PaginaEditarItem() {
  return (
    <Suspense fallback={<Carregando />}>
      <EditarItem />
    </Suspense>
  );
}
