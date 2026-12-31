import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import LancarPerda from './LancarPerda';

export const metadata: Metadata = { title: 'Lançar perda' };

export default function PaginaLancarPerda() {
  return (
    <Suspense fallback={<Carregando />}>
      <LancarPerda />
    </Suspense>
  );
}
