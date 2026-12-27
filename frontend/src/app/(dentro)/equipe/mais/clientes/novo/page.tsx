import type { Metadata } from 'next';
import FormularioDoCliente from '../FormularioDoCliente';

export const metadata: Metadata = { title: 'Novo cliente' };

export default function PaginaNovoCliente() {
  return <FormularioDoCliente />;
}
