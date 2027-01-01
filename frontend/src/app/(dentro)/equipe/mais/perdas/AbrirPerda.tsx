'use client';

import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { usePerdas } from '@/lib/perdas';
import { PERDAS } from '@/lib/telas';
import type { Perda } from '@/types/api';

const SemPerda = ({ texto }: { texto: string }) => <NaoEncontrado texto={texto} caminho={PERDAS} acao="Ver perdas" />;

type Props = { jaAnulada: string; children: (perda: Perda) => ReactNode };

function Aberta({ id, perdas, jaAnulada, children }: Props & { id: string; perdas: Perda[] }) {
  // A de quando a tela abriu: depois de gravar, a lista muda antes de a tela trocar.
  const [perda] = useState(() => perdas.find((p) => p.id === id));
  if (!perda) return <SemPerda texto="Perda não encontrada." />;
  return perda.anulacao ? <SemPerda texto={jaAnulada} /> : children(perda);
}

// A perda do endereço, para anular ou corrigir.
export default function AbrirPerda(props: Props) {
  const id = useSearchParams().get('id');
  const consulta = usePerdas();
  if (!id) return <SemPerda texto="Perda não encontrada." />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {({ perdas }) => <Aberta key={id} id={id} perdas={perdas} {...props} />}
    </Consulta>
  );
}
