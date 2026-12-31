import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import MaisVendidos from './MaisVendidos';

export const metadata: Metadata = { title: 'Mais vendidos' };

export default function PaginaMaisVendidos() {
  return (
    <Suspense fallback={<Carregando />}>
      <MaisVendidos />
    </Suspense>
  );
}
