import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EditarPessoa from './EditarPessoa';

export const metadata: Metadata = { title: 'Editar pessoa' };

export default function PaginaEditarPessoa() {
  return (
    <Suspense fallback={<Carregando />}>
      <EditarPessoa />
    </Suspense>
  );
}
