import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import LancarPagamento from './LancarPagamento';

export const metadata: Metadata = { title: 'Lançar pagamento' };

export default function PaginaLancarPagamento() {
  return (
    <Suspense fallback={<Carregando />}>
      <LancarPagamento />
    </Suspense>
  );
}
