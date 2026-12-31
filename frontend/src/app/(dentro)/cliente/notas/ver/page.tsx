import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import VerMinhaNota from './VerMinhaNota';

export const metadata: Metadata = { title: 'Nota' };

export default function PaginaMinhaNota() {
  return (
    <Suspense fallback={<Carregando />}>
      <VerMinhaNota />
    </Suspense>
  );
}
