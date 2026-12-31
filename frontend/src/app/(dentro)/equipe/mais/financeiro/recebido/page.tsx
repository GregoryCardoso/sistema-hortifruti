import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import RecebidoPorPessoa from './RecebidoPorPessoa';

export const metadata: Metadata = { title: 'Recebido por pessoa' };

export default function PaginaRecebidoPorPessoa() {
  return (
    <Suspense fallback={<Carregando />}>
      <RecebidoPorPessoa />
    </Suspense>
  );
}
