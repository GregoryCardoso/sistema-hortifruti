import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EstornarRecebido from './EstornarRecebido';

export const metadata: Metadata = { title: 'Estornar pagamento' };

export default function PaginaEstornarRecebido() {
  return (
    <Suspense fallback={<Carregando />}>
      <EstornarRecebido />
    </Suspense>
  );
}
