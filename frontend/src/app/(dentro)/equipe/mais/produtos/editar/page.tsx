import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EditarProduto from './EditarProduto';

export const metadata: Metadata = { title: 'Editar produto' };

export default function PaginaEditarProduto() {
  return (
    <Suspense fallback={<Carregando />}>
      <EditarProduto />
    </Suspense>
  );
}
