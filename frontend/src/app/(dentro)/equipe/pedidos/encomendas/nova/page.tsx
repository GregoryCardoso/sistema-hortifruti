import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import NovaEncomenda from './NovaEncomenda';

export const metadata: Metadata = { title: 'Nova encomenda' };

export default function PaginaNovaEncomenda() {
  return (
    <Suspense fallback={<Carregando />}>
      <NovaEncomenda />
    </Suspense>
  );
}
