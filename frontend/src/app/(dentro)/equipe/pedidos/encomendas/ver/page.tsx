import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import Encomenda from './Encomenda';

export const metadata: Metadata = { title: 'Encomenda' };

export default function PaginaEncomenda() {
  return (
    <Suspense fallback={<Carregando />}>
      <Encomenda />
    </Suspense>
  );
}
