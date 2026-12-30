import type { Metadata } from 'next';
import FormularioDoFornecedor from '../FormularioDoFornecedor';

export const metadata: Metadata = { title: 'Novo fornecedor' };

export default function PaginaNovoFornecedor() {
  return <FormularioDoFornecedor />;
}
