import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import UsarCredito from './UsarCredito';

export const metadata: Metadata = { title: 'Usar crédito' };

export default function PaginaUsarCredito() {
  return (
    <Suspense fallback={<Carregando />}>
      <UsarCredito />
    </Suspense>
  );
}
