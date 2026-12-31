import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import ListaDePerdas from './ListaDePerdas';

export const metadata: Metadata = { title: 'Perdas' };

export default function PaginaPerdas() {
  return (
    <Suspense fallback={<Carregando />}>
      <ListaDePerdas />
    </Suspense>
  );
}
