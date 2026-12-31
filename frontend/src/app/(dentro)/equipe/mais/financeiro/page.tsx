import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import Resumo from './Resumo';

export const metadata: Metadata = { title: 'Financeiro' };

export default function PaginaFinanceiro() {
  return (
    <Suspense fallback={<Carregando />}>
      <Resumo />
    </Suspense>
  );
}
