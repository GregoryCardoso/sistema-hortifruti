import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import NovaPessoa from './NovaPessoa';

export const metadata: Metadata = { title: 'Nova pessoa' };

export default function PaginaNovaPessoa() {
  return (
    <Suspense fallback={<Carregando />}>
      <NovaPessoa />
    </Suspense>
  );
}
