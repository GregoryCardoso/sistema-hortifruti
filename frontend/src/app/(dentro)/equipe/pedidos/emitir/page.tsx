import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EmitirNota from './EmitirNota';

export const metadata: Metadata = { title: 'Emitir nota' };

export default function PaginaEmitirNota() {
  return (
    <Suspense fallback={<Carregando />}>
      <EmitirNota />
    </Suspense>
  );
}
