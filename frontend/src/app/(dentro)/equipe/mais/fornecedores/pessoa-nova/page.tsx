import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import NovaPessoaDoFornecedor from './NovaPessoaDoFornecedor';

export const metadata: Metadata = { title: 'Nova pessoa' };

export default function PaginaNovaPessoaDoFornecedor() {
  return (
    <Suspense fallback={<Carregando />}>
      <NovaPessoaDoFornecedor />
    </Suspense>
  );
}
