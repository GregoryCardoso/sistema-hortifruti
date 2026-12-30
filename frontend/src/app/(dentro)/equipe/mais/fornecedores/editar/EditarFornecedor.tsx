'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { FORNECEDORES } from '@/lib/telas';
import { ApiRequestError, buscarFornecedor } from '@/services/api';
import FormularioDoFornecedor from '../FormularioDoFornecedor';

const NaoAchado = () => <NaoEncontrado texto="Fornecedor não encontrado." caminho={FORNECEDORES} acao="Ver fornecedores" />;

function Aberto({ id }: { id: string }) {
  const consulta = useQuery({ queryKey: ['formulario-do-fornecedor', id], queryFn: ({ signal }) => buscarFornecedor(id, signal), ...SO_AO_ABRIR });
  if (consulta.error instanceof ApiRequestError && consulta.error.code === 'FORNECEDOR_NAO_ENCONTRADO') return <NaoAchado />;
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
  const id = useSearchParams().get('id');
  return id ? <Aberto key={id} id={id} /> : <NaoAchado />;
}
