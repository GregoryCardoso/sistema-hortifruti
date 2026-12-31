import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import AcessoDoFornecedor from './AcessoDoFornecedor';

export const metadata: Metadata = { title: 'Acesso do fornecedor' };

export default function PaginaAcessoDoFornecedor() {
  return (
    <Suspense fallback={<Carregando />}>
      <AcessoDoFornecedor />
    </Suspense>
  );
}
