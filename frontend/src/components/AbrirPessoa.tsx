'use client';

import { useQuery } from '@tanstack/react-query';
import { Fragment, type ReactNode } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { ApiRequestError, buscarPessoa } from '@/services/api';
import type { Pessoa } from '@/types/api';

type Props = {
  id: string | null;
  // O cliente ou o fornecedor da tela. Sem nenhum, é a equipe. Pessoa de outro lugar não abre aqui.
  clienteId?: string;
  fornecedorId?: string;
  lista: { caminho: string; acao: string };
  children: (pessoa: Pessoa, verComoFicou: () => Promise<void>) => ReactNode;
};

function Aberta({ id, clienteId, fornecedorId, lista, children }: Props & { id: string }) {
  const consulta = useQuery({ queryKey: ['formulario-da-pessoa', id], queryFn: ({ signal }) => buscarPessoa(id, signal), ...SO_AO_ABRIR });
  const naoEncontrada = <NaoEncontrado texto="Pessoa não encontrada." {...lista} />;
  if (consulta.error instanceof ApiRequestError && consulta.error.code === 'PERFIL_NAO_ENCONTRADO') return naoEncontrada;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(pessoa) =>
        pessoa.clienteId === (clienteId ?? null) && pessoa.fornecedorId === (fornecedorId ?? null) ? (
          // A chave recomeça o formulário quando "Ver como ficou" traz a pessoa de novo.
          <Fragment key={consulta.dataUpdatedAt}>
            {children(pessoa, async () => void (await consulta.refetch({ throwOnError: true })))}
          </Fragment>
        ) : (
          naoEncontrada
        )
      }
    </Consulta>
  );
}

// Busca a pessoa para o formulário.
export default function AbrirPessoa(props: Props) {
  const { id, lista } = props;
  if (!id) return <NaoEncontrado texto="Pessoa não encontrada." {...lista} />;
  return <Aberta key={id} {...props} id={id} />;
}
