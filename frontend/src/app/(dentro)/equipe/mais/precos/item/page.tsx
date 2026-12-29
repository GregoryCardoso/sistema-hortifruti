import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import PrecoDoItem from './PrecoDoItem';

export const metadata: Metadata = { title: 'Preço do item' };

export default function PaginaPrecoDoItem() {
  return (
    <Suspense fallback={<Carregando />}>
      <PrecoDoItem />
    </Suspense>
  );
}
