import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import CancelarEncomenda from './CancelarEncomenda';

export const metadata: Metadata = { title: 'Cancelar encomenda' };

export default function PaginaCancelarEncomenda() {
  return (
    <Suspense fallback={<Carregando />}>
      <CancelarEncomenda />
    </Suspense>
  );
}
