import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EstornarPagamento from './EstornarPagamento';

export const metadata: Metadata = { title: 'Estornar pagamento' };

export default function PaginaEstornarPagamento() {
  return (
    <Suspense fallback={<Carregando />}>
      <EstornarPagamento />
    </Suspense>
  );
}
