import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import ContarProduto from './ContarProduto';

export const metadata: Metadata = { title: 'Contar produto' };

export default function PaginaContarProduto() {
  return (
    <Suspense fallback={<Carregando />}>
      <ContarProduto />
    </Suspense>
  );
}
