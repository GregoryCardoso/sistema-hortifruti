import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import PrecoDaEncomenda from './PrecoDaEncomenda';

export const metadata: Metadata = { title: 'Preço da encomenda' };

export default function PaginaPrecoDaEncomenda() {
  return (
    <Suspense fallback={<Carregando />}>
      <PrecoDaEncomenda />
    </Suspense>
  );
}
