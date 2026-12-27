'use client';

import { useSearchParams } from 'next/navigation';
import AbrirPessoa from '@/components/AbrirPessoa';
import FormularioDaPessoa from '@/components/FormularioDaPessoa';
import { PESSOAS_DA_EQUIPE } from '@/lib/telas';

export default function EditarDaEquipe() {
  const id = useSearchParams().get('id');
  return (
    <AbrirPessoa id={id} clienteId={null} lista={{ caminho: PESSOAS_DA_EQUIPE, acao: 'Ver equipe' }}>
      {(pessoa, verComoFicou) => <FormularioDaPessoa pessoa={pessoa} verComoFicou={verComoFicou} />}
    </AbrirPessoa>
  );
}
