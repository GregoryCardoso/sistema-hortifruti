import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import ResolverItem from './ResolverItem';

export const metadata: Metadata = { title: 'Resolver item' };

export default function PaginaResolverItem() {
  return (
    <Suspense fallback={<Carregando />}>
      <ResolverItem />
    </Suspense>
  );
}
