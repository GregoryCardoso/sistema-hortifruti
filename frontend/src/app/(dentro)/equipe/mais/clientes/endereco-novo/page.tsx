import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import NovoEndereco from './NovoEndereco';

export const metadata: Metadata = { title: 'Novo endereço' };

export default function PaginaNovoEndereco() {
  return (
    <Suspense fallback={<Carregando />}>
      <NovoEndereco />
    </Suspense>
  );
}
