import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import AnularNoFinanceiro from './AnularNoFinanceiro';

export const metadata: Metadata = { title: 'Anular lançamento financeiro' };

export default function PaginaAnularNoFinanceiro() {
  return (
    <Suspense fallback={<Carregando />}>
      <AnularNoFinanceiro />
    </Suspense>
  );
}
