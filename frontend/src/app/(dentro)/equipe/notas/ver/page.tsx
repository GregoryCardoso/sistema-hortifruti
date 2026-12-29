import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import VerNota from './VerNota';

export const metadata: Metadata = { title: 'Nota' };

export default function PaginaVerNota() {
  return (
    <Suspense fallback={<Carregando />}>
      <VerNota />
    </Suspense>
  );
}
