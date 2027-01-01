import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import ProdutoDaCorrecao from './ProdutoDaCorrecao';

export const metadata: Metadata = { title: 'Adicionar produto' };

export default function PaginaProdutoDaCorrecao() {
  return (
    <Suspense fallback={<Carregando />}>
      <ProdutoDaCorrecao />
    </Suspense>
  );
}
