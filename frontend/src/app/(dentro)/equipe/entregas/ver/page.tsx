import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import VerEntrega from './VerEntrega';

export const metadata: Metadata = { title: 'Entrega' };

export default function PaginaVerEntrega() {
  return (
    <Suspense fallback={<Carregando />}>
      <VerEntrega />
    </Suspense>
  );
}
