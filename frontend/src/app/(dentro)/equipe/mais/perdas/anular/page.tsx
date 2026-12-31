import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import AnularPerda from './AnularPerda';

export const metadata: Metadata = { title: 'Anular perda' };

export default function PaginaAnularPerda() {
  return (
    <Suspense fallback={<Carregando />}>
      <AnularPerda />
    </Suspense>
  );
}
