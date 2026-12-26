import type { Metadata } from 'next';
import AbrirFormulario from '../AbrirFormulario';

export const metadata: Metadata = { title: 'Novo produto' };

export default function PaginaNovoProduto() {
  return <AbrirFormulario id={null} />;
}
