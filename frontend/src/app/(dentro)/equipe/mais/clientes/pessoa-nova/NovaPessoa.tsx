'use client';

import { useQuery } from '@tanstack/react-query';
import Consulta from '@/components/Consulta';
import FormularioDaPessoa from '@/components/FormularioDaPessoa';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { listarPessoasDoCliente } from '@/services/api';
import type { Cliente } from '@/types/api';
import AbrirCliente from '../AbrirCliente';

// A primeira pessoa quase sempre usa o telefone de contato do cliente. Para as outras, ele já tem dono.
function ComTelefone({ cliente }: { cliente: Cliente }) {
  const consulta = useQuery({
    queryKey: ['formulario-de-nova-pessoa', cliente.id],
    queryFn: ({ signal }) => listarPessoasDoCliente(cliente.id, signal),
    ...SO_AO_ABRIR,
  });
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(pessoas) => <FormularioDaPessoa dono={{ papel: 'cliente', id: cliente.id, nome: cliente.nome, ativo: cliente.ativo }} telefoneInicial={pessoas.length === 0 ? cliente.telefone : ''} />}
    </Consulta>
  );
}

export default function NovaPessoa() {
  return <AbrirCliente>{(cliente) => <ComTelefone cliente={cliente} />}</AbrirCliente>;
}
