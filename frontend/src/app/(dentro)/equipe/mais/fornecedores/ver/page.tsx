import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import VerFornecedor from './VerFornecedor';

export const metadata: Metadata = { title: 'Fornecedor' };

export default function PaginaFornecedor() {
  return (
    <Suspense fallback={<Carregando />}>
      <VerFornecedor />
    </Suspense>
  );
}
