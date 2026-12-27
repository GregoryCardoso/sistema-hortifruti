import type { Metadata } from 'next';
import FormularioDaPessoa from '@/components/FormularioDaPessoa';

export const metadata: Metadata = { title: 'Nova pessoa da equipe' };

export default function PaginaNovaPessoaDaEquipe() {
  return <FormularioDaPessoa />;
}
