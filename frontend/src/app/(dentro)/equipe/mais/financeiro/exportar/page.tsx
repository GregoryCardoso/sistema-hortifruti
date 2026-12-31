import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Carregando } from '@/components/Consulta';
import ExportarMes from './ExportarMes';

export const metadata: Metadata = { title: 'Exportar mês' };

export default function PaginaExportarMes() {
  return (
    <Suspense fallback={<Carregando />}>
      <ExportarMes />
    </Suspense>
  );
}
