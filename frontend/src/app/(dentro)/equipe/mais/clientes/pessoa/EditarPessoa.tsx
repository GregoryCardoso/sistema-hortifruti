'use client';

import { useSearchParams } from 'next/navigation';
import AbrirPessoa from '@/components/AbrirPessoa';
import FormularioDaPessoa from '@/components/FormularioDaPessoa';
import { verCliente } from '@/lib/telas';
import AbrirCliente from '../AbrirCliente';

export default function EditarPessoa() {
  const id = useSearchParams().get('id');
  return (
    <AbrirCliente>
      {(cliente) => (
        <AbrirPessoa id={id} clienteId={cliente.id} lista={{ caminho: verCliente(cliente.id), acao: 'Ver cliente' }}>
          {(pessoa, verComoFicou) => <FormularioDaPessoa dono={{ papel: 'cliente', id: cliente.id, nome: cliente.nome, ativo: cliente.ativo }} pessoa={pessoa} verComoFicou={verComoFicou} />}
        </AbrirPessoa>
      )}
    </AbrirCliente>
  );
}
