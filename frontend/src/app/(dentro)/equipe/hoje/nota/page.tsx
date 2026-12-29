import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import NotaDoFuncionario from './NotaDoFuncionario';

export const metadata: Metadata = { title: 'Nota' };

export default function PaginaNotaDoFuncionario() {
  return (
    <Suspense fallback={<Carregando />}>
      <NotaDoFuncionario />
    </Suspense>
  );
}
