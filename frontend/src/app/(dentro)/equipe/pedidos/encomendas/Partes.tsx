import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import type { ReactNode } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { encomendaSumiu } from '@/lib/encomendas';
import { ENCOMENDAS, verEncomenda } from '@/lib/telas';
import { buscarEncomenda } from '@/services/api';
import type { EncomendaCompleta } from '@/types/api';
import { SECUNDARIA } from '../../notas/PartesDaNota';

export const EncomendaNaoEncontrada = () => <NaoEncontrado texto="Encomenda não encontrada." caminho={ENCOMENDAS} acao="Ver encomendas" />;

export const VerEncomenda = ({ id }: { id: string }) => (
  <Link href={verEncomenda(id)} replace prefetch={false} className={SECUNDARIA}>
    Ver encomenda
  </Link>
);

type Props = { id: string; children: (encomenda: EncomendaCompleta, buscarDeNovo: () => void) => ReactNode };

// O formulário de uma encomenda que ainda tem algo a chegar.
export function SoAChegar({ id, children }: Props) {
  const consulta = useQuery({ queryKey: ['formulario-da-encomenda', id], queryFn: ({ signal }) => buscarEncomenda(id, signal), ...SO_AO_ABRIR });
  if (encomendaSumiu(consulta.error)) return <EncomendaNaoEncontrada />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(encomenda) =>
        encomenda.situacao === 'a_chegar' ? (
          children(encomenda, () => void consulta.refetch())
        ) : (
          <NaoEncontrado
            texto={encomenda.situacao === 'completa' ? 'Já chegou tudo desta encomenda.' : 'Esta encomenda foi cancelada.'}
            caminho={verEncomenda(id)}
            acao="Ver encomenda"
          />
        )
      }
    </Consulta>
  );
}
