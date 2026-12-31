'use client';

import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import Consulta from '@/components/Consulta';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { fornecedorSumiu } from '@/lib/contaDoFornecedor';
import { telaDeEditarFornecedor } from '@/lib/telas';
import { buscarFornecedor } from '@/services/api';
import FormularioDoFornecedor from '../FormularioDoFornecedor';
import { FornecedorNaoEncontrado } from '../Partes';

function Aberto({ id }: { id: string }) {
  const consulta = useQuery({ queryKey: ['formulario-do-fornecedor', id], queryFn: ({ signal }) => buscarFornecedor(id, signal), ...SO_AO_ABRIR });
  if (fornecedorSumiu(consulta.error)) return <FornecedorNaoEncontrado />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(fornecedor) => (
        // A chave recomeça o formulário quando "Ver como ficou" traz o fornecedor de novo.
        <FormularioDoFornecedor
          key={consulta.dataUpdatedAt}
          fornecedor={fornecedor}
          verComoFicou={async () => void (await consulta.refetch({ throwOnError: true }))}
        />
      )}
    </Consulta>
  );
}

export default function EditarFornecedor() {
  const busca = useSearchParams();
  const router = useRouter();
  // O link guardado, de antes da tela Fornecedor, vem com `?id=`. O endereço é trocado para "Voltar" saber de quem é.
  const antigo = busca.get('fornecedor') ? null : busca.get('id');
  const id = busca.get('fornecedor') ?? antigo;
  useEffect(() => {
    if (antigo) router.replace(telaDeEditarFornecedor(antigo));
  }, [antigo, router]);
  return id ? <Aberto key={id} id={id} /> : <FornecedorNaoEncontrado />;
}
