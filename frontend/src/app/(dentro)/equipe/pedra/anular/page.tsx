import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import AnularVenda from './AnularVenda';

export const metadata: Metadata = { title: 'Anular venda' };

export default function PaginaAnularVenda() {
  return (
    <Suspense fallback={<Carregando />}>
      <AnularVenda />
    </Suspense>
  );
}
