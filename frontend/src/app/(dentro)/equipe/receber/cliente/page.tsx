import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import ReceberDoCliente from './ReceberDoCliente';

export const metadata: Metadata = { title: 'Receber do cliente' };

export default function PaginaReceberDoCliente() {
  return (
    <Suspense fallback={<Carregando />}>
      <ReceberDoCliente />
    </Suspense>
  );
}
