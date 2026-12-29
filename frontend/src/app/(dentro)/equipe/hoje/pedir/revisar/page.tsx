import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import RevisarPara from './RevisarPara';

export const metadata: Metadata = { title: 'Revisar pedido' };

export default function PaginaRevisarPara() {
  return (
    <Suspense fallback={<Carregando />}>
      <RevisarPara />
    </Suspense>
  );
}
