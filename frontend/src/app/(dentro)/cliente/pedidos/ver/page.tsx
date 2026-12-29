import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import VerPedido from './VerPedido';

export const metadata: Metadata = { title: 'Pedido' };

export default function PaginaPedido() {
  return (
    <Suspense fallback={<Carregando />}>
      <VerPedido />
    </Suspense>
  );
}
