import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import CatalogoDoCliente from './CatalogoDoCliente';

export const metadata: Metadata = { title: 'Catálogo' };

export default function PaginaCatalogoDoCliente() {
  return (
    <Suspense fallback={<Carregando />}>
      <CatalogoDoCliente />
    </Suspense>
  );
}
