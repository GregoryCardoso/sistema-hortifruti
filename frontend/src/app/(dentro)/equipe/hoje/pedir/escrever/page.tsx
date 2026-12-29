import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EscreverPara from './EscreverPara';

export const metadata: Metadata = { title: 'Não encontrei o produto' };

export default function PaginaEscreverPara() {
  return (
    <Suspense fallback={<Carregando />}>
      <EscreverPara />
    </Suspense>
  );
}
