import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import CorrigirVenda from './CorrigirVenda';

export const metadata: Metadata = { title: 'Corrigir venda' };

export default function PaginaCorrigirVenda() {
  return (
    <Suspense fallback={<Carregando />}>
      <CorrigirVenda />
    </Suspense>
  );
}
