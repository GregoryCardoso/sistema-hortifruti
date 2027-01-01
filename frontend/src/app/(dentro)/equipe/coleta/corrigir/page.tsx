import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import CorrigirLancamento from './CorrigirLancamento';

export const metadata: Metadata = { title: 'Corrigir lançamento' };

export default function PaginaCorrigirLancamento() {
  return (
    <Suspense fallback={<Carregando />}>
      <CorrigirLancamento />
    </Suspense>
  );
}
