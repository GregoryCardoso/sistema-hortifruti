import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import AlterarPedido from './AlterarPedido';

export const metadata: Metadata = { title: 'Alterar pedido' };

export default function PaginaAlterarPedido() {
  return (
    <Suspense fallback={<Carregando />}>
      <AlterarPedido />
    </Suspense>
  );
}
