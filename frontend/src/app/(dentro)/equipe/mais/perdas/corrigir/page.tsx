import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import CorrigirPerda from './CorrigirPerda';

export const metadata: Metadata = { title: 'Corrigir perda' };

export default function PaginaCorrigirPerda() {
  return (
    <Suspense fallback={<Carregando />}>
      <CorrigirPerda />
    </Suspense>
  );
}
