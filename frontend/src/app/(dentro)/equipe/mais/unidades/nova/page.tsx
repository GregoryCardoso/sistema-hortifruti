import type { Metadata } from 'next';
import FormularioDaUnidade from '../FormularioDaUnidade';

export const metadata: Metadata = { title: 'Nova unidade' };

export default function PaginaNovaUnidade() {
  return <FormularioDaUnidade />;
}
