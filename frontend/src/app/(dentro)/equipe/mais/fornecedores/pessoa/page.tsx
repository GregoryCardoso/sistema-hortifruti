import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EditarPessoaDoFornecedor from './EditarPessoaDoFornecedor';

export const metadata: Metadata = { title: 'Editar pessoa' };

export default function PaginaEditarPessoaDoFornecedor() {
  return (
    <Suspense fallback={<Carregando />}>
      <EditarPessoaDoFornecedor />
    </Suspense>
  );
}
