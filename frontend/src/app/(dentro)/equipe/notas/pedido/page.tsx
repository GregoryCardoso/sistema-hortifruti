import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import MudarPedido from './MudarPedido';

export const metadata: Metadata = { title: 'Mudar pedido' };

export default function PaginaMudarPedido() {
  return (
    <Suspense fallback={<Carregando />}>
      <MudarPedido />
    </Suspense>
  );
}
