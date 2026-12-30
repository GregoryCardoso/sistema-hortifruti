import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EditarFornecedor from './EditarFornecedor';

export const metadata: Metadata = { title: 'Editar fornecedor' };

export default function PaginaEditarFornecedor() {
  return (
    <Suspense fallback={<Carregando />}>
      <EditarFornecedor />
    </Suspense>
  );
}
