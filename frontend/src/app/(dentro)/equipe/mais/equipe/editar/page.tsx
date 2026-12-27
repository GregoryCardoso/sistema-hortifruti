import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import EditarDaEquipe from './EditarDaEquipe';

export const metadata: Metadata = { title: 'Editar pessoa da equipe' };

export default function PaginaEditarDaEquipe() {
  return (
    <Suspense fallback={<Carregando />}>
      <EditarDaEquipe />
    </Suspense>
  );
}
