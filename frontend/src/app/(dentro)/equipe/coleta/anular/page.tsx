import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import AnularLancamento from './AnularLancamento';

export const metadata: Metadata = { title: 'Anular lançamento' };

export default function PaginaAnularLancamento() {
  return (
    <Suspense fallback={<Carregando />}>
      <AnularLancamento />
    </Suspense>
  );
}
