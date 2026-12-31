import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import ListaDoEstoque from './ListaDoEstoque';

export const metadata: Metadata = { title: 'Estoque' };

export default function PaginaEstoque() {
  return (
    <Suspense fallback={<Carregando />}>
      <ListaDoEstoque />
    </Suspense>
  );
}
