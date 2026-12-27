import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import VerCliente from './VerCliente';

export const metadata: Metadata = { title: 'Cliente' };

export default function PaginaCliente() {
  return (
    <Suspense fallback={<Carregando />}>
      <VerCliente />
    </Suspense>
  );
}
