import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import VerLancamento from './VerLancamento';

export const metadata: Metadata = { title: 'Lançamento' };

export default function PaginaVerLancamento() {
  return (
    <Suspense fallback={<Carregando />}>
      <VerLancamento />
    </Suspense>
  );
}
