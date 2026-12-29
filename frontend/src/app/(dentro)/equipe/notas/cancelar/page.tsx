import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import CancelarNota from './CancelarNota';

export const metadata: Metadata = { title: 'Cancelar nota' };

export default function PaginaCancelarNota() {
  return (
    <Suspense fallback={<Carregando />}>
      <CancelarNota />
    </Suspense>
  );
}
