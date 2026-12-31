import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import VerPagamento from './VerPagamento';

export const metadata: Metadata = { title: 'Pagamento' };

export default function PaginaVerPagamento() {
  return (
    <Suspense fallback={<Carregando />}>
      <VerPagamento />
    </Suspense>
  );
}
