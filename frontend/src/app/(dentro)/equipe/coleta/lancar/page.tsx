import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import LancarColeta from './LancarColeta';

export const metadata: Metadata = { title: 'Lançar coleta' };

export default function PaginaLancarColeta() {
  return (
    <Suspense fallback={<Carregando />}>
      <LancarColeta />
    </Suspense>
  );
}
